import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { uniqueViolation } from '@/db/errors';
import { foods, mealPlans, recordatorioItens, recordatorios, type MedidaDoItem } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { arredondar } from '@/lib/numero';
import { caracteres, normalizarTexto } from '@/lib/text';
import { semInvalidosNoBanco } from '@/lib/texto-seguro';
import { FONTES, FONTES_DE_ALIMENTO, seloDaFonte } from '@/modules/alimentos/fontes';
import { gramasDaMedida, textoMedida } from '@/modules/alimentos/medidas-constantes';
import { carregarPacienteParaEscrita, idValido } from '@/modules/pacientes/base';
import { dataValida, formatarData, hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { auditRead } from '@/modules/plataforma/audit';
import { lerQuantidade } from '@/modules/plano-alimentar/calculo';
import { medidaSchema } from '@/modules/plano-alimentar/item-entrada';
import { contextoDoPaciente } from '@/modules/plano-alimentar/meta';
import { comparacaoDoRecordatorio, totalDoRecordatorio } from './calculo';
import { agruparRefeicoes, comoItem, itensParaCalculo, type RefeicaoAberta } from './itens';
export { agruparRefeicoes, itensParaCalculo, type ItemAberto, type RefeicaoAberta } from './itens';
import {
  DIAS_PARA_TRAS_MAX, LOCAL, MAX_ITENS_RECORDATORIO, MAX_REFEICOES_RECORDATORIO, MSG_RECORDATORIO, OBSERVACAO_MAX, PREPARO_MAX, REFEICAO_NOME, REFEICOES_DO_DIARIO, SEM_CADASTRO,
} from './constantes';

/**
 * Plano 27, Tarefa 9a (US-526, RN-540 a RN-544): o recordatório alimentar de 24 h — gravar (por diferença, com os nutrientes
 * congelados), listar e abrir. Sempre pela sessão `nutri` (QP-D16: o paciente não vê). Os valores congelados são os por
 * 100 g do alimento no momento do salvamento, no formato do Plano 19 (`lerCongelados` os lê): a conta é a do plano
 * (`calculo.ts`). Nada do que foi digitado (alimento, preparo, observação) vai a log ou a mensagem de erro (RN-551): os erros
 * levam só os textos da spec.
 */
type Deps = { db?: Db; now?: Date };

/** Erros por campo (`diaRelatado`, `observacao`, `refeicao:{n}:…`, `item:{id}:…`) ou `geral`. */
export class RecordatorioError extends Error {
  override name = 'RecordatorioError';
  constructor(readonly erros: Record<string, string>) {
    super('Recordatório inválido');
  }
}

/** Recordatório de outro paciente, de outro consultório ou id inválido (→ 404 na tela). */
export class RecordatorioNaoEncontradoError extends Error {
  override name = 'RecordatorioNaoEncontradoError';
  constructor() {
    super('Recordatório não encontrado');
  }
}

export type EntradaItem = { id?: unknown; foodId?: unknown; quantidadeG?: unknown; medida?: unknown; descricao?: unknown; preparo?: unknown };
export type EntradaRefeicao = { refeicao?: unknown; refeicaoNome?: unknown; horario?: unknown; local?: unknown; itens?: unknown };
export type EntradaRecordatorio = { diaRelatado?: unknown; diaAtipico?: unknown; observacao?: unknown; refeicoes?: unknown };

type ItemValido = {
  id: string;
  refeicao: string;
  refeicaoNome: string | null;
  horario: string | null;
  local: string | null;
  foodId: string | null;
  quantidadeG: number | null;
  medida: MedidaDoItem | null;
  medidaCaseiraTxt: string | null;
  /** Item sem cadastro: o texto do item; com alimento: o preparo. */
  descricao: string | null;
  ordem: number;
};
type Validado = { diaRelatado: string; diaAtipico: boolean; observacao: string | null; itens: ItemValido[] };

const HORARIO = /^([01]\d|2[0-3]):[0-5]\d$/;
const texto = (v: unknown): string => (typeof v === 'string' ? semInvalidosNoBanco(normalizarTexto(v)) : '');
const textoLivre = (v: unknown): string => (typeof v === 'string' ? semInvalidosNoBanco(v).trim() : '');
const entre = (s: string, min: number, max: number) => caracteres(s) >= min && caracteres(s) <= max;
const objeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Spec §3 (QP-D16): só a nutricionista registra e lê; conferido antes de abrir a transação. */
function soNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('recordatorio: só a sessão nutri');
}

/**
 * RN-540: valida tudo no servidor antes de abrir a transação (todos os CHECKs conferidos aqui: nenhum 23514 leva a linha ao
 * log do Postgres). A janela do dia relatado é conferida só no TypeScript, com `hoje` no fuso do consultório (RN-557).
 */
function validar(entrada: unknown, hoje: string): Validado {
  const o = (entrada ?? {}) as EntradaRecordatorio;
  if (!objeto(o) || !Array.isArray(o.refeicoes)) throw new RecordatorioError({ geral: MSG_RECORDATORIO.erro.invalido });
  const erros: Record<string, string> = {};
  const desde = somarDias(hoje, -DIAS_PARA_TRAS_MAX);
  const dia = typeof o.diaRelatado === 'string' && dataValida(o.diaRelatado) ? o.diaRelatado : null;
  if (!dia || dia < desde || dia > hoje) erros.diaRelatado = MSG_RECORDATORIO.erro.dia(formatarData(desde));
  const observacao = textoLivre(o.observacao);
  if (caracteres(observacao) > OBSERVACAO_MAX) erros.observacao = MSG_RECORDATORIO.erro.observacao;
  const refeicoes = o.refeicoes as unknown[];
  const total = refeicoes.reduce<number>((n, r) => n + (objeto(r) && Array.isArray(r.itens) ? r.itens.length : 0), 0);
  if (refeicoes.length > MAX_REFEICOES_RECORDATORIO || total > MAX_ITENS_RECORDATORIO) throw new RecordatorioError({ geral: MSG_RECORDATORIO.erro.limite });
  if (!total && !refeicoes.length) erros.geral = MSG_RECORDATORIO.erro.semItens;
  const itens: ItemValido[] = [];
  const ids = new Set<string>();
  refeicoes.forEach((r, n) => {
    if (!objeto(r) || !Array.isArray(r.itens)) throw new RecordatorioError({ geral: MSG_RECORDATORIO.erro.invalido });
    const ch = `refeicao:${n}`;
    const refeicao = typeof r.refeicao === 'string' && (REFEICOES_DO_DIARIO as readonly string[]).includes(r.refeicao) ? r.refeicao : null;
    if (!refeicao) erros[`${ch}:refeicao`] = MSG_RECORDATORIO.erro.refeicao;
    let refeicaoNome: string | null = null;
    if (refeicao === 'Outro') {
      refeicaoNome = texto(r.refeicaoNome);
      if (!entre(refeicaoNome, REFEICAO_NOME.min, REFEICAO_NOME.max)) erros[`${ch}:refeicaoNome`] = MSG_RECORDATORIO.erro.refeicaoNome;
    }
    const horarioTxt = typeof r.horario === 'string' ? r.horario.trim() : '';
    if (horarioTxt && !HORARIO.test(horarioTxt)) erros[`${ch}:horario`] = MSG_RECORDATORIO.erro.horario;
    const local = texto(r.local);
    if (local && !entre(local, LOCAL.min, LOCAL.max)) erros[`${ch}:local`] = MSG_RECORDATORIO.erro.local;
    if (!r.itens.length) erros[ch] = MSG_RECORDATORIO.erro.refeicaoVazia;
    r.itens.forEach((x: unknown) => {
      if (!objeto(x) || !idValido(x.id) || ids.has(x.id)) throw new RecordatorioError({ geral: MSG_RECORDATORIO.erro.invalido });
      ids.add(x.id);
      const ci = `item:${x.id}`;
      const preparo = textoLivre(x.preparo);
      const base = { id: x.id, refeicao: refeicao ?? '', refeicaoNome, horario: horarioTxt || null, local: local || null, ordem: itens.length };
      if (x.foodId === null || x.foodId === undefined || x.foodId === '') {
        const descricao = texto(x.descricao);
        if (!entre(descricao, SEM_CADASTRO.min, SEM_CADASTRO.max)) erros[`${ci}:descricao`] = MSG_RECORDATORIO.erro.semCadastro;
        itens.push({ ...base, foodId: null, quantidadeG: null, medida: null, medidaCaseiraTxt: null, descricao });
        return;
      }
      if (!idValido(x.foodId)) erros[`${ci}:foodId`] = MSG_RECORDATORIO.erro.alimento;
      let medida: MedidaDoItem | null = null;
      let gramas: number | null;
      if (x.medida !== null && x.medida !== undefined) {
        const m = medidaSchema.safeParse(x.medida);
        medida = m.success ? m.data : null;
        gramas = m.success ? lerQuantidade(gramasDaMedida(m.data.qtd, m.data.gramas)) : null;
      } else {
        const g = lerQuantidade(x.quantidadeG);
        gramas = g === null ? null : arredondar(g, 2);
      }
      if (gramas === null) erros[`${ci}:quantidadeG`] = MSG_RECORDATORIO.erro.quantidade;
      if (preparo && caracteres(preparo) > PREPARO_MAX) erros[`${ci}:preparo`] = MSG_RECORDATORIO.erro.preparo;
      itens.push({
        ...base, foodId: x.foodId as string, quantidadeG: gramas, medida, medidaCaseiraTxt: medida ? textoMedida(medida.qtd, medida) : null, descricao: preparo || null,
      });
    });
  });
  if (!itens.length && !Object.keys(erros).length) erros.geral = MSG_RECORDATORIO.erro.semItens;
  if (Object.keys(erros).length) throw new RecordatorioError(erros);
  return { diaRelatado: dia!, diaAtipico: o.diaAtipico === true, observacao: observacao || null, itens };
}

/** Comparação estável: o jsonb devolve as chaves em outra ordem que o objeto validado. */
const canonico = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canonico) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonico((v as Record<string, unknown>)[k])])) : v;
const iguais = (a: unknown, b: unknown) => JSON.stringify(canonico(a)) === JSON.stringify(canonico(b));

/** RN-237: `fonte`, versão e selo pela fonte do alimento (`foods.fonte`, nunca `tenant_id`), como em `publicarPlano`. */
const porFonte = (valor: (f: (typeof FONTES_DE_ALIMENTO)[number]) => string | null) =>
  sql.join(
    FONTES_DE_ALIMENTO.map((f) => sql`when ${f} then ${valor(f)}::text`),
    sql` `,
  );

/**
 * RN-541: congela, na transação, os valores por 100 g do alimento nos itens `ids` (novos ou com alimento ou quantidade
 * alterados), no formato `NutrientesCongelados` do Plano 19. O `foods` é lido pela RLS (TACO/USDA públicas ou "Meu
 * alimento" do próprio consultório): alimento que a RLS esconde não congela, e quem chama já o recusou antes.
 */
async function congelar(tx: Tx, recordatorioId: string, ids: string[], now: Date): Promise<number> {
  if (!ids.length) return 0;
  const r = await tx.execute(sql`
    update recordatorio_itens ri set nutrientes = jsonb_build_object(
      'nome', f.nome,
      'origem', case f.fonte ${porFonte(seloDaFonte)} end,
      'fonte', f.fonte,
      'fonteVersao', case f.fonte ${porFonte((x) => (x === 'propria' ? null : FONTES[x].versao))} end,
      'fonteOrigem', o.fonte,
      'kcal', f.kcal, 'proteinaG', f.proteina_g, 'carboidratoG', f.carboidrato_g, 'lipidioG', f.lipidio_g, 'fibraG', f.fibra_g,
      'micros', coalesce(f.micros, '{}'::jsonb)),
      alimento_nome = left(f.nome, 200),
      updated_at = ${now}
    from foods f
    left join foods o on o.id = f.origem_food_id and f.fonte = 'propria' and o.fonte <> 'propria'
    where f.id = ri.food_id and ri.recordatorio_id = ${recordatorioId}
      and ri.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`);
  return r.rowCount ?? 0;
}

/**
 * RN-540, RN-541: grava o recordatório do paciente `ativo` ou `arquivado` (o de arquivado vale; bloqueado ou anonimizado é só
 * leitura). `id` nulo = recordatório novo. Os itens vão por diferença (molde de `salvarRascunho`): o id fora do mapa dos itens
 * deste recordatório vira INSERT (um id de outro recordatório cai na PK, nunca é atualizado nem movido), o item alterado, UPDATE,
 * e o que saiu, DELETE; só os itens novos ou com alimento ou quantidade alterados recongelam. Todo salvamento grava
 * `recordatorios.updated_at` (um "Alterou" por salvamento no Histórico; os itens ficam fora dele, QP-D36).
 */
export async function salvarRecordatorio(
  ctx: TenantContext,
  patientId: string,
  id: string | null,
  entrada: unknown,
  tenant: { fuso: string },
  deps: Deps = {},
): Promise<{ id: string }> {
  soNutri(ctx);
  if (id !== null && !idValido(id)) throw new RecordatorioNaoEncontradoError();
  const now = deps.now ?? new Date();
  const v = validar(entrada, hojeNoFuso(tenant.fuso, now));
  try {
    return await withTenant(
      ctx,
      async (tx) => {
        await carregarPacienteParaEscrita(tx, patientId);
        // o alimento tem de ser visível ao consultório (RLS de `foods`): a validação acima não abre o banco
        const foodIds = [...new Set(v.itens.flatMap((i) => (i.foodId ? [i.foodId] : [])))];
        const nomes = new Map(foodIds.length ? (await tx.select({ id: foods.id, nome: foods.nome }).from(foods).where(inArray(foods.id, foodIds))).map((f) => [f.id, f.nome.slice(0, 200)]) : []);
        const invisiveis = Object.fromEntries(v.itens.filter((i) => i.foodId && !nomes.has(i.foodId)).map((i) => [`item:${i.id}:foodId`, MSG_RECORDATORIO.erro.alimento]));
        if (Object.keys(invisiveis).length) throw new RecordatorioError(invisiveis);

        let recordatorioId: string;
        if (id === null) {
          const [r] = await tx
            .insert(recordatorios)
            .values({ tenantId: ctx.tenantId, patientId, diaRelatado: v.diaRelatado, diaAtipico: v.diaAtipico, observacao: v.observacao, criadoPor: ctx.actorUserId ?? '' })
            .returning({ id: recordatorios.id });
          recordatorioId = r.id;
        } else {
          const [r] = await tx.select({ id: recordatorios.id }).from(recordatorios).where(and(eq(recordatorios.id, id), eq(recordatorios.patientId, patientId))).for('update');
          if (!r) throw new RecordatorioNaoEncontradoError();
          recordatorioId = r.id;
          await tx
            .update(recordatorios)
            .set({ diaRelatado: v.diaRelatado, diaAtipico: v.diaAtipico, observacao: v.observacao, updatedAt: now })
            .where(eq(recordatorios.id, recordatorioId));
        }

        const atuais = new Map((await tx.select().from(recordatorioItens).where(eq(recordatorioItens.recordatorioId, recordatorioId))).map((i) => [i.id, i]));
        const novos = new Set(v.itens.map((i) => i.id));
        const sair = [...atuais.keys()].filter((i) => !novos.has(i));
        if (sair.length) await tx.delete(recordatorioItens).where(and(eq(recordatorioItens.recordatorioId, recordatorioId), inArray(recordatorioItens.id, sair)));

        const paraInserir: (typeof recordatorioItens.$inferInsert)[] = [];
        const paraCongelar: string[] = [];
        for (const i of v.itens) {
          const atual = atuais.get(i.id);
          // o nome copiado do alimento agora (o CHECK `recordatorio_itens_tipo` o exige com o alimento); o congelado traz o mesmo nome
          const dados = {
            alimentoNome: i.foodId ? (nomes.get(i.foodId) ?? null) : null,
            refeicao: i.refeicao, refeicaoNome: i.refeicaoNome, horario: i.horario, local: i.local, foodId: i.foodId, quantidadeG: i.quantidadeG,
            medida: i.medida, medidaCaseiraTxt: i.medidaCaseiraTxt, descricao: i.descricao, ordem: i.ordem,
          };
          if (!atual) {
            paraInserir.push({ id: i.id, tenantId: ctx.tenantId, patientId, recordatorioId, ...dados });
            if (i.foodId) paraCongelar.push(i.id);
            continue;
          }
          const mudouAlimento = atual.foodId !== i.foodId || atual.quantidadeG !== i.quantidadeG || (i.foodId !== null && atual.nutrientes === null);
          const igual = iguais(
            { refeicao: atual.refeicao, refeicaoNome: atual.refeicaoNome, horario: atual.horario?.slice(0, 5) ?? null, local: atual.local, foodId: atual.foodId, alimentoNome: atual.alimentoNome, quantidadeG: atual.quantidadeG, medida: atual.medida ?? null, medidaCaseiraTxt: atual.medidaCaseiraTxt, descricao: atual.descricao, ordem: atual.ordem },
            dados,
          );
          if (!igual) {
            // item sem cadastro não tem alimento: sem valores congelados
            await tx
              .update(recordatorioItens)
              .set({ ...dados, ...(i.foodId ? {} : { nutrientes: null }), updatedAt: now })
              .where(eq(recordatorioItens.id, i.id));
          }
          if (mudouAlimento && i.foodId) paraCongelar.push(i.id);
        }
        if (paraInserir.length) await tx.insert(recordatorioItens).values(paraInserir);
        const congelados = await congelar(tx, recordatorioId, paraCongelar, now);
        // fidelidade do prontuário: nenhum item com alimento fica sem a cópia dos valores
        if (congelados !== paraCongelar.length) throw new RecordatorioError(Object.fromEntries(paraCongelar.map((i) => [`item:${i}:foodId`, MSG_RECORDATORIO.erro.alimento])));
        return { id: recordatorioId };
      },
      deps.db ?? getDb(),
    );
  } catch (e) {
    // id de item que já é de outro recordatório: só acontece com corpo adulterado; nada foi gravado (a transação desfez)
    if (uniqueViolation(e) === 'recordatorio_itens_pkey') throw new RecordatorioError({ geral: MSG_RECORDATORIO.erro.invalido });
    throw e;
  }
}

export type RecordatorioNaLista = { id: string; diaRelatado: string; diaAtipico: boolean; itens: number; kcal: number | null };

/** RN-544: a lista da aba (dia relatado, nº de itens, kcal total). Com linhas, grava UM `auditRead` de lista (entidade `recordatorio`). */
export async function listarRecordatorios(ctx: TenantContext, patientId: string, deps: Deps = {}): Promise<RecordatorioNaLista[]> {
  soNutri(ctx);
  if (!idValido(patientId)) return [];
  return withTenant(
    ctx,
    async (tx) => {
      const maes = await tx
        .select({ id: recordatorios.id, diaRelatado: recordatorios.diaRelatado, diaAtipico: recordatorios.diaAtipico })
        .from(recordatorios)
        .where(eq(recordatorios.patientId, patientId))
        .orderBy(desc(recordatorios.diaRelatado), desc(recordatorios.createdAt))
        .limit(200);
      if (!maes.length) return [];
      const itens = await tx.select().from(recordatorioItens).where(and(eq(recordatorioItens.patientId, patientId), inArray(recordatorioItens.recordatorioId, maes.map((m) => m.id))));
      await auditRead(tx, { entidade: 'recordatorio', entidadeId: null, patientId });
      return maes.map((m) => {
        const doDia = itens.filter((i) => i.recordatorioId === m.id).map(comoItem);
        const t = totalDoRecordatorio(itensParaCalculo(doDia));
        return { id: m.id, diaRelatado: m.diaRelatado, diaAtipico: m.diaAtipico, itens: doDia.length, kcal: doDia.length > t.semCalculo ? t.total.kcal : null };
      });
    },
    deps.db ?? getDb(),
  );
}

/** O que a tela compara com o total (RN-543): o peso (g/kg), a meta do plano **publicado** e o cálculo de GET mais recente. */
export type ReferenciasDoPaciente = { pesoKg: number | null; metaKcal: number | null; getKcal: number | null };

/**
 * RN-543: o peso e o GET pela função existente `contextoDoPaciente` (as duas leituras já são auditadas, como em "Usar como
 * meta do plano") e a meta do plano publicado (`meal_plans.meta_kcal`). Sem plano ou sem GET, nulo. Não grava nada.
 */
export async function referenciasDoPaciente(ctx: TenantContext, patientId: string, tenant: { fuso: string }, deps: Deps = {}): Promise<ReferenciasDoPaciente> {
  soNutri(ctx);
  if (!idValido(patientId)) return { pesoKg: null, metaKcal: null, getKcal: null };
  const db = deps.db ?? getDb();
  const [contexto, plano] = await Promise.all([
    contextoDoPaciente(ctx, patientId, tenant.fuso, db),
    withTenant(ctx, async (tx) => (await tx.select({ meta: mealPlans.metaKcal }).from(mealPlans).where(and(eq(mealPlans.patientId, patientId), eq(mealPlans.status, 'publicado'))))[0], db),
  ]);
  return { pesoKg: contexto.pesoKg, metaKcal: plano?.meta ?? null, getKcal: contexto.calculos[0]?.kcal ?? null };
}

export type RecordatorioAberto = ReferenciasDoPaciente & {
  id: string;
  diaRelatado: string;
  diaAtipico: boolean;
  observacao: string | null;
  refeicoes: RefeicaoAberta[];
  comparacao: ReturnType<typeof comparacaoDoRecordatorio>;
};

/** RN-544: abre um recordatório (com o id no `auditRead`) e traz as referências da RN-543. Outro paciente ou consultório → nulo. */
export async function abrirRecordatorio(ctx: TenantContext, patientId: string, id: string, tenant: { fuso: string }, deps: Deps = {}): Promise<RecordatorioAberto | null> {
  soNutri(ctx);
  if (!idValido(patientId) || !idValido(id)) return null;
  const lido = await withTenant(
    ctx,
    async (tx) => {
      const [r] = await tx.select().from(recordatorios).where(and(eq(recordatorios.id, id), eq(recordatorios.patientId, patientId)));
      if (!r) return null;
      const itens = await tx.select().from(recordatorioItens).where(eq(recordatorioItens.recordatorioId, id));
      await auditRead(tx, { entidade: 'recordatorio', entidadeId: id, patientId });
      return { r, itens };
    },
    deps.db ?? getDb(),
  );
  if (!lido) return null;
  const ref = await referenciasDoPaciente(ctx, patientId, tenant, deps);
  const refeicoes = agruparRefeicoes(lido.itens);
  const total = totalDoRecordatorio(itensParaCalculo(refeicoes.flatMap((x) => x.itens)));
  return {
    id: lido.r.id,
    diaRelatado: lido.r.diaRelatado,
    diaAtipico: lido.r.diaAtipico,
    observacao: lido.r.observacao,
    refeicoes,
    ...ref,
    comparacao: comparacaoDoRecordatorio(total.total.kcal, ref.metaKcal, ref.getKcal),
  };
}
