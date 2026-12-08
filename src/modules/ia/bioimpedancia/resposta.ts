import { z } from 'zod';
import { CAMPOS_BIA, CAMPOS_LIDOS_PELA_IA } from '@/modules/pacientes/antropometria-constantes';
import { dataValida, somarAnos } from '@/modules/pacientes/datas';
import { limpar } from '../resposta-leitura';
import type { CampoLidoNumerico, LinhaBia, ResultadoBioimpedancia } from '../tipos';
import { lerValorLaudo } from '../valor-laudo';

/**
 * Plano 21B (RN-646, RN-648, T4): o JSON Schema fechado, o Zod `.strict()` e o validador da leitura do relatório da balança.
 * Puro (sem banco nem rede). O número NUNCA vem do modelo: sai de `lerValorLaudo(valor_texto)`; unidade diferente do campo
 * bloqueia a linha, sem conversão.
 */
export const CAMPOS_NUMERICOS_BIA: readonly CampoLidoNumerico[] = CAMPOS_LIDOS_PELA_IA.filter((c): c is CampoLidoNumerico => c !== 'equipamento');

const textoOuNulo = { anyOf: [{ type: 'string' }, { type: 'null' }] };
/** Sem dado de paciente (o provedor guarda o schema compilado por até 24 h); os limites ficam no Zod (a API não aceita maxLength). */
export const SCHEMA_BIA = {
  type: 'object',
  additionalProperties: false,
  required: ['documento_reconhecido', 'data_medicao', 'equipamento', 'valores'],
  properties: {
    documento_reconhecido: { type: 'boolean' },
    data_medicao: textoOuNulo,
    equipamento: textoOuNulo,
    valores: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'valor_texto', 'unidade', 'pagina'],
        properties: { id: { type: 'string', enum: [...CAMPOS_NUMERICOS_BIA] }, valor_texto: { type: 'string' }, unidade: textoOuNulo, pagina: { type: 'integer' } },
      },
    },
  },
} as const satisfies Record<string, unknown>;

// Teto do campo BRUTO (4× o limite do texto limpo, como a leitura de exame): acima dele a resposta inteira é inválida
const itemSchema = z.object({ id: z.enum(CAMPOS_NUMERICOS_BIA as [CampoLidoNumerico, ...CampoLidoNumerico[]]), valor_texto: z.string().max(160), unidade: z.string().max(80).nullable(), pagina: z.number().int() }).strict();
const respostaSchema = z
  .object({ documento_reconhecido: z.boolean(), data_medicao: z.string().max(40).nullable(), equipamento: z.string().max(240).nullable(), valores: z.array(itemSchema).max(CAMPOS_NUMERICOS_BIA.length) })
  .strict();

const LIMITE_VALOR = 40;
const LIMITE_UNIDADE = 20;

type Faixa = { min: number; max: number; inteiro?: boolean };
type Regra = { unidade: 'percentual' | 'kg' | 'nivel' | 'anos'; faixa: Faixa; texto: string };
/** Faixa do campo e unidade esperada (RN-335 e o peso da avaliação: 1 a 400 kg). */
function regraDe(id: CampoLidoNumerico): Regra {
  if (id === 'peso_kg') return { unidade: 'kg', faixa: { min: 1, max: 400 }, texto: 'kg' };
  const c = CAMPOS_BIA.find((x) => x.id === id)!;
  if (c.faixa === 'percentual') return { unidade: 'percentual', faixa: { min: 0, max: 100 }, texto: '%' };
  if (c.faixa === 'massa') return { unidade: 'kg', faixa: { min: 0, max: 400 }, texto: 'kg' };
  if (c.unidade === 'nivel') return { unidade: 'nivel', faixa: c.faixa as Faixa, texto: 'nível' };
  return { unidade: 'anos', faixa: c.faixa as Faixa, texto: 'anos' };
}
const semAcento = (s: string) => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase().replace(/\s+/g, '');
function unidadeCompativel(r: Regra, unidade: string): boolean {
  const u = semAcento(unidade);
  if (r.unidade === 'percentual') return u === '%';
  if (r.unidade === 'kg') return u === 'kg';
  if (r.unidade === 'nivel') return u === '' || u === 'nivel';
  return u === 'anos' || u === 'ano';
}

/** Rótulo da faixa que a tela mostra junto de `foraDaFaixa` (m4): "1 a 59", "0 a 100 %", "1 a 400 kg". */
export function faixaDoCampo(id: CampoLidoNumerico): string {
  const r = regraDe(id);
  const un = r.unidade === 'percentual' ? ' %' : r.unidade === 'kg' ? ' kg' : '';
  return `${r.faixa.min} a ${r.faixa.max}${un}`;
}

export type ValidacaoBia = { ok: true; resultado: ResultadoBioimpedancia } | { ok: false; motivo: 'resposta_invalida' | 'nada_encontrado' | 'documento_nao_reconhecido' };

function equipamentoValido(bruto: string | null): string | null {
  if (bruto === null || /[\u0000\r\n]/.test(bruto)) return null;
  const t = limpar(bruto);
  return t.length >= 2 && t.length <= 60 ? t : null;
}
function dataValidaDaMedicao(bruta: string | null, hoje: string): string | null {
  if (!bruta || !/^\d{4}-\d{2}-\d{2}$/.test(bruta) || !dataValida(bruta)) return null;
  return bruta <= hoje && bruta >= somarAnos(hoje, -5) ? bruta : null;
}

/** Valida a resposta (objeto já lido do JSON do provedor). Nunca lança. */
export function validarRespostaBia(bruta: unknown, o: { hoje: string }): ValidacaoBia {
  const r = respostaSchema.safeParse(bruta);
  if (!r.success) return { ok: false, motivo: 'resposta_invalida' };
  if (!r.data.documento_reconhecido) return { ok: false, motivo: 'documento_nao_reconhecido' };
  const ids = r.data.valores.map((v) => v.id);
  if (new Set(ids).size !== ids.length) return { ok: false, motivo: 'resposta_invalida' };
  const linhas: LinhaBia[] = [];
  let algum = false;
  for (const id of CAMPOS_NUMERICOS_BIA) {
    const v = r.data.valores.find((x) => x.id === id);
    if (!v) {
      linhas.push({ id, situacao: 'nao_encontrado' });
      continue;
    }
    const texto = limpar(v.valor_texto);
    const unidade = v.unidade === null ? '' : limpar(v.unidade);
    if (!texto || texto.length > LIMITE_VALOR || unidade.length > LIMITE_UNIDADE) {
      linhas.push({ id, situacao: 'nao_encontrado' });
      continue;
    }
    algum = true;
    const pagina = v.pagina >= 1 ? v.pagina : 1;
    const regra = regraDe(id);
    const base = { id, texto, unidade, pagina };
    const lido = lerValorLaudo(texto);
    if (lido.tipo === 'ambiguo') linhas.push({ ...base, situacao: 'ambiguo' });
    else if (lido.tipo === 'nao_numerico') linhas.push({ ...base, situacao: 'nao_numerico' });
    else if (!unidadeCompativel(regra, unidade)) linhas.push({ ...base, situacao: 'unidade_diferente' });
    else if (lido.valor < regra.faixa.min || lido.valor > regra.faixa.max || (regra.faixa.inteiro && !Number.isInteger(lido.valor))) linhas.push({ ...base, situacao: 'fora_da_faixa' });
    else linhas.push({ ...base, situacao: 'ok', valor: lido.valor });
  }
  if (!algum) return { ok: false, motivo: 'nada_encontrado' };
  return { ok: true, resultado: { tipo: 'bioimpedancia', versao: 1, linhas, equipamento: equipamentoValido(r.data.equipamento), dataMedicao: dataValidaDaMedicao(r.data.data_medicao, o.hoje) } };
}

const MASSAS: ReadonlySet<string> = new Set(CAMPOS_BIA.filter((c) => c.faixa === 'massa').map((c) => c.id));
/** O aviso "massa acima do peso" (não bloqueia; o servidor recusa ao salvar). `peso` = o peso atual do formulário. */
export function linhasParaATela(r: ResultadoBioimpedancia, pesoDoFormulario: number | null): LinhaBia[] {
  return r.linhas.map((l) => (l.situacao === 'ok' && MASSAS.has(l.id) && pesoDoFormulario !== null && l.valor > pesoDoFormulario ? { ...l, acimaDoPeso: true } : l));
}
