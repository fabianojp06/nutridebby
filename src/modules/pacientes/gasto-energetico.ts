import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { anthropometry, energyCalcs, patients, type EnergyCalcRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { arredondar, decimalEntre, formatarDecimal } from '@/lib/numero';
import { auditRead } from '@/modules/plataforma/audit';
import { MSG_ANTROPO, type Fase, type MetodoComposicao } from './antropometria-constantes';
import { carregarPacienteParaEscrita, idValido, MSG_CADASTRO_INCOMPLETO } from './base';
import { hojeNoFuso, idadeEm } from './datas';
import { faseDaAvaliacao, fasePadrao, metodoDaAvaliacao } from './ferramentas-avaliacao';
import { mlg, rotuloDoProtocolo, type Sexo } from './formulas-composicao';
import {
  ATIVIDADES,
  calcularGasto,
  energiaParaObjetivo,
  FATOR_MAX,
  FATOR_MIN,
  FATORES_INJURIA,
  FORMULAS,
  kcal,
  NIVEIS_ATIVIDADE,
  parcelaAtividades,
  TETO_FATOR_COM_ATIVIDADES,
  type DefFormula,
  type NivelAtividade,
} from './formulas-gasto';
import { MSG_GASTO } from './gasto-constantes';

/** Plano 21 (AF-D68): os textos moram em `gasto-constantes.ts` (sem import de servidor); reexportados para os importadores de hoje. */
export { MSG_GASTO } from './gasto-constantes';

export class GastoError extends Error {
  override name = 'GastoError';
  constructor(readonly erros: Record<string, string>) {
    super('Cálculo inválido');
  }
}

const PESO = decimalEntre(MSG_ANTROPO.peso, 1, 400);
const ALTURA = decimalEntre(MSG_ANTROPO.altura, 30, 250);
const FATOR = decimalEntre(MSG_GASTO.fator, FATOR_MIN, FATOR_MAX);
const PESO_DESEJADO = decimalEntre(MSG_GASTO.pesoDesejadoFaixa, 30, 300);
const inteiroEntre = (msg: string, min: number, max: number) => decimalEntre(msg, min, max).refine(Number.isInteger, { message: msg });
const PRAZO = inteiroEntre(MSG_GASTO.prazoFaixa, 7, 730);
const MINUTOS = inteiroEntre(MSG_GASTO.minutosFaixa, 5, 600);
const DIAS = inteiroEntre(MSG_GASTO.diasFaixa, 1, 7);
/** RN-360: até 10 atividades (o CHECK `energy_calcs_atividades` também). */
const MAX_ATIVIDADES = 10;
/** Faixa de `energy_calcs.mlg_kg` (CHECK `energy_calcs_mlg`). */
const MLG_MIN = 10;
const MLG_MAX = 200;

/** Campo vazio do formulário (ausente, nulo ou texto em branco): o EER recusa só o que veio preenchido (T9-3). */
const vazio = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const fmt2 = (v: number) => formatarDecimal(v, 2);

export type EntradaCalculo = {
  formula: unknown;
  pesoKg: unknown;
  alturaCm: unknown;
  fator?: unknown;
  nivel?: unknown;
  /** Ids ocultos do formulário: o servidor confere (AF-D49, RN-359). */
  anthropometryId?: unknown;
  mlgAnthropometryId?: unknown;
  /** RN-360: `[{ id, minutosDia, diasSemana }]`; o MET vem da lista do servidor, nunca do formulário. */
  atividades?: unknown;
  injuria?: { motivo: unknown; fator: unknown } | null;
  objetivo?: { pesoDesejadoKg: unknown; prazoDias: unknown } | null;
};

type AtividadeGravada = { id: string; met: number; minutosDia: number; diasSemana: number };

/** A avaliação mais recente do paciente (a de `medidasRecentes`): decide fase, idade gestacional e as marcas de estimado. */
async function avaliacaoMaisRecente(tx: Tx, patientId: string) {
  const [a] = await tx
    .select({
      id: anthropometry.id,
      data: anthropometry.data,
      pesoKg: anthropometry.pesoKg,
      alturaCm: anthropometry.alturaCm,
      pesoEstimado: anthropometry.pesoEstimado,
      alturaEstimada: anthropometry.alturaEstimada,
      fase: anthropometry.fase,
      idadeGestacionalDias: anthropometry.idadeGestacionalDias,
      metodoComposicao: anthropometry.metodoComposicao,
      protocolo: anthropometry.protocolo,
      percGordura: anthropometry.percGordura,
      dataNascimento: patients.dataNascimento,
    })
    .from(anthropometry)
    .innerJoin(patients, and(eq(patients.tenantId, anthropometry.tenantId), eq(patients.id, anthropometry.patientId)))
    .where(eq(anthropometry.patientId, patientId))
    .orderBy(desc(anthropometry.data), desc(anthropometry.createdAt))
    .limit(1);
  return a ?? null;
}

/** RN-360: cada atividade da lista validada (com o teto validado), minutos de 5 a 600 e dias de 1 a 7; o MET do momento. */
function lerAtividades(v: unknown, erros: Record<string, string>): AtividadeGravada[] {
  if (vazio(v) || (Array.isArray(v) && v.length === 0)) return [];
  if (!Array.isArray(v)) {
    erros.atividades = MSG_GASTO.atividadeIndisponivel;
    return [];
  }
  if (v.length > MAX_ATIVIDADES) {
    erros.atividades = MSG_GASTO.ateDezAtividades;
    return [];
  }
  const lidas: AtividadeGravada[] = [];
  for (const [i, item] of v.entries()) {
    const x = (item ?? {}) as { id?: unknown; minutosDia?: unknown; diasSemana?: unknown };
    const def = ATIVIDADES.find((a) => a.id === x.id);
    if (!def || !def.validada || !TETO_FATOR_COM_ATIVIDADES.validada) {
      erros.atividades = MSG_GASTO.atividadeIndisponivel;
      return [];
    }
    const minutos = MINUTOS.safeParse(x.minutosDia);
    if (!minutos.success) erros[`atividades.${i}.minutosDia`] = minutos.error.issues[0].message;
    const dias = DIAS.safeParse(x.diasSemana);
    if (!dias.success) erros[`atividades.${i}.diasSemana`] = dias.error.issues[0].message;
    if (minutos.success && dias.success) lidas.push({ id: def.id, met: def.met, minutosDia: minutos.data, diasSemana: dias.data });
  }
  return lidas;
}

/** RN-361: motivo da lista validada e o fator dentro da faixa daquele motivo (o CHECK do banco é largo). */
function lerInjuria(v: EntradaCalculo['injuria'], erros: Record<string, string>): { motivo: string; fator: number } | null {
  if (v === undefined || v === null || (vazio(v.motivo) && vazio(v.fator))) return null;
  const def = FATORES_INJURIA.find((f) => f.codigo === v.motivo);
  if (!def || !def.validada) {
    erros.injuria = MSG_GASTO.motivoIndisponivel;
    return null;
  }
  const faixa = decimalEntre(MSG_GASTO.injuriaFaixa(def.rotulo, fmt2(def.min), fmt2(def.max)), def.min, def.max).safeParse(v.fator);
  if (!faixa.success) {
    erros.injuria = faixa.error.issues[0].message;
    return null;
  }
  return { motivo: def.codigo, fator: arredondar(faixa.data, 2) };
}

/** RN-363: peso desejado e prazo juntos ou nenhum. */
function lerObjetivo(v: EntradaCalculo['objetivo'], erros: Record<string, string>): { pesoDesejadoKg: number; prazoDias: number } | null {
  if (v === undefined || v === null || (vazio(v.pesoDesejadoKg) && vazio(v.prazoDias))) return null;
  if (vazio(v.pesoDesejadoKg) || vazio(v.prazoDias)) {
    erros.objetivo = MSG_GASTO.objetivoJuntos;
    return null;
  }
  const peso = PESO_DESEJADO.safeParse(v.pesoDesejadoKg);
  if (!peso.success) erros.pesoDesejadoKg = peso.error.issues[0].message;
  const prazo = PRAZO.safeParse(v.prazoDias);
  if (!prazo.success) erros.prazoDias = prazo.error.issues[0].message;
  return peso.success && prazo.success ? { pesoDesejadoKg: arredondar(peso.data, 2), prazoDias: prazo.data } : null;
}

/**
 * US-014, US-343 a US-345 (RN-356 a RN-363, AF-D49). A idade é a do dia do cálculo no fuso do tenant (RN-14); sexo e
 * nascimento vêm do cadastro (`patients.sexo`, C-331). Fórmula `validada: false` → "Fórmula indisponível." (CS-331).
 * Na transação, a avaliação mais recente decide `fase`, `idade_gestacional_dias`, `anthropometry_id` (o id do formulário só
 * vale se for ela) e as marcas de estimado (só quando o valor enviado é o dela). A MLG (RN-359) vem da avaliação
 * `mlgAnthropometryId` **do próprio paciente**, com %G, calculada aqui (um valor de MLG no formulário é ignorado). O EER
 * recusa fator, atividades e injúria preenchidos (T9-3). Grava sem arredondar (6 casas); devolve kcal inteiros a partir do
 * mesmo valor, como a lista mostra. `get` é sempre o GET; o objetivo vai em coluna própria (RN-366).
 */
export async function salvarCalculo(
  ctx: TenantContext,
  tenant: { fuso: string },
  patientId: string,
  input: EntradaCalculo,
  deps: { db?: Db; now?: Date } = {},
): Promise<{ id: string; tmb: number | null; get: number; objetivo: number | null }> {
  const db = deps.db ?? getDb();
  const now = deps.now ?? new Date();
  const erros: Record<string, string> = {};
  const def: DefFormula | undefined = FORMULAS.find((f) => f.id === input.formula);
  if (!def) erros.formula = MSG_GASTO.formula;
  else if (!def.validada) erros.formula = MSG_GASTO.formulaIndisponivel;
  const peso = PESO.safeParse(input.pesoKg);
  if (!peso.success) erros.pesoKg = peso.error.issues[0].message;
  const altura = ALTURA.safeParse(input.alturaCm);
  if (!altura.success) erros.alturaCm = altura.error.issues[0].message;

  let nivel: NivelAtividade | null = null;
  let fator: number | null = null;
  let atividades: AtividadeGravada[] = [];
  let injuria: { motivo: string; fator: number } | null = null;
  // fórmula desconhecida ou indisponível: os campos dela nem são lidos (o erro é só o da fórmula)
  if (!def?.validada) {
    if (!def) {
      const f = FATOR.safeParse(input.fator);
      if (!f.success) erros.fator = f.error.issues[0].message;
    }
  } else if (def.daGetDireto) {
    // RN-358: o EER já é o GET; nível obrigatório; fator, atividades e injúria preenchidos são recusados (T9-3)
    if (NIVEIS_ATIVIDADE.includes(input.nivel as NivelAtividade)) nivel = input.nivel as NivelAtividade;
    else erros.nivel = MSG_GASTO.escolhaNivel;
    if (!vazio(input.fator)) erros.fator = MSG_GASTO.eerTotal;
    if (!vazio(input.atividades) && !(Array.isArray(input.atividades) && input.atividades.length === 0)) erros.atividades = MSG_GASTO.eerTotal;
    if (input.injuria && !(vazio(input.injuria.motivo) && vazio(input.injuria.fator))) erros.injuria = MSG_GASTO.eerTotal;
  } else {
    // o nível só existe no EER: nas outras ele não entra na conta nem é gravado (CHECK energy_calcs_eer_nivel)
    const f = FATOR.safeParse(input.fator);
    if (!f.success) erros.fator = f.error.issues[0].message;
    else fator = arredondar(f.data, 2);
    atividades = lerAtividades(input.atividades, erros);
    if (fator !== null && atividades.length > 0 && fator > TETO_FATOR_COM_ATIVIDADES.valor) erros.fator = MSG_GASTO.fatorAcimaDoTeto(fmt2(TETO_FATOR_COM_ATIVIDADES.valor));
    injuria = lerInjuria(input.injuria, erros);
  }
  const objetivo = lerObjetivo(input.objetivo, erros);
  if (!def || Object.keys(erros).length > 0 || !peso.success || !altura.success) throw new GastoError(erros);

  return withTenant(
    ctx,
    async (tx) => {
      const p = await carregarPacienteParaEscrita(tx, patientId);
      if (!p.dataNascimento || !p.sexo) throw new GastoError({ geral: MSG_CADASTRO_INCOMPLETO });
      const hoje = hojeNoFuso(tenant.fuso, now);
      const idade = idadeEm(p.dataNascimento, hoje);
      // RN-17: menor de 18 (ou nascimento no futuro) não entra na conta; a tabela também recusa (check)
      if (!Number.isFinite(idade) || idade < 18) throw new GastoError({ geral: MSG_GASTO.menor });
      const pesoKg = arredondar(peso.data, 2);
      const alturaCm = arredondar(altura.data, 1);

      // AF-D49: a avaliação mais recente (mesma consulta de medidasRecentes) decide fase, gestação e as marcas
      const recente = await avaliacaoMaisRecente(tx, p.id);
      const fase: Fase | null = recente ? faseDaAvaliacao(recente, p.dataNascimento) : null;
      const idadeGestacionalDias = fase === 'gestante' ? recente!.idadeGestacionalDias : null;

      // RN-359: a MLG só da avaliação do próprio paciente (RLS + patient_id), com %G, calculada pelo servidor
      let mlgKg: number | null = null;
      let mlgMetodo: MetodoComposicao | null = null;
      let mlgAnthropometryId: string | null = null;
      let mlgDePesoEstimado = false;
      if (def.entradas.includes('mlg')) {
        const id = input.mlgAnthropometryId;
        const [a] = idValido(id)
          ? await tx
              .select({
                id: anthropometry.id,
                pesoKg: anthropometry.pesoKg,
                pesoEstimado: anthropometry.pesoEstimado,
                percGordura: anthropometry.percGordura,
                metodoComposicao: anthropometry.metodoComposicao,
                protocolo: anthropometry.protocolo,
              })
              .from(anthropometry)
              .where(and(eq(anthropometry.patientId, p.id), eq(anthropometry.id, id)))
          : [];
        const metodo = a ? metodoDaAvaliacao(a) : null;
        const valor = a && a.percGordura !== null ? arredondar(mlg(a.pesoKg, a.percGordura), 2) : null;
        if (!a || metodo === null || metodo === 'nenhum' || valor === null || valor < MLG_MIN || valor > MLG_MAX) throw new GastoError({ mlg: MSG_GASTO.mlgInvalida });
        mlgKg = valor;
        mlgMetodo = metodo;
        mlgAnthropometryId = a.id;
        mlgDePesoEstimado = a.pesoEstimado;
      }

      const atividadesKcal = atividades.length ? parcelaAtividades(pesoKg, atividades) : 0;
      const r = calcularGasto(
        def.id,
        { sexo: p.sexo as Sexo, pesoKg, alturaCm, idade, mlgKg, nivel, fase: fase ?? fasePadrao(p.dataNascimento, hoje), idadeGestacionalDias, imc: null },
        { fator, atividadesKcal, injuria: injuria?.fator ?? null },
      );
      // RN-357/RN-362 no servidor: gestação (só o eer_2005), idade (EER com 19 ou mais) e o que mais não se aplicar
      if (!r.ok) throw new GastoError({ formula: r.motivo });
      const tGravado = r.tmb === null ? null : arredondar(r.tmb, 6);
      const gGravado = arredondar(r.get, 6);
      const energiaObjetivo = objetivo
        ? energiaParaObjetivo({ getKcal: gGravado, pesoAtualKg: pesoKg, pesoDesejadoKg: objetivo.pesoDesejadoKg, prazoDias: objetivo.prazoDias })
        : null;
      const [row] = await tx
        .insert(energyCalcs)
        .values({
          tenantId: ctx.tenantId,
          patientId: p.id,
          formula: def.id,
          sexo: p.sexo,
          pesoKg,
          alturaCm,
          idade,
          fatorAtividade: fator,
          tmb: tGravado,
          get: gGravado,
          createdAt: now,
          nivelAtividade: nivel,
          mlgKg,
          mlgMetodo,
          anthropometryId: recente?.id ?? null,
          mlgAnthropometryId,
          // RN-340: a marca só enquanto o valor enviado é o da avaliação (editar à mão limpa a marca); e também quando a MLG
          // veio do peso estimado da avaliação da MLG (o resumo da IA anula a TMB e o GET pela marca)
          pesoEstimado: (!!recente?.pesoEstimado && recente.pesoKg === pesoKg) || mlgDePesoEstimado,
          alturaEstimada: !!recente?.alturaEstimada && recente.alturaCm === alturaCm,
          atividades,
          fatorInjuria: injuria?.fator ?? null,
          injuriaMotivo: injuria?.motivo ?? null,
          fase,
          idadeGestacionalDias,
          pesoDesejadoKg: objetivo?.pesoDesejadoKg ?? null,
          prazoDias: objetivo?.prazoDias ?? null,
          energiaObjetivo,
          versaoFormula: def.versao,
        })
        .returning({ id: energyCalcs.id });
      // kcal() do mesmo valor gravado: a mensagem de sucesso e a lista mostram o mesmo inteiro
      return { id: row.id, tmb: tGravado === null ? null : kcal(tGravado), get: kcal(gGravado), objetivo: energiaObjetivo === null ? null : kcal(energiaObjetivo) };
    },
    db,
  );
}

export async function listarCalculos(ctx: TenantContext, patientId: string, db: Db = getDb()): Promise<EnergyCalcRow[]> {
  if (!idValido(patientId)) return [];
  return withTenant(
    ctx,
    async (tx) => {
      const r = await tx.select().from(energyCalcs).where(eq(energyCalcs.patientId, patientId)).orderBy(desc(energyCalcs.createdAt));
      if (r.length) await auditRead(tx, { entidade: 'gasto_energetico', entidadeId: null, patientId });
      return r;
    },
    db,
  );
}

export type MedidasRecentes = {
  id: string | null;
  data: string | null;
  pesoKg: number | null;
  alturaCm: number | null;
  pesoEstimado: boolean;
  alturaEstimada: boolean;
  fase: Fase | null;
  idadeGestacionalDias: number | null;
  metodo: MetodoComposicao | null;
  percGordura: number | null;
};

const SEM_MEDIDAS: MedidasRecentes = {
  id: null,
  data: null,
  pesoKg: null,
  alturaCm: null,
  pesoEstimado: false,
  alturaEstimada: false,
  fase: null,
  idadeGestacionalDias: null,
  metodo: null,
  percGordura: null,
};

/**
 * A avaliação mais recente, para preencher o cálculo (US-014 "com última antropometria"; AF-D49): peso, altura, marcas de
 * estimado, fase e idade gestacional (pelos helpers do legado, RN-338), método e %G. A mesma consulta que `salvarCalculo`
 * usa na gravação. Uma consulta e o `auditRead` de hoje.
 */
export async function medidasRecentes(ctx: TenantContext, patientId: string, db: Db = getDb()): Promise<MedidasRecentes> {
  if (!idValido(patientId)) return { ...SEM_MEDIDAS };
  return withTenant(
    ctx,
    async (tx) => {
      const a = await avaliacaoMaisRecente(tx, patientId);
      if (!a) return { ...SEM_MEDIDAS };
      await auditRead(tx, { entidade: 'antropometria', entidadeId: null, patientId });
      const fase = faseDaAvaliacao(a, a.dataNascimento);
      return {
        id: a.id,
        data: a.data,
        pesoKg: a.pesoKg,
        alturaCm: a.alturaCm,
        pesoEstimado: a.pesoEstimado,
        alturaEstimada: a.alturaEstimada,
        fase,
        idadeGestacionalDias: fase === 'gestante' ? a.idadeGestacionalDias : null,
        metodo: metodoDaAvaliacao(a),
        percGordura: a.percGordura,
      };
    },
    db,
  );
}

/**
 * RN-359 (AF-D49): a avaliação mais recente **com %G** (pula a mais recente sem composição), para a MLG de Katch-McArdle e
 * Tinsley: o id vai no campo oculto do formulário e o servidor confere de novo. `rotulo` é o protocolo nas dobras (fonte
 * única `rotuloDoProtocolo`, pelo sexo do cadastro) e o nome do método nos outros; `mlgKg` = P × (1 − %G/100) com o peso
 * dela (2 casas, como a gravação). Auditada como a leitura das medidas.
 */
export async function ultimaComComposicao(
  ctx: TenantContext,
  patientId: string,
  db: Db = getDb(),
): Promise<{ id: string; data: string; metodo: MetodoComposicao; rotulo: string; mlgKg: number } | null> {
  if (!idValido(patientId)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [a] = await tx
        .select({
          id: anthropometry.id,
          data: anthropometry.data,
          pesoKg: anthropometry.pesoKg,
          percGordura: anthropometry.percGordura,
          metodoComposicao: anthropometry.metodoComposicao,
          protocolo: anthropometry.protocolo,
          sexo: patients.sexo,
        })
        .from(anthropometry)
        .innerJoin(patients, and(eq(patients.tenantId, anthropometry.tenantId), eq(patients.id, anthropometry.patientId)))
        .where(and(eq(anthropometry.patientId, patientId), isNotNull(anthropometry.percGordura)))
        .orderBy(desc(anthropometry.data), desc(anthropometry.createdAt))
        .limit(1);
      if (!a || a.percGordura === null) return null;
      const metodo = metodoDaAvaliacao(a);
      if (metodo === 'nenhum') return null; // %G sem método: impossível pelos CHECKs (RN-338)
      await auditRead(tx, { entidade: 'antropometria', entidadeId: null, patientId });
      const sexo = a.sexo === 'F' || a.sexo === 'M' ? a.sexo : null;
      return {
        id: a.id,
        data: a.data,
        metodo,
        rotulo: metodo === 'dobras' ? rotuloDoProtocolo(a.protocolo, sexo) : MSG_ANTROPO.metodos[metodo],
        mlgKg: arredondar(mlg(a.pesoKg, a.percGordura), 2),
      };
    },
    db,
  );
}
