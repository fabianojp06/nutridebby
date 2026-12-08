import { and, count, desc, eq, max } from 'drizzle-orm';
import type { z } from 'zod';
import { getDb, type Db, type Tx } from '@/db/client';
import { anthropometry, anthropometryFiles, anthropometryVersoes, consultations, patients, type AnthropometryRow, type IaTarefaRow, type PatientRow } from '@/db/schema';
import { TenantContextError, withTenant, type TenantContext } from '@/db/tenant';
import { arredondar, casasDecimais, decimalEntre, decimalOpcionalEntre, formatarDecimal, lerDecimal } from '@/lib/numero';
import { encerrarImportacao, travarTarefaBia, type TarefaBia } from '@/modules/ia/bioimpedancia/conferencia';
import { removerRelatorio } from '@/modules/ia/bioimpedancia/pedido';
import { autorizacaoDaTarefa, vigentePara } from '@/modules/ia/autorizacao';
import type { DestinoIA } from '@/modules/ia/constantes';
import { limpar } from '@/modules/ia/resposta-leitura';
import type { ResultadoBioimpedancia } from '@/modules/ia/tipos';
import { auditRead, nomesDosAtores } from '@/modules/plataforma/audit';
import { apagarArquivo } from '@/modules/plataforma/armazenamento';
import {
  CAMPOS_BIA,
  CAMPOS_LIDOS_PELA_IA,
  CHAVES_DE_DIAMETRO,
  CHAVES_WELTMAN,
  CIRCUNFERENCIAS_LEGADAS,
  COLUNAS_DA_VERSAO,
  FASES,
  GRUPOS_DE_CIRCUNFERENCIA,
  IDS_DE_CIRCUNFERENCIA,
  METODOS,
  MSG_ANTROPO,
  MSG_LEITURA_BIA,
  rotuloDaCircunferencia,
  SUCESSORA_DA_LEGADA,
  type Fase,
  type CampoLidoPelaIa,
  type Lado,
  type MetodoComposicao,
} from './antropometria-constantes';
import { MSG_ATENDIMENTO } from './atendimentos';
import {
  anexarRelatorioImportado,
  apagarLinhaDoArquivo,
  arquivosDaAvaliacao,
  arquivosParaExcluir,
  arquivosPorAvaliacao,
  AvaliacaoNaoEncontradaError,
  travarParaExcluir,
  type ArquivoDaAvaliacao,
} from './avaliacao-arquivos';
import { carregarPacienteParaEscrita, idValido, MSG_CADASTRO_INCOMPLETO } from './base';
import { dataValida, formatarData, hojeNoFuso, idadeEm } from './datas';
import { faseDaAvaliacao, fasePadrao, metodoDaAvaliacao } from './ferramentas-avaliacao';
import {
  avisosDePopulacao,
  calcularComposicao,
  DOBRAS,
  dobrasDoProtocolo,
  dobrasNormalizadas,
  PROTOCOLOS,
  rotuloDoProtocolo,
  WELTMAN,
  type DefProtocolo,
  type DobraId,
  type Sexo,
} from './formulas-composicao';

export { MSG_ANTROPO } from './antropometria-constantes';
// a classe mora em avaliacao-arquivos.ts (a inclusão de arquivo também a lança) e continua saindo daqui para quem já a importa
export { AvaliacaoNaoEncontradaError } from './avaliacao-arquivos';

/**
 * Erros por campo (os `name` do formulário): `data`, `pesoKg`, `alturaCm`, `pesoEstimado`, `alturaEstimada`, `fase`,
 * `igSemanas`, `pesoPreGestacionalKg`, `circ_<id>`, `legado_<id>`, `diam_<id>`, `alturaJoelhoCm`, `metodo`, `protocolo`,
 * `dobra_<id>`, `bia_<id>`, `weltman_<id>`, `observacao`, `justificativa` e `geral`. Os textos são só os de `MSG_ANTROPO`
 * (e o de `MSG_ATENDIMENTO`): nunca o valor digitado (regra 3, RN-369).
 */
export class AntropometriaError extends Error {
  override name = 'AntropometriaError';
  constructor(readonly erros: Record<string, string>) {
    super('Medidas inválidas');
  }
}

type Legada = (typeof CIRCUNFERENCIAS_LEGADAS)[number]['id'];

export type EntradaAntropometria = {
  data: unknown;
  pesoKg: unknown;
  alturaCm: unknown;
  pesoEstimado?: unknown;
  alturaEstimada?: unknown;
  fase: unknown;
  igSemanas?: unknown;
  igDias?: unknown;
  pesoPreGestacionalKg?: unknown;
  circunferencias: Record<string, unknown>;
  /** RN-331, só na edição: `'d'`, `'e'` ou `'nao_sei'`. */
  ladoDaLegada?: Partial<Record<Legada, unknown>>;
  diametros: Partial<Record<(typeof CHAVES_DE_DIAMETRO)[number], unknown>>;
  alturaJoelhoCm?: unknown;
  metodo: unknown;
  protocolo?: unknown;
  dobras: Partial<Record<DobraId, unknown>>;
  bioimpedancia: Record<string, unknown>;
  weltman: Partial<Record<(typeof CHAVES_WELTMAN)[number], unknown>>;
  observacao?: unknown;
  consultationId?: string | null;
};

/** Os campos com prefixo (`circ_cintura` → `cintura`), todos — uma chave fora da lista é recusada pelo serviço. */
function comPrefixo(v: Record<string, string>, prefixo: string): Record<string, string> {
  return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (k.startsWith(prefixo) && k.length > prefixo.length ? [[k.slice(prefixo.length), x]] : [])));
}

/** Formato antigo (antes do Plano 21): sem `metodo`, `jp3`/`jp7` → `dobras`; o resto → `nenhum`. */
const metodoDoFormatoAntigo = (protocolo: unknown): MetodoComposicao => (protocolo === 'jp3' || protocolo === 'jp7' ? 'dobras' : 'nenhum');

/**
 * Campos do formulário → entrada do serviço. Os `name`: `data`, `pesoKg`, `alturaCm`, `pesoEstimado`, `alturaEstimada`
 * (`'true'`/`'false'`), `fase`, `igSemanas`, `igDias`, `pesoPreGestacionalKg`, `circ_<id>`, `legado_<id>`, `diam_<id>`,
 * `alturaJoelhoCm`, `metodo`, `protocolo`, `dobra_<id>`, `bia_<id>`, `weltman_<id>`, `observacao`, `consultationId`. Os
 * `estimativa_*` (campos das ferramentas, não gravados) ficam de fora. Compatível com o formato antigo: sem `metodo`, deriva
 * `dobras` do protocolo `jp3`/`jp7` e `nenhum` do resto; sem `fase`, o serviço usa `fasePadrao(nascimento, data)`.
 */
export function entradaDoFormulario(v: Record<string, string>): EntradaAntropometria {
  return {
    data: v.data,
    pesoKg: v.pesoKg,
    alturaCm: v.alturaCm,
    pesoEstimado: v.pesoEstimado,
    alturaEstimada: v.alturaEstimada,
    fase: v.fase,
    igSemanas: v.igSemanas,
    igDias: v.igDias,
    pesoPreGestacionalKg: v.pesoPreGestacionalKg,
    circunferencias: comPrefixo(v, 'circ_'),
    ladoDaLegada: comPrefixo(v, 'legado_'),
    diametros: comPrefixo(v, 'diam_'),
    alturaJoelhoCm: v.alturaJoelhoCm,
    metodo: v.metodo === undefined ? metodoDoFormatoAntigo(v.protocolo) : v.metodo,
    protocolo: v.protocolo,
    dobras: comPrefixo(v, 'dobra_'),
    bioimpedancia: comPrefixo(v, 'bia_'),
    weltman: comPrefixo(v, 'weltman_'),
    observacao: v.observacao,
    consultationId: v.consultationId || null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Validação (a mesma no registro e na edição, RN-342)

function campo<T>(schema: z.ZodType<T>, valor: unknown, chave: string, erros: Record<string, string>): T | undefined {
  const r = schema.safeParse(valor);
  if (r.success) return r.data;
  erros[chave] = r.error.issues[0].message;
  return undefined;
}

const PESO = decimalEntre(MSG_ANTROPO.peso, 1, 400);
const ALTURA = decimalEntre(MSG_ANTROPO.altura, 30, 250);
const CIRC = decimalOpcionalEntre(MSG_ANTROPO.circunferencia, 5, 300);
const DOBRA = decimalOpcionalEntre(MSG_ANTROPO.dobra, 1, 100);
const DIAMETRO = decimalOpcionalEntre(MSG_ANTROPO.diametroFaixa, 3, 20);
const JOELHO = decimalOpcionalEntre(MSG_ANTROPO.alturaJoelhoFaixa, 30, 70);
const WELTMAN_CM = decimalEntre(MSG_ANTROPO.weltmanFaixa, 30, 250);
const PERCENTUAL = decimalOpcionalEntre(MSG_ANTROPO.percentualFaixa, 0, 100);
const PERC_GORDURA_BIA = decimalEntre(MSG_ANTROPO.percentualFaixa, 0, 100);
const PESO_PRE = decimalEntre(MSG_ANTROPO.pesoPreGestacionalFaixa, 30, 300);
/** Faixas numéricas próprias de `CAMPOS_BIA` (as outras são percentual ou massa). */
const MSG_FAIXA_BIA: Record<string, string> = { gordura_visceral_nivel: MSG_ANTROPO.nivelFaixa, idade_metabolica: MSG_ANTROPO.idadeMetabolicaFaixa };

const LEGADAS: readonly string[] = CIRCUNFERENCIAS_LEGADAS.map((l) => l.id);
const ehLegada = (id: string): id is Legada => LEGADAS.includes(id);
const IDS_NOVOS = new Set(IDS_DE_CIRCUNFERENCIA);
const IDS_DE_DOBRA = new Set<string>(DOBRAS.map((d) => d.id));

/** Vazio = ausente (o formulário manda todos os campos, preenchidos ou não). */
const preenchido = (v: unknown): boolean => !(v === undefined || v === null || (typeof v === 'string' && v.trim() === ''));
/** Tamanho em caracteres, como o `char_length` do Postgres (um emoji conta 1, não 2). */
const caracteres = (s: string): number => [...s].length;

function marcaDeEstimado(v: unknown, chave: string, erros: Record<string, string>): boolean {
  if (v === true || v === 'true') return true;
  if (v === false || v === 'false' || !preenchido(v)) return false;
  erros[chave] = MSG_ANTROPO.formulario;
  return false;
}

/** Texto livre opcional (observação): sem NUL, até `max` caracteres; vazio → nulo. Quebras de linha ficam. */
function textoOpcional(v: unknown, max: number, msgFaixa: string, chave: string, erros: Record<string, string>): string | null {
  if (!preenchido(v)) return null;
  if (typeof v !== 'string' || v.includes('\0')) {
    erros[chave] = MSG_ANTROPO.formulario;
    return null;
  }
  const t = v.trim();
  if (caracteres(t) > max) erros[chave] = msgFaixa;
  return t;
}

type Validado = {
  data: string;
  peso: number;
  altura: number;
  pesoEstimado: boolean;
  alturaEstimada: boolean;
  /** `null` = o padrão pela idade (`fasePadrao`), decidido com o paciente. */
  fase: Fase | null;
  idadeGestacionalDias: number | null;
  pesoPreGestacionalKg: number | null;
  circunferencias: Record<string, number>;
  /** Os legados que vieram no formulário (só a edição os aceita, RN-331). */
  legadas: Partial<Record<Legada, { valor: number | null; lado: Lado | null }>>;
  diametros: Record<string, number>;
  alturaJoelhoCm: number | null;
  metodo: MetodoComposicao;
  protocolo: DefProtocolo | null;
  dobras: Partial<Record<DobraId, number>>;
  bioimpedancia: Record<string, number | string | boolean>;
  percGorduraBia: number | null;
  weltman: { abdome_1: number; abdome_2: number } | null;
  observacao: string | null;
  /** RN-335: a soma das massas (não bloqueia). */
  avisos: string[];
};

/**
 * Tudo o que não depende do paciente nem da linha gravada (RN-331 a RN-344). Os dados dos métodos não escolhidos não são
 * validados: são descartados ao salvar (RN-333). Os erros vão todos para `erros` (nenhum erro = devolve o validado).
 */
function validarCampos(input: EntradaAntropometria, tenant: { fuso: string }, now: Date, nova: boolean, erros: Record<string, string>): Validado | null {
  const data = typeof input.data === 'string' ? input.data.trim() : '';
  if (!dataValida(data)) erros.data = MSG_ANTROPO.data;
  else if (data > hojeNoFuso(tenant.fuso, now)) erros.data = MSG_ANTROPO.futuro;
  const peso = campo(PESO, input.pesoKg, 'pesoKg', erros);
  const altura = campo(ALTURA, input.alturaCm, 'alturaCm', erros);
  const pesoEstimado = marcaDeEstimado(input.pesoEstimado, 'pesoEstimado', erros);
  const alturaEstimada = marcaDeEstimado(input.alturaEstimada, 'alturaEstimada', erros);

  // Fase (RN-341): vazia = padrão pela idade; gestante com idade gestacional e peso antes da gestação
  let fase: Fase | null = null;
  if (preenchido(input.fase)) {
    if ((FASES as readonly unknown[]).includes(input.fase)) fase = input.fase as Fase;
    else erros.fase = MSG_ANTROPO.formulario;
  }
  let idadeGestacionalDias: number | null = null;
  let pesoPreGestacionalKg: number | null = null;
  if (fase === 'gestante') {
    const s = lerDecimal(input.igSemanas);
    const d = lerDecimal(input.igDias);
    if (s === null && d === null) erros.igSemanas = MSG_ANTROPO.informeIdadeGestacional;
    else {
      const semanas = s ?? 0;
      const dias = d ?? 0;
      const total = semanas * 7 + dias;
      if (!Number.isInteger(semanas) || !Number.isInteger(dias) || semanas < 0 || semanas > 42 || dias < 0 || dias > 6 || total < 7 || total > 300) {
        erros.igSemanas = MSG_ANTROPO.idadeGestacionalFaixa;
      } else idadeGestacionalDias = total;
    }
    if (lerDecimal(input.pesoPreGestacionalKg) === null) erros.pesoPreGestacionalKg = MSG_ANTROPO.informePesoPreGestacional;
    else {
      const pre = campo(PESO_PRE, input.pesoPreGestacionalKg, 'pesoPreGestacionalKg', erros);
      if (pre !== undefined) pesoPreGestacionalKg = arredondar(pre, 2);
    }
  }

  // Circunferências (RN-331): os 20 ids; os legados só na edição de uma avaliação que os tem (conferido com a linha
  // gravada, em montarValores); numa avaliação nova, recusados já aqui; o resto é recusado
  const circunferencias: Record<string, number> = {};
  const legadas: Validado['legadas'] = {};
  for (const [id, valor] of Object.entries(input.circunferencias ?? {})) {
    if (nova && ehLegada(id)) {
      if (preenchido(valor)) erros[`circ_${id}`] = MSG_ANTROPO.formulario;
    } else if (IDS_NOVOS.has(id) || ehLegada(id)) {
      const n = campo(CIRC, valor, `circ_${id}`, erros);
      const v = typeof n === 'number' ? arredondar(n, 1) : null;
      if (ehLegada(id)) legadas[id] = { valor: v, lado: null };
      else if (v !== null) circunferencias[id] = v;
    } else if (preenchido(valor)) erros[`circ_${id}`] = MSG_ANTROPO.formulario;
  }
  for (const [id, lado] of Object.entries(input.ladoDaLegada ?? {})) {
    if (!ehLegada(id)) {
      if (preenchido(lado)) erros[`legado_${id}`] = MSG_ANTROPO.formulario;
    } else if (lado === 'd' || lado === 'e') legadas[id] = { valor: legadas[id]?.valor ?? null, lado };
    else if (preenchido(lado) && lado !== 'nao_sei') erros[`legado_${id}`] = MSG_ANTROPO.formulario;
  }

  // Diâmetros e altura do joelho (RN-332)
  const diametros: Record<string, number> = {};
  for (const [id, valor] of Object.entries(input.diametros ?? {})) {
    if ((CHAVES_DE_DIAMETRO as readonly string[]).includes(id)) {
      const n = campo(DIAMETRO, valor, `diam_${id}`, erros);
      if (typeof n === 'number') diametros[id] = arredondar(n, 1);
    } else if (preenchido(valor)) erros[`diam_${id}`] = MSG_ANTROPO.formulario;
  }
  const joelho = campo(JOELHO, input.alturaJoelhoCm, 'alturaJoelhoCm', erros);

  // Método (RN-333): sempre gravado; gestante só nenhum ou bioimpedância (AF-D47)
  const bruto = input.metodo === undefined ? metodoDoFormatoAntigo(input.protocolo) : input.metodo;
  let metodo: MetodoComposicao = 'nenhum';
  if ((METODOS as readonly unknown[]).includes(bruto)) metodo = bruto as MetodoComposicao;
  else erros.metodo = MSG_ANTROPO.formulario;
  const gestanteSemDobras = fase === 'gestante' && (metodo === 'dobras' || metodo === 'weltman');
  if (gestanteSemDobras) erros.metodo = MSG_ANTROPO.gestanteSemDobras;

  let protocolo: DefProtocolo | null = null;
  let dobras: Partial<Record<DobraId, number>> = {};
  if (metodo === 'dobras' && !gestanteSemDobras) {
    // RN-356 (AF-D34): só os protocolos validados; o resto, inclusive um id desconhecido, é "Protocolo indisponível."
    protocolo = PROTOCOLOS.find((p) => p.id === input.protocolo && p.validada) ?? null;
    if (!protocolo) erros.protocolo = MSG_ANTROPO.protocoloIndisponivel;
    const brutas: Partial<Record<DobraId, number>> = {};
    for (const [id, valor] of Object.entries(input.dobras ?? {})) {
      if (IDS_DE_DOBRA.has(id)) {
        const n = campo(DOBRA, valor, `dobra_${id}`, erros);
        if (typeof n === 'number') brutas[id as DobraId] = n;
      } else if (preenchido(valor)) erros[`dobra_${id}`] = MSG_ANTROPO.formulario;
    }
    dobras = dobrasNormalizadas(brutas);
  }

  // Bioimpedância (RN-335): os campos de CAMPOS_BIA; o %G também vai para a coluna perc_gordura (RN-337)
  const bioimpedancia: Record<string, number | string | boolean> = {};
  let percGorduraBia: number | null = null;
  const avisos: string[] = [];
  if (metodo === 'bioimpedancia') {
    const entrada = input.bioimpedancia ?? {};
    for (const id of Object.keys(entrada)) if (!CAMPOS_BIA.some((c) => c.id === id) && preenchido(entrada[id])) erros[`bia_${id}`] = MSG_ANTROPO.formulario;
    for (const c of CAMPOS_BIA) {
      const valor = entrada[c.id];
      const chave = `bia_${c.id}`;
      if (c.id === 'equipamento') {
        // 2 a 60 caracteres, sem NUL nem quebra de linha
        if (typeof valor === 'string' && /[\0\r\n]/.test(valor)) erros[chave] = MSG_ANTROPO.formulario;
        else {
          const t = typeof valor === 'string' ? valor.trim() : '';
          if (caracteres(t) < 2 || caracteres(t) > 60) erros[chave] = MSG_ANTROPO.informeEquipamento;
          else bioimpedancia.equipamento = t;
        }
      } else if (c.id === 'jejum') {
        if (valor === 'sim') bioimpedancia.jejum = true;
        else if (valor === 'nao') bioimpedancia.jejum = false;
        else if (preenchido(valor) && valor !== 'nao_informado') erros[chave] = MSG_ANTROPO.formulario;
      } else if (c.id === 'perc_gordura') {
        const n = campo(PERC_GORDURA_BIA, valor, chave, erros);
        if (n !== undefined) bioimpedancia.perc_gordura = percGorduraBia = arredondar(n, 2);
      } else if (c.faixa === 'percentual') {
        const n = campo(PERCENTUAL, valor, chave, erros);
        if (typeof n === 'number') bioimpedancia[c.id] = arredondar(n, 2);
      } else if (c.faixa === 'massa') {
        // de 0 até o peso da avaliação
        const n = lerDecimal(valor);
        if (n === null) continue;
        if (Number.isNaN(n) || n < 0) erros[chave] = MSG_ANTROPO.formulario;
        else if (peso !== undefined && n > peso) erros[chave] = MSG_ANTROPO.massaAcimaDoPeso;
        else bioimpedancia[c.id] = arredondar(n, 2);
      } else if (c.faixa !== null) {
        const n = lerDecimal(valor);
        if (n === null) continue;
        if (Number.isNaN(n) || n < c.faixa.min || n > c.faixa.max || (c.faixa.inteiro && !Number.isInteger(n))) erros[chave] = MSG_FAIXA_BIA[c.id] ?? MSG_ANTROPO.formulario;
        else bioimpedancia[c.id] = arredondar(n, 2);
      }
    }
    const gorda = bioimpedancia.massa_gorda_kg;
    const magra = bioimpedancia.massa_magra_kg;
    if (typeof gorda === 'number' && typeof magra === 'number' && peso !== undefined) {
      const soma = gorda + magra;
      const pesoGravado = arredondar(peso, 2);
      if (arredondar(Math.abs(soma - pesoGravado), 2) > 1) avisos.push(MSG_ANTROPO.somaDasMassas(formatarDecimal(soma, 1), formatarDecimal(pesoGravado, 1)));
    }
  }

  // Weltman (RN-336): os dois abdomes, de 30 a 250 cm
  let weltman: Validado['weltman'] = null;
  if (metodo === 'weltman' && !gestanteSemDobras) {
    if (!WELTMAN.validada) erros.metodo = MSG_ANTROPO.protocoloIndisponivel; // RN-356 (AF-D34)
    const entrada: Record<string, unknown> = input.weltman ?? {};
    for (const id of Object.keys(entrada)) if (!(CHAVES_WELTMAN as readonly string[]).includes(id) && preenchido(entrada[id])) erros[`weltman_${id}`] = MSG_ANTROPO.formulario;
    const a1 = campo(WELTMAN_CM, entrada.abdome_1, 'weltman_abdome_1', erros);
    const a2 = campo(WELTMAN_CM, entrada.abdome_2, 'weltman_abdome_2', erros);
    if (a1 !== undefined && a2 !== undefined) weltman = { abdome_1: arredondar(a1, 1), abdome_2: arredondar(a2, 1) };
  }

  const observacao = textoOpcional(input.observacao, 2000, MSG_ANTROPO.observacaoFaixa, 'observacao', erros);

  if (Object.keys(erros).length || peso === undefined || altura === undefined) return null;
  return {
    data,
    peso: arredondar(peso, 2),
    altura: arredondar(altura, 1),
    pesoEstimado,
    alturaEstimada,
    fase,
    idadeGestacionalDias,
    pesoPreGestacionalKg,
    circunferencias,
    legadas,
    diametros,
    alturaJoelhoCm: typeof joelho === 'number' ? arredondar(joelho, 1) : null,
    metodo,
    protocolo,
    dobras,
    bioimpedancia,
    percGorduraBia,
    weltman,
    observacao,
    avisos,
  };
}

/** RN-342: a justificativa da edição, de 5 a 500 caracteres, sem NUL. */
function validarJustificativa(v: unknown, erros: Record<string, string>): string | null {
  if (typeof v === 'string' && v.includes('\0')) {
    erros.justificativa = MSG_ANTROPO.formulario;
    return null;
  }
  const t = typeof v === 'string' ? v.trim() : '';
  if (caracteres(t) < 5 || caracteres(t) > 500) {
    erros.justificativa = MSG_ANTROPO.justificativaFaixa;
    return null;
  }
  return t;
}

/** As colunas clínicas que o serviço grava (as de `COLUNAS_DA_VERSAO`). */
type ValoresClinicos = Pick<
  AnthropometryRow,
  | 'data'
  | 'pesoKg'
  | 'alturaCm'
  | 'circunferencias'
  | 'dobrasMm'
  | 'protocolo'
  | 'densidade'
  | 'percGordura'
  | 'metodoComposicao'
  | 'fase'
  | 'idadeGestacionalDias'
  | 'pesoPreGestacionalKg'
  | 'diametrosCm'
  | 'bioimpedancia'
  | 'weltmanCm'
  | 'alturaJoelhoCm'
  | 'alturaEstimada'
  | 'pesoEstimado'
  | 'observacao'
  | 'versaoFormulas'
>;

const sexoDo = (p: { sexo: string | null }): Sexo | null => (p.sexo === 'F' || p.sexo === 'M' ? p.sexo : null);

function rotuloDaSucessora(id: Legada): string {
  const prefixo = SUCESSORA_DA_LEGADA[id];
  for (const g of GRUPOS_DE_CIRCUNFERENCIA) for (const m of g.medidas) if (m.prefixo === prefixo) return m.rotulo;
  throw new Error('sucessora desconhecida');
}

/**
 * O que depende do paciente e da linha gravada (na transação, sob as travas): data × nascimento, gestante × sexo, os
 * legados (só na edição, RN-331) e o %G pelo método (RN-333, RN-334, RN-336, RN-356). Devolve as colunas a gravar.
 */
function montarValores(
  v: Validado,
  p: PatientRow,
  linha: AnthropometryRow | null,
): { valores: ValoresClinicos; aviso: string | null; avisos: string[]; calculouComVersao: number | null } {
  const erros: Record<string, string> = {};
  if (p.dataNascimento && v.data < p.dataNascimento) erros.data = MSG_ANTROPO.antesDoNascimento;
  const sexo = sexoDo(p);
  const fase: Fase = v.fase ?? fasePadrao(p.dataNascimento, v.data);
  if (fase === 'gestante') {
    if (p.sexo === null) erros.fase = MSG_ANTROPO.gestanteSemSexo;
    else if (sexo !== 'F') erros.fase = MSG_ANTROPO.formulario;
  }

  const circunferencias: Record<string, number> = { ...v.circunferencias };
  for (const [id, l] of Object.entries(v.legadas) as [Legada, { valor: number | null; lado: Lado | null }][]) {
    if (linha === null || !Object.hasOwn(linha.circunferencias, id)) {
      // RN-331: o legado é só de leitura — numa avaliação nova (ou que não o tem), recusado
      if (l.valor !== null) erros[`circ_${id}`] = MSG_ANTROPO.formulario;
      continue;
    }
    if (l.valor === null) continue; // apagado na edição
    if (l.lado === null) {
      circunferencias[id] = l.valor; // "Não sei (manter como medida antiga)"
      continue;
    }
    const destino = `${SUCESSORA_DA_LEGADA[id]}_${l.lado}`;
    if (circunferencias[destino] !== undefined) erros[`legado_${id}`] = MSG_ANTROPO.legadoLadoOcupado(MSG_ANTROPO.lados[l.lado].toLowerCase(), rotuloDaSucessora(id));
    else circunferencias[destino] = l.valor;
  }
  if (Object.keys(erros).length) throw new AntropometriaError(erros);

  let densidade: number | null = null;
  let percGordura: number | null = null;
  let versaoFormulas = 1;
  let calculouComVersao: number | null = null;
  let aviso: string | null = null;
  const avisos = [...v.avisos];
  const imc = v.peso / (v.altura / 100) ** 2;
  if (v.metodo === 'dobras' && v.protocolo) {
    if (!p.dataNascimento || !sexo) aviso = MSG_CADASTRO_INCOMPLETO;
    else {
      const idade = idadeEm(p.dataNascimento, v.data);
      avisos.push(...avisosDePopulacao(v.protocolo.populacao[sexo], { idade, imc }));
      const r = calcularComposicao({ metodo: 'dobras', protocolo: v.protocolo.id, sexo, idade, pesoKg: v.peso, alturaCm: v.altura, dobras: v.dobras });
      if (r.ok) {
        ({ densidade, percGordura, versao: versaoFormulas } = r);
        calculouComVersao = r.versao;
      } else if (r.motivo === 'faltando') aviso = MSG_ANTROPO.dobrasFaltando(dobrasDoProtocolo(v.protocolo.id, sexo).length);
      else throw new AntropometriaError({ protocolo: MSG_ANTROPO.protocoloIndisponivel });
    }
  } else if (v.metodo === 'weltman' && v.weltman) {
    if (!sexo) aviso = MSG_CADASTRO_INCOMPLETO;
    else {
      const idade = p.dataNascimento ? idadeEm(p.dataNascimento, v.data) : Number.NaN;
      avisos.push(...avisosDePopulacao(WELTMAN.populacao, { idade, imc }));
      const r = calcularComposicao({ metodo: 'weltman', sexo, pesoKg: v.peso, alturaCm: v.altura, abdome1Cm: v.weltman.abdome_1, abdome2Cm: v.weltman.abdome_2 });
      if (!r.ok) throw new AntropometriaError({ metodo: MSG_ANTROPO.protocoloIndisponivel });
      ({ densidade, percGordura, versao: versaoFormulas } = r);
      calculouComVersao = r.versao;
    }
  } else if (v.metodo === 'bioimpedancia') percGordura = v.percGorduraBia;

  return {
    valores: {
      data: v.data,
      pesoKg: v.peso,
      alturaCm: v.altura,
      circunferencias,
      // RN-333: só os dados do método escolhido; os outros vazios
      dobrasMm: v.metodo === 'dobras' ? v.dobras : {},
      protocolo: v.metodo === 'dobras' && v.protocolo ? v.protocolo.id : 'nenhum',
      densidade,
      percGordura,
      metodoComposicao: v.metodo,
      fase,
      idadeGestacionalDias: fase === 'gestante' ? v.idadeGestacionalDias : null,
      pesoPreGestacionalKg: fase === 'gestante' ? v.pesoPreGestacionalKg : null,
      diametrosCm: v.diametros,
      bioimpedancia: v.metodo === 'bioimpedancia' ? v.bioimpedancia : {},
      weltmanCm: v.metodo === 'weltman' && v.weltman ? v.weltman : {},
      alturaJoelhoCm: v.alturaJoelhoCm,
      alturaEstimada: v.alturaEstimada,
      pesoEstimado: v.pesoEstimado,
      observacao: v.observacao,
      versaoFormulas,
    },
    aviso,
    avisos,
    calculouComVersao,
  };
}

async function conferirAtendimento(tx: Tx, patientId: string, consultationId: string | null): Promise<void> {
  if (!consultationId) return;
  const [c] = idValido(consultationId)
    ? await tx.select({ id: consultations.id }).from(consultations).where(and(eq(consultations.id, consultationId), eq(consultations.patientId, patientId)))
    : [];
  if (!c) throw new AntropometriaError({ geral: MSG_ATENDIMENTO.naoEncontrado });
}

/**
 * Plano 21B (T7, RN-650): a importação do relatório da balança que o "Salvar" carrega — o id da tarefa, os ids dos campos que
 * ainda têm o valor posto por "Preencher" (`ia_campos`, RN-649) e a caixa "Anexar este arquivo" (só lida nos motivos da
 * RN-668). Só vale com o método `bioimpedancia`.
 */
export type Importacao = { tarefaId: string; iaCampos: string[]; anexarRelatorio: boolean };
/** O que aconteceu com o relatório (a action escolhe a mensagem por ele, LB-D41). */
export type DesfechoDaImportacao = 'anexado' | 'anexado_sem_origem' | 'cancelada_ao_salvar' | 'indisponivel' | 'removido' | 'remocao_pendente';
/** RN-670: com `ia_campos` não vazio, a sugestão ou a autorização não valem mais — NADA é gravado. */
export class ImportacaoRecusada extends Error {
  override name = 'ImportacaoRecusada';
  constructor(readonly motivo: 'autorizacao' | 'sugestao') {
    super(motivo);
  }
}

type ValoresGravados = Pick<ValoresClinicos, 'pesoKg' | 'percGordura' | 'bioimpedancia'>;
const iguais = (a: number, b: number) => Math.abs(a - b) < 1e-9;
/** O valor gravado de um id da IA (`peso_kg` e `perc_gordura` são colunas; o resto, chaves de `bioimpedancia`). */
function valorGravado(g: ValoresGravados, id: CampoLidoPelaIa): number | string | boolean | null {
  if (id === 'peso_kg') return g.pesoKg;
  if (id === 'perc_gordura') return g.percGordura;
  return g.bioimpedancia[id] ?? null;
}

/**
 * RN-650/RN-651 (pura): a origem por valor, calculada SÓ no servidor — um id de `ia_campos` entra só se o valor gravado é
 * IGUAL ao da sugestão (o número que saiu de `lerValorLaudo`; o equipamento igual depois de `limpar`). Id fora de
 * `CAMPOS_LIDOS_PELA_IA`, repetido ou sem linha `ok` na sugestão → ignorado.
 */
export function origemCalculada(sugestao: ResultadoBioimpedancia, gravado: ValoresGravados, iaCampos: string[]): CampoLidoPelaIa[] {
  const ids = [...new Set(iaCampos)].filter((c): c is CampoLidoPelaIa => (CAMPOS_LIDOS_PELA_IA as readonly string[]).includes(c));
  return ids.filter((id) => {
    const g = valorGravado(gravado, id);
    if (id === 'equipamento') return typeof g === 'string' && sugestao.equipamento !== null && limpar(g) === sugestao.equipamento;
    const linha = sugestao.linhas.find((l) => l.id === id);
    return linha?.situacao === 'ok' && typeof g === 'number' && iguais(linha.valor, g);
  });
}

type PlanoDaImportacao = {
  tarefa: IaTarefaRow;
  campos: CampoLidoPelaIa[];
  /** encerra a tarefa (`encerrarImportacao`) e anexa o relatório, nesta ordem, depois do INSERT da avaliação */
  passar: boolean;
  desfecho: DesfechoDaImportacao;
  /** RN-668: depois do commit, o serviço chama a remoção */
  removerDepois: boolean;
};

/**
 * Dentro da transação, com o paciente travado: trava o tenant e a tarefa (RN-664) e decide o que a importação faz. Tarefa de
 * outro paciente ou de outro tipo, ou inexistente → `null` (ignorada: sem origem, o relatório continua). RN-670: com
 * `ia_campos` não vazio, autorização vigente PARA A TAREFA (`autorizacaoDaTarefa`, D14: vale a de quando foi pedida, não a
 * situação de hoje) e tarefa `pronta` e não vencida; senão `ImportacaoRecusada`, antes de qualquer escrita.
 */
async function planejarImportacao(tx: Tx, ctx: TenantContext, p: PatientRow, valores: ValoresGravados, imp: Importacao, now: Date, destino: DestinoIA | null): Promise<PlanoDaImportacao | null> {
  if (!idValido(imp.tarefaId)) return null;
  const t = await travarTarefaBia(tx, { tenantId: ctx.tenantId, patientId: p.id, tarefaId: imp.tarefaId });
  if (!t) return null;
  const pedidos = [...new Set(imp.iaCampos)].filter((c) => (CAMPOS_LIDOS_PELA_IA as readonly string[]).includes(c));
  const r = t.resultado;
  const sugestao = t.status === 'pronta' && r && 'tipo' in r && r.tipo === 'bioimpedancia' ? r : null;
  if (pedidos.length) {
    if (!vigentePara(await autorizacaoDaTarefa(tx, { patientId: p.id, criadoEm: t.criadoEm }, destino), 'leitura_bioimpedancia')) throw new ImportacaoRecusada('autorizacao');
    if (!sugestao || !t.laudoPath || !t.expiraEm || t.expiraEm <= now) throw new ImportacaoRecusada('sugestao');
  }
  if (!t.laudoPath) return { tarefa: t, campos: [], passar: false, desfecho: 'indisponivel', removerDepois: false };
  // RN-668: arquivo que não é relatório não vira laudo sozinho — nem a tarefa é tocada (o encerramento anularia o ponteiro e deixaria o arquivo sem dono)
  if (t.status === 'falhou' && (t.erro === 'documento_nao_reconhecido' || t.erro === 'arquivo_invalido') && !imp.anexarRelatorio) {
    return { tarefa: t, campos: [], passar: false, desfecho: 'removido', removerDepois: true };
  }
  const campos = sugestao && pedidos.length ? origemCalculada(sugestao, valores, pedidos) : [];
  const emAndamento = t.status === 'na_fila' || t.status === 'processando';
  return { tarefa: t, campos, passar: true, desfecho: emAndamento ? 'cancelada_ao_salvar' : campos.length ? 'anexado' : 'anexado_sem_origem', removerDepois: false };
}

/**
 * US-013, US-330 a US-336. Todos os campos são validados antes de gravar (nenhum erro = nada salvo). Grava só os dados do
 * método escolhido (RN-333). `aviso`: cadastro incompleto ou dobras faltando (o %G não é calculado, as medidas são salvas);
 * `avisos`: população da fórmula (RN-356) e soma das massas (RN-335), que não bloqueiam.
 *
 * Plano 21B (T7, RN-650, RN-664): com `deps.importacao` (e o método `bioimpedancia`), na MESMA transação e na ordem das travas
 * paciente → tenant → tarefa: a recusa da RN-670 (antes de qualquer escrita) → INSERT de `anthropometry` (com a origem, se
 * houver; o gatilho ainda vê a tarefa `pronta`) → `encerrarImportacao` → INSERT do laudo (o MESMO arquivo). Sem `importacao`,
 * é o de hoje. A remoção da RN-668 roda depois do commit (LB-D41). Sessão de paciente com importação → erro, nunca vazio.
 */
export async function registrarAntropometria(
  ctx: TenantContext,
  tenant: { fuso: string },
  patientId: string,
  input: EntradaAntropometria,
  deps: { db?: Db; now?: Date; dataDir?: string; importacao?: Importacao; destino?: DestinoIA | null } = {},
): Promise<{ id: string; aviso: string | null; avisos: string[]; importacao?: { desfecho: DesfechoDaImportacao } }> {
  if (deps.importacao) assertNutri(ctx, 'a gravação com a importação do relatório');
  const db = deps.db ?? getDb();
  const now = deps.now ?? new Date();
  const erros: Record<string, string> = {};
  const v = validarCampos(input, tenant, now, true, erros);
  if (!v) throw new AntropometriaError(erros);
  // com outro método, o formulário não manda os campos ocultos e o servidor ignora a importação (o relatório continua pendente)
  const imp = deps.importacao && v.metodo === 'bioimpedancia' ? deps.importacao : null;

  const r = await withTenant(
    ctx,
    async (tx) => {
      const p = await carregarPacienteParaEscrita(tx, patientId);
      const consultationId = input.consultationId || null;
      await conferirAtendimento(tx, p.id, consultationId);
      const { valores, aviso, avisos } = montarValores(v, p, null);
      const plano = imp ? await planejarImportacao(tx, ctx, p, valores, imp, now, deps.destino ?? null) : null;
      const origem = plano && plano.passar && plano.campos.length ? { biaIaTarefaId: plano.tarefa.id, biaIaCampos: plano.campos, biaIaConferidoPor: ctx.actorUserId ?? null, biaIaConferidoEm: now } : {};
      // updated_at: o default do banco (now(), com microssegundos), como no UPDATE pelo gatilho (RN-342)
      const [row] = await tx
        .insert(anthropometry)
        .values({ tenantId: ctx.tenantId, patientId: p.id, consultationId, ...valores, ...origem, createdAt: now })
        .returning({ id: anthropometry.id });
      if (plano?.passar) {
        const t = plano.tarefa as TarefaBia;
        await encerrarImportacao(tx, t, { agora: now, por: ctx.actorUserId ?? null, aplicadas: plano.campos.length });
        await anexarRelatorioImportado(tx, { tenantId: ctx.tenantId, patientId: p.id, avaliacaoId: row.id, caminho: t.laudoPath, autoraId: ctx.actorUserId! });
      }
      return { id: row.id, aviso, avisos, plano };
    },
    db,
  );
  if (!r.plano) return { id: r.id, aviso: r.aviso, avisos: r.avisos };
  let desfecho = r.plano.desfecho;
  if (r.plano.removerDepois) {
    // LB-D41: melhor esforço, fora da transação do "Salvar"; falhou → a tarefa continua `falhou` com o ponteiro e o painel mostra "Remover o relatório"
    desfecho = await removerRelatorio(ctx, patientId, r.plano.tarefa.id, { db, dataDir: deps.dataDir }).then(
      (ok): DesfechoDaImportacao => (ok ? 'removido' : 'remocao_pendente'),
      (): DesfechoDaImportacao => 'remocao_pendente',
    );
  }
  return { id: r.id, aviso: r.aviso, avisos: r.avisos, importacao: { desfecho } };
}

/** As colunas clínicas de uma linha no formato de `anthropometry_versoes.dados` (nome da coluna → valor), por `COLUNAS_DA_VERSAO`. */
function dadosDaLinha(l: ValoresClinicos): Record<string, unknown> {
  const linha = l as unknown as Record<string, unknown>;
  return Object.fromEntries(COLUNAS_DA_VERSAO.map((c) => [c.coluna, linha[c.campo] ?? null]));
}

/** JSON com as chaves em ordem (o jsonb do banco não guarda a ordem). */
function canonico(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x,
  );
}

/**
 * RN-652 (pura): a origem de IA depois da edição — a lista só ENCOLHE: sai o id cujo valor mudou (e tudo, se o método deixou
 * de ser `bioimpedancia` ou a lista esvaziou); nunca acrescenta. O gatilho `anthropometry_origem_ia` faz o mesmo como rede.
 * Sem origem ou sem mudança → `{}` (nada a gravar).
 */
export function origemAposEdicao(antes: Pick<AnthropometryRow, 'biaIaTarefaId' | 'biaIaCampos' | 'pesoKg' | 'percGordura' | 'bioimpedancia'>, depois: ValoresGravados & { metodoComposicao: string | null }): Partial<Pick<AnthropometryRow, 'biaIaTarefaId' | 'biaIaCampos' | 'biaIaConferidoPor' | 'biaIaConferidoEm'>> {
  if (!antes.biaIaTarefaId || !antes.biaIaCampos) return {};
  const restam = depois.metodoComposicao === 'bioimpedancia' ? antes.biaIaCampos.filter((id) => valorGravado(antes, id as CampoLidoPelaIa) === valorGravado(depois, id as CampoLidoPelaIa)) : [];
  if (restam.length === antes.biaIaCampos.length) return {};
  if (!restam.length) return { biaIaTarefaId: null, biaIaCampos: null, biaIaConferidoPor: null, biaIaConferidoEm: null };
  return { biaIaCampos: restam };
}

function assertNutri(ctx: TenantContext, oQue: string): void {
  // RN-330: numa sessão de paciente, o staff_only das versões devolveria vazio em silêncio
  if (ctx.role !== 'nutri') throw new TenantContextError(`${oQue} é só da sessão da nutricionista`);
}

/**
 * US-337, RN-342 (AF-D31, AF-D57). Travas na ordem da RN-368: paciente (`carregarPacienteParaEscrita`, que recusa bloqueado
 * e anonimizado) → avaliação (`FOR UPDATE`, filtrada pelo paciente) → versão. O `updatedAt` do formulário é conferido em TS
 * contra a linha travada (o banco grava µs e o Drizzle devolve `Date` em ms: um `where updated_at = $1` nunca casaria). Na
 * mesma transação: a versão `max + 1` com o OLD das colunas de `COLUNAS_DA_VERSAO` e a justificativa, e o UPDATE (o gatilho
 * `anthropometry_colunas_fixas` exige a versão e grava `updated_at`). `consultation_id` e `created_at` não mudam.
 * `recalculadoComVersao`: a versão das fórmulas do %G recalculado, quando é outra que a gravada.
 */
export async function editarAntropometria(
  ctx: TenantContext,
  tenant: { fuso: string },
  patientId: string,
  id: string,
  input: EntradaAntropometria & { justificativa: unknown; updatedAt: unknown },
  deps: { db?: Db; now?: Date } = {},
): Promise<{ recalculadoComVersao: number | null; avisos: string[] }> {
  assertNutri(ctx, 'a edição da avaliação');
  const autora = ctx.actorUserId;
  if (!autora) throw new TenantContextError('a edição da avaliação exige a usuária da sessão');
  const db = deps.db ?? getDb();
  const now = deps.now ?? new Date();
  const erros: Record<string, string> = {};
  const v = validarCampos(input, tenant, now, false, erros);
  const justificativa = validarJustificativa(input.justificativa, erros);
  if (!v || justificativa === null) throw new AntropometriaError(erros);
  const enviado = typeof input.updatedAt === 'string' && input.updatedAt !== '' ? new Date(input.updatedAt) : null;

  return withTenant(
    ctx,
    async (tx) => {
      const p = await carregarPacienteParaEscrita(tx, patientId);
      const [linha] = idValido(id)
        ? await tx
            .select()
            .from(anthropometry)
            .where(and(eq(anthropometry.id, id), eq(anthropometry.patientId, p.id)))
            .for('update')
        : [];
      if (!linha) throw new AvaliacaoNaoEncontradaError();
      if (!enviado || Number.isNaN(enviado.getTime()) || enviado.getTime() !== linha.updatedAt.getTime()) {
        throw new AntropometriaError({ geral: MSG_ANTROPO.alteradaPorOutro });
      }
      const { valores, aviso, avisos, calculouComVersao } = montarValores(v, p, linha);
      const dados = dadosDaLinha(linha);
      // "Nada foi alterado": a linha legada (método e fase nulos) compara pelos helpers (RN-338)
      const comoGravada = { ...dados, metodo_composicao: metodoDaAvaliacao(linha), fase: faseDaAvaliacao(linha, p.dataNascimento) };
      // Plano 21B: a origem da IA (`bia_ia_*`) não vem do formulário: fora da comparação (o PR 2 a encolhe quando o valor muda)
      const semOrigem = (d: Record<string, unknown>) => Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith('bia_ia_')));
      if (canonico(semOrigem(comoGravada)) === canonico(semOrigem(dadosDaLinha(valores)))) throw new AntropometriaError({ geral: MSG_ANTROPO.nadaAlterado });

      const [{ ultima }] = await tx
        .select({ ultima: max(anthropometryVersoes.versao) })
        .from(anthropometryVersoes)
        .where(and(eq(anthropometryVersoes.anthropometryId, linha.id), eq(anthropometryVersoes.patientId, p.id)));
      // alterado_por e alterado_em: o gatilho anthropometry_versoes_regras troca pelos da sessão e pelo relógio do banco
      await tx.insert(anthropometryVersoes).values({
        tenantId: ctx.tenantId,
        patientId: p.id,
        anthropometryId: linha.id,
        versao: (ultima ?? 0) + 1,
        dados,
        justificativa,
        alteradoPor: autora,
      });
      await tx
        .update(anthropometry)
        .set({ ...valores, ...origemAposEdicao(linha, valores) })
        .where(and(eq(anthropometry.id, linha.id), eq(anthropometry.patientId, p.id)));
      return {
        recalculadoComVersao: calculouComVersao !== null && calculouComVersao !== linha.versaoFormulas ? calculouComVersao : null,
        avisos: aviso ? [aviso, ...avisos] : avisos,
      };
    },
    db,
  );
}

/** As avaliações do paciente (mais recente primeiro), com o `auditRead` de hoje — na transação de quem chama. */
/**
 * Avaliações do paciente, da mais recente para a mais antiga, na transação de quem chama (a Evolução do painel lê tudo numa
 * transação, RNF-331). Leitura de dado de saúde: auditada.
 */
export async function lerAvaliacoes(tx: Tx, patientId: string): Promise<AnthropometryRow[]> {
  const r = await tx
    .select()
    .from(anthropometry)
    .where(eq(anthropometry.patientId, patientId))
    .orderBy(desc(anthropometry.data), desc(anthropometry.createdAt));
  if (r.length) await auditRead(tx, { entidade: 'antropometria', entidadeId: null, patientId });
  return r;
}

/** Avaliações do paciente, da mais recente para a mais antiga. Leitura de dado de saúde: auditada. */
export async function listarAntropometrias(ctx: TenantContext, patientId: string, db: Db = getDb()): Promise<AnthropometryRow[]> {
  if (!idValido(patientId)) return [];
  return withTenant(ctx, (tx) => lerAvaliacoes(tx, patientId), db);
}

/**
 * A lista da tela de Antropometria (RNF-331): as avaliações (auditadas como em `listarAntropometrias`) e as contagens de fotos
 * e anexos de todas elas (`arquivosPorAvaliacao`, uma consulta só), numa transação.
 */
export async function avaliacoesComArquivos(
  ctx: TenantContext,
  patientId: string,
  db: Db = getDb(),
): Promise<{ avaliacoes: AnthropometryRow[]; arquivos: Map<string, { fotos: number; anexos: number }> }> {
  assertNutri(ctx, 'a lista de avaliações');
  if (!idValido(patientId)) return { avaliacoes: [], arquivos: new Map() };
  return withTenant(ctx, async (tx) => ({ avaliacoes: await lerAvaliacoes(tx, patientId), arquivos: await arquivosPorAvaliacao(tx, patientId) }), db);
}

/**
 * Excluir a avaliação (RN-350): trava paciente (`carregarPacienteParaEscrita`; o bloqueio sobe como
 * `PacienteBloqueadoError`) → avaliação (`FOR UPDATE`). Sem arquivo, o DELETE é direto (as versões saem pela cascata). Com
 * arquivos, cada um sai no seu `apagarArquivo` (FK `NO ACTION`), com a linha no `naMesmaTransacao` depois de retravar paciente
 * e avaliação (`travarParaExcluir`); a avaliação sai no `naMesmaTransacao` do último, depois de conferir que não sobrou
 * ponteiro — como no `excluirConteudo`. Um arquivo incluído no meio da exclusão faz mais uma volta. `false` quando a avaliação
 * não é do paciente da URL (ou já saiu).
 */
export async function excluirAntropometria(ctx: TenantContext, patientId: string, id: string, deps: { db?: Db; dataDir?: string } = {}): Promise<boolean> {
  assertNutri(ctx, 'a exclusão da avaliação');
  if (!idValido(id)) return false;
  const db = deps.db ?? getDb();
  const daAvaliacao = and(eq(anthropometry.id, id), eq(anthropometry.patientId, patientId));
  for (let volta = 0; volta < 3; volta++) {
    const r = await withTenant(
      ctx,
      async (tx) => {
        await carregarPacienteParaEscrita(tx, patientId);
        const [a] = await tx.select({ id: anthropometry.id }).from(anthropometry).where(daAvaliacao).for('update');
        if (!a) return { excluida: false };
        const arquivos = await arquivosParaExcluir(tx, patientId, id);
        if (arquivos.length) return { arquivos };
        await tx.delete(anthropometry).where(daAvaliacao);
        return { excluida: true };
      },
      db,
    );
    const arquivos = r.arquivos;
    if (!arquivos) return r.excluida === true;
    let excluida = false;
    for (const [i, f] of arquivos.entries()) {
      const ultimo = i === arquivos.length - 1;
      await apagarArquivo(ctx, { caminho: f.caminho }, {
        db,
        dataDir: deps.dataDir,
        naMesmaTransacao: async (tx) => {
          if (!(await travarParaExcluir(tx, patientId, id))) return false;
          if (!(await apagarLinhaDoArquivo(tx, patientId, id, f))) return false;
          if (ultimo) {
            const [sobrou] = await tx.select({ id: anthropometryFiles.id }).from(anthropometryFiles).where(eq(anthropometryFiles.anthropometryId, id)).limit(1);
            if (!sobrou) {
              await tx.delete(anthropometry).where(daAvaliacao);
              excluida = true;
            }
          }
          return true;
        },
      });
    }
    if (excluida) return true;
  }
  throw new Error('excluirAntropometria: a avaliação continuou recebendo arquivos durante a exclusão');
}

export type AvaliacaoDetalhada = {
  avaliacao: AnthropometryRow;
  metodo: MetodoComposicao;
  fase: Fase;
  sexo: Sexo | null;
  idade: number | null;
  versoes: number;
  /** "Fotos e anexos" (RN-349): sem URL nem caminho, dentro desta leitura auditada. */
  arquivos: ArquivoDaAvaliacao[];
  /** Plano 21B (RN-651, US-644): quais valores foram lidos com IA e conferidos, e quando — sem o id da tarefa nem quem conferiu (LB-D10). */
  origem: { campos: CampoLidoPelaIa[]; conferidoEm: Date } | null;
};

/**
 * O detalhe (e a edição) de uma avaliação, só do paciente da URL: outro paciente ou id inexistente → `null`, sem `auditRead`
 * (a RLS não separa pacientes dentro do consultório). Método e fase pelos helpers (RN-338); sexo do cadastro (C-331); idade
 * na data da avaliação. Leitura auditada (`antropometria`, com o id da avaliação, RN-367).
 */
export async function avaliacaoDetalhada(ctx: TenantContext, patientId: string, id: string, db: Db = getDb()): Promise<AvaliacaoDetalhada | null> {
  assertNutri(ctx, 'o detalhe da avaliação');
  if (!idValido(patientId) || !idValido(id)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [avaliacao] = await tx
        .select()
        .from(anthropometry)
        .where(and(eq(anthropometry.id, id), eq(anthropometry.patientId, patientId)));
      if (!avaliacao) return null;
      const [p] = await tx.select({ sexo: patients.sexo, dataNascimento: patients.dataNascimento }).from(patients).where(eq(patients.id, patientId));
      const [{ n }] = await tx
        .select({ n: count() })
        .from(anthropometryVersoes)
        .where(and(eq(anthropometryVersoes.anthropometryId, id), eq(anthropometryVersoes.patientId, patientId)));
      const arquivos = await arquivosDaAvaliacao(tx, patientId, id);
      await auditRead(tx, { entidade: 'antropometria', entidadeId: id, patientId });
      const nascimento = p?.dataNascimento ?? null;
      return {
        avaliacao,
        metodo: metodoDaAvaliacao(avaliacao),
        fase: faseDaAvaliacao(avaliacao, nascimento),
        sexo: p ? sexoDo(p) : null,
        idade: nascimento ? idadeEm(nascimento, avaliacao.data) : null,
        versoes: n,
        arquivos,
        origem: avaliacao.biaIaTarefaId && avaliacao.biaIaCampos && avaliacao.biaIaConferidoEm ? { campos: avaliacao.biaIaCampos as CampoLidoPelaIa[], conferidoEm: avaliacao.biaIaConferidoEm } : null,
      };
    },
    db,
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Versões anteriores (RN-343)

export type VersaoNaTela = { versao: number; alteradoEm: Date; quem: string; justificativa: string; mudancas: { campo: string; antes: string; depois: string }[] };

const SEM_VALOR = '—';
const num = (v: unknown, casas: number): string | null => (typeof v === 'number' && Number.isFinite(v) ? formatarDecimal(v, casas) : null);
const simNao = (v: unknown): string | null => (v === true ? MSG_ANTROPO.jejum.sim : v === false ? MSG_ANTROPO.jejum.nao : null);
const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** O rótulo de um id da IA (`peso_kg` é "Peso"; o resto, o de `CAMPOS_BIA`); id desconhecido não aparece. */
export function rotuloDoCampoLido(id: string): string {
  return id === 'peso_kg' ? MSG_ANTROPO.colunas.peso : (CAMPOS_BIA.find((c) => c.id === id)?.rotulo ?? '');
}

/**
 * Os campos de um `dados` (ou da linha atual, no mesmo formato), na ordem da tela, com o rótulo e o texto: a mesma lista
 * para os dois lados da comparação (`texto` nulo = sem valor). Os jsonb se abrem por chave conhecida (ids de
 * circunferência, dobras, diâmetros, bioimpedância, Weltman); uma chave fora das listas não aparece.
 */
function camposDaVersao(d: Record<string, unknown>, sexo: Sexo | null): { campo: string; texto: string | null }[] {
  const c = MSG_ANTROPO.camposDaVersao;
  const out: { campo: string; texto: string | null }[] = [];
  const add = (campo: string, texto: string | null) => out.push({ campo, texto });
  add(MSG_ANTROPO.colunas.data, typeof d.data === 'string' ? formatarData(d.data) : null);
  add(MSG_ANTROPO.colunas.peso, num(d.peso_kg, 2));
  add(c.pesoEstimado, simNao(d.peso_estimado));
  add(MSG_ANTROPO.colunas.altura, num(d.altura_cm, 1));
  add(c.alturaEstimada, simNao(d.altura_estimada));
  add(MSG_ANTROPO.colunas.fase, typeof d.fase === 'string' && (FASES as readonly string[]).includes(d.fase) ? MSG_ANTROPO.fases[d.fase as Fase] : null);
  const ig = d.idade_gestacional_dias;
  add(MSG_ANTROPO.idadeGestacional, typeof ig === 'number' ? MSG_ANTROPO.tela.idadeGestacionalValor(Math.floor(ig / 7), ig % 7) : null);
  add(MSG_ANTROPO.pesoPreGestacional, num(d.peso_pre_gestacional_kg, 2));
  const circ = objeto(d.circunferencias);
  for (const id of [...IDS_DE_CIRCUNFERENCIA, ...LEGADAS]) add(rotuloDaCircunferencia(id), num(circ[id], 1));
  const diam = objeto(d.diametros_cm);
  add(MSG_ANTROPO.diametroPunho, num(diam.punho, 1));
  add(MSG_ANTROPO.diametroFemur, num(diam.femur, 1));
  add(MSG_ANTROPO.alturaJoelho, num(d.altura_joelho_cm, 1));
  const metodo = d.metodo_composicao;
  add(MSG_ANTROPO.colunas.metodo, typeof metodo === 'string' && (METODOS as readonly string[]).includes(metodo) ? MSG_ANTROPO.metodos[metodo as MetodoComposicao] : null);
  const protocolo = d.protocolo;
  add(c.protocolo, typeof protocolo === 'string' && PROTOCOLOS.some((p) => p.id === protocolo) ? rotuloDoProtocolo(protocolo, sexo) : null);
  const dobras = objeto(d.dobras_mm);
  for (const x of DOBRAS) add(x.rotulo, num(dobras[x.id], 1));
  add(c.densidade, num(d.densidade, 5));
  const welt = objeto(d.weltman_cm);
  add(MSG_ANTROPO.weltmanAbdome1, num(welt.abdome_1, 1));
  add(MSG_ANTROPO.weltmanAbdome2, num(welt.abdome_2, 1));
  const bia = objeto(d.bioimpedancia);
  for (const x of CAMPOS_BIA) {
    const valor = bia[x.id];
    let texto: string | null;
    if (x.id === 'equipamento') texto = typeof valor === 'string' ? valor : null;
    else if (x.id === 'jejum') texto = simNao(valor);
    else texto = typeof valor === 'number' ? num(valor, x.unidade === 'nivel' ? 0 : x.unidade === 'anos' ? casasDecimais(valor) : 2) : null;
    add(x.rotulo, texto);
  }
  add(MSG_ANTROPO.colunas.percGordura, num(d.perc_gordura, 2));
  // Plano 21B (US-644): a origem dos valores pelos RÓTULOS (nunca os ids); mudar um valor lido com IA tira o id e aparece como mudança
  const origem = Array.isArray(d.bia_ia_campos) ? d.bia_ia_campos.filter((x): x is string => typeof x === 'string') : [];
  add(MSG_LEITURA_BIA.origemNaVersao, origem.length ? origem.map((id) => rotuloDoCampoLido(id)).join(', ') : null);
  add(MSG_ANTROPO.tituloObservacao, typeof d.observacao === 'string' ? d.observacao : null);
  add(c.versaoFormulas, typeof d.versao_formulas === 'number' ? String(d.versao_formulas) : null);
  return out;
}

/**
 * Método e fase pelos helpers (RN-338), como no "Nada foi alterado" da edição: numa linha legada (os dois nulos), a primeira
 * edição grava os dois, e a comparação crua mostraria "Método: — → Nenhum" e "Fase: — → Adulto" sem mudança de verdade.
 */
function comMetodoEFase(d: Record<string, unknown>, nascimento: string | null): Record<string, unknown> {
  const texto = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  const percGordura = typeof d.perc_gordura === 'number' ? d.perc_gordura : null;
  return {
    ...d,
    metodo_composicao: metodoDaAvaliacao({ metodoComposicao: texto(d.metodo_composicao), protocolo: texto(d.protocolo) ?? 'nenhum', percGordura }),
    fase: typeof d.data === 'string' ? faseDaAvaliacao({ fase: texto(d.fase), data: d.data }, nascimento) : texto(d.fase),
  };
}

function mudancasEntre(antes: Record<string, unknown>, depois: Record<string, unknown>, sexo: Sexo | null, nascimento: string | null): VersaoNaTela['mudancas'] {
  const a = camposDaVersao(comMetodoEFase(antes, nascimento), sexo);
  const b = camposDaVersao(comMetodoEFase(depois, nascimento), sexo);
  return a.flatMap((x, i) => {
    const de = x.texto ?? SEM_VALOR;
    const para = b[i].texto ?? SEM_VALOR;
    return de === para ? [] : [{ campo: x.campo, antes: de, depois: para }];
  });
}

export type VersoesDaAvaliacao = { data: string; versoes: VersaoNaTela[] };

/**
 * "Versões anteriores" (US-337, RN-343): a data da avaliação (o título da tela, sem uma segunda leitura auditada) e as
 * versões, da mais recente para a mais antiga, com quem alterou (`nomesDosAtores`, fora da
 * transação, como o Histórico de acessos; "Usuário removido" quando a conta não existe mais), a justificativa e os campos
 * que mudaram — da versão N (o antes da edição N) para a N+1 (ou a linha atual). Só a avaliação do paciente da URL: outro
 * paciente → `null`, sem `auditRead`. Com a avaliação, um `ler` de `antropometria_versoes` (RN-367), mesmo sem versões.
 */
export async function versoesDaAvaliacao(ctx: TenantContext, patientId: string, id: string, db: Db = getDb()): Promise<VersoesDaAvaliacao | null> {
  assertNutri(ctx, 'as versões da avaliação');
  if (!idValido(patientId) || !idValido(id)) return null;
  const r = await withTenant(
    ctx,
    async (tx) => {
      const [avaliacao] = await tx
        .select()
        .from(anthropometry)
        .where(and(eq(anthropometry.id, id), eq(anthropometry.patientId, patientId)));
      if (!avaliacao) return null;
      const [p] = await tx.select({ sexo: patients.sexo, dataNascimento: patients.dataNascimento }).from(patients).where(eq(patients.id, patientId));
      const versoes = await tx
        .select()
        .from(anthropometryVersoes)
        .where(and(eq(anthropometryVersoes.anthropometryId, id), eq(anthropometryVersoes.patientId, patientId)))
        .orderBy(desc(anthropometryVersoes.versao));
      await auditRead(tx, { entidade: 'antropometria_versoes', entidadeId: id, patientId });
      return { avaliacao, sexo: p ? sexoDo(p) : null, nascimento: p?.dataNascimento ?? null, versoes };
    },
    db,
  );
  if (!r) return null;
  const nomes = await nomesDosAtores(db, r.versoes.map((v) => v.alteradoPor));
  // versões em ordem decrescente: o "depois" da versão i é o `dados` da seguinte (i − 1) ou, na mais recente, a linha atual
  return {
    data: r.avaliacao.data,
    versoes: r.versoes.map((v, i) => ({
      versao: v.versao,
      alteradoEm: v.alteradoEm,
      quem: nomes.get(v.alteradoPor)?.nome ?? 'Usuário removido',
      justificativa: v.justificativa,
      mudancas: mudancasEntre(v.dados, i === 0 ? dadosDaLinha(r.avaliacao) : r.versoes[i - 1].dados, r.sexo, r.nascimento),
    })),
  };
}
