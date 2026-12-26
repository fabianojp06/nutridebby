import { z } from 'zod';
import { caracteres } from '@/lib/text';
import type { AlimentoEncontrado } from '@/modules/alimentos/busca';
import { gramasDaMedida, QTD_MEDIDA_MAX } from '@/modules/alimentos/medidas-constantes';
import { lerQuantidade } from '@/modules/plano-alimentar/calculo';
import { MAX_ITENS_RASCUNHO_IA, MAX_REFEICOES_RASCUNHO_IA, MAX_TEXTO, META_MAX, META_MIN } from '@/modules/plano-alimentar/constantes';
import type { CatalogoDaTarefa } from './ferramentas-alimentos';
import type { ItemIa, PlanoIa, RefeicaoIa } from './tipos';

/**
 * Plano 14B (RN-121, RN-124, D14): o plano que a IA sugere, revalidado contra o catálogo da tarefa. O resultado guarda
 * só ids REAIS de alimento e gramas — nunca nome nem número do modelo; totais, indicador e macros são sempre do calculo.ts.
 * Os tipos moram em `tipos.ts` (o schema do banco os usa em `ia_tarefas.resultado`); daqui, só reexportados.
 */
export type { ItemIa, PlanoIa, RefeicaoIa } from './tipos';

const MAX_TITULO = 120;
const MAX_NOME_REFEICAO = 60;

const SCHEMA_ITEM = {
  type: 'object',
  additionalProperties: false,
  required: ['alimento', 'gramas', 'medida', 'substitui'],
  properties: {
    alimento: { type: 'string', description: 'Só o id devolvido pela busca (A1, A2…), nunca o nome do alimento.' },
    gramas: { type: 'number' },
    medida: {
      anyOf: [
        { type: 'null' },
        { type: 'object', additionalProperties: false, required: ['indice', 'quantidade'], properties: { indice: { type: 'integer' }, quantidade: { type: 'number' } } },
      ],
    },
    substitui: { anyOf: [{ type: 'null' }, { type: 'integer' }] },
  },
};
/** Sem limites no JSON Schema (a API não os aceita, §5.1): os limites ficam no Zod e em `validarPlanoIa`. */
export const SCHEMA_PLANO_IA = {
  type: 'object',
  additionalProperties: false,
  required: ['titulo', 'meta_kcal', 'orientacoes', 'refeicoes'],
  properties: {
    titulo: { type: 'string' },
    meta_kcal: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    orientacoes: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    refeicoes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['nome', 'horario', 'itens'],
        properties: { nome: { type: 'string' }, horario: { type: 'string' }, itens: { type: 'array', items: SCHEMA_ITEM } },
      },
    },
  },
} as const satisfies Record<string, unknown>;

const HORARIO = /^([01]\d|2[0-3]):[0-5]\d$/;
/** `7:30`, `07h30`, `07.30`, `7h30` e `07:30:00` viram `HH:MM`; o que não for um horário do dia → `null`. */
const HORARIO_SOLTO = /^(\d{1,2})\s*[:hH.]\s*(\d{2})(?:\s*:\s*\d{2})?$/;
export function normalizarHorario(bruto: string): string | null {
  const m = HORARIO_SOLTO.exec(bruto.trim());
  if (!m) return null;
  const h = `${m[1].padStart(2, '0')}:${m[2]}`;
  return HORARIO.test(h) ? h : null;
}

/** Por que itens e refeições saíram (só contagens por motivo, nunca o conteúdo): vai para o log de diagnóstico (RNF-104). */
export type Descartes = Record<string, number>;
const contar = (d: Descartes, k: string, n = 1): void => void (d[k] = (d[k] ?? 0) + n);
export const resumoDescartes = (d: Descartes): string => {
  const e = Object.entries(d);
  return e.length ? e.map(([k, v]) => `${k}=${v}`).join(',') : 'vazio';
};

// §5.8 (camada 3), no molde de `resposta-leitura.ts`: link de qualquer esquema ou www. tira a palavra inteira que o contém
// (só literais, custo linear); controle C0/C1 vira espaço; formatação invisível e surrogate solto somem ANTES da busca de
// links ("ht​tps://…"). Diferente da leitura, as quebras de linha ficam (orientações têm parágrafos).
const LINK = /:\/\/|www\./i;
const INVISIVEL = /[\p{Cf}\p{Cs}]/gu;
const CONTROLE_MENOS_QUEBRA = /[^\S\n]|(?!\n)\p{Cc}/gu;

/** Texto da IA → texto puro: sem link, sem controle nem invisível, espaços colapsados, até duas quebras seguidas. */
export function limparTexto(s: string): string {
  return s
    .normalize('NFC')
    .replace(INVISIVEL, '')
    .replace(/\r\n?/g, '\n')
    .replace(CONTROLE_MENOS_QUEBRA, ' ')
    .split('\n')
    .map((linha) =>
      linha
        .split(' ')
        .filter((p) => p && !LINK.test(p))
        .join(' '),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
/** Título e nome de refeição (e nome, pergunta, unidade e opção da anamnese do pacote de modelos): uma linha só. */
export const limparLinha = (s: string): string => limparTexto(s).replace(/\n+/g, ' ');

const brutoSchema = z.object({
  titulo: z.string(),
  meta_kcal: z.number().nullable(),
  orientacoes: z.string().nullable(),
  refeicoes: z
    .array(
      z.object({
        nome: z.string(),
        horario: z.string(),
        itens: z.array(
          z.object({
            alimento: z.string(),
            gramas: z.number(),
            medida: z.object({ indice: z.number().int(), quantidade: z.number() }).nullable(),
            substitui: z.number().int().nullable(),
          }),
        ),
      }),
    )
    .max(MAX_REFEICOES_RASCUNHO_IA), // RN-249: rascunho e modelos sugeridos ficam em 15/200 (o editor vai a 50/400)
});
type ItemBruto = z.infer<typeof brutoSchema>['refeicoes'][number]['itens'][number];

/**
 * Diagnóstico (RNF-104): por que o plano foi recusado. Só um código e, no erro de formato, o CAMINHO do campo e o tipo do
 * erro do zod (nunca o valor que o modelo mandou): `json_invalido`, `formato:<caminho>:<erro>`, `itens_demais:<n>`,
 * `titulo_vazio`, `titulo_longo` e `orientacoes_longas`.
 */
export type LeituraDoPlano = { ok: true; plano: PlanoIa; descartes: Descartes } | { ok: false; recusa: string };

export function lerPlanoIa(bruto: unknown, cat: CatalogoDaTarefa): LeituraDoPlano {
  let obj = bruto;
  if (typeof bruto === 'string') {
    try {
      obj = JSON.parse(bruto);
    } catch {
      return { ok: false, recusa: 'json_invalido' };
    }
  }
  const p = brutoSchema.safeParse(obj);
  if (!p.success) {
    const i = p.error.issues[0];
    return { ok: false, recusa: `formato:${i.path.map(String).join('.') || 'raiz'}:${i.code}` };
  }
  const itensNoTotal = p.data.refeicoes.reduce((n, r) => n + r.itens.length, 0);
  if (itensNoTotal > MAX_ITENS_RASCUNHO_IA) return { ok: false, recusa: `itens_demais:${itensNoTotal}` };
  const titulo = limparLinha(p.data.titulo);
  const orientacoes = limparTexto(p.data.orientacoes ?? '');
  if (!titulo) return { ok: false, recusa: 'titulo_vazio' };
  if (caracteres(titulo) > MAX_TITULO) return { ok: false, recusa: 'titulo_longo' };
  if (caracteres(orientacoes) > MAX_TEXTO) return { ok: false, recusa: 'orientacoes_longas' };
  const meta = p.data.meta_kcal;
  let descartados = 0;
  const descartes: Descartes = {};
  const refeicoes: RefeicaoIa[] = [];
  for (const r of p.data.refeicoes) {
    const nome = limparLinha(r.nome);
    const horario = normalizarHorario(r.horario);
    if (!nome || caracteres(nome) > MAX_NOME_REFEICAO || !horario) {
      descartados += r.itens.length;
      contar(descartes, !horario ? 'refeicao_horario' : 'refeicao_nome');
      continue;
    }
    // principais primeiro: `substitui` é a posição (1…n) do principal na lista que o modelo mandou
    const novoIndice = new Map<number, number>();
    const itens: ItemIa[] = [];
    r.itens.forEach((it, pos) => {
      if (it.substitui !== null) return;
      const v = lerItem(it, cat);
      if (!v.ok) {
        descartados++;
        contar(descartes, `item_${v.motivo}`);
        if (v.motivo === 'alimento') contar(descartes, `id_${formaDoCodigo(it.alimento)}`);
        return;
      }
      novoIndice.set(pos + 1, itens.length);
      itens.push(v.item);
    });
    r.itens.forEach((it) => {
      if (it.substitui === null) return;
      const principal = novoIndice.get(it.substitui);
      const v = lerItem(it, cat);
      if (principal === undefined || !v.ok) {
        descartados++;
        if (!v.ok && v.motivo === 'alimento') contar(descartes, `id_${formaDoCodigo(it.alimento)}`);
        contar(descartes, principal === undefined ? 'item_substitui' : `item_${v.ok ? 'x' : v.motivo}`);
        return;
      }
      itens.push({ ...v.item, substitui: principal });
    });
    if (!itens.some((i) => i.substitui === null)) {
      descartados += itens.length;
      contar(descartes, 'refeicao_sem_principal');
      continue;
    }
    refeicoes.push({ nome, horario, itens });
  }
  return { ok: true, plano: { titulo, metaKcal: meta !== null && meta >= META_MIN && meta <= META_MAX ? Math.round(meta) : null, orientacoes, refeicoes, descartados }, descartes };
}

/**
 * Revalida o plano devolvido pelo modelo (JSON em texto ou já lido). Fora do formato ou acima dos limites do plano inteiro
 * (refeições, itens, título, orientações) → `null` (o motivo, para log e diagnóstico, está em `lerPlanoIa`). Item inválido (alimento não buscado, gramas fora de 0,1–5000, medida
 * inexistente, substituição sem principal válido) sai e é contado em `descartados`; refeição com nome ou horário inválido
 * ou sem item principal válido sai inteira (os itens dela contam).
 */
export function validarPlanoIa(bruto: unknown, cat: CatalogoDaTarefa): PlanoIa | null {
  const l = lerPlanoIa(bruto, cat);
  return l.ok ? l.plano : null;
}



/**
 * O alimento pelo código local ("A7"). Aceita as variações óbvias do mesmo código ("a7", " A 7 ", "A07", "7"): só vale se o
 * resultado existir no catálogo da tarefa (nunca inventa alimento).
 */
export function alimentoDoCodigo(cat: CatalogoDaTarefa, bruto: string): AlimentoEncontrado | undefined {
  const exato = cat.porLocal.get(bruto);
  if (exato) return exato;
  const m = /^A?0*(\d+)$/.exec(bruto.trim().toUpperCase().replace(/\s+/g, ''));
  if (m) return cat.porLocal.get(`A${m[1]}`);
  return alimentoDoNome(cat, bruto);
}

/** O nome sem acento, caixa nem pontuação ("Feijão, carioca, cozido" → "feijao carioca cozido"). */
const nomeSimples = (s: string): string =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * 25/12/2026 (14:37 e 19:15): a IA buscou e calculou com os ids certos, mas escreveu no JSON final o NOME do alimento. Vale o
 * nome que bate exatamente (sem acento, caixa nem pontuação) com UM só alimento do catálogo da tarefa; nome ambíguo (dois
 * alimentos com o mesmo nome) ou fora do catálogo continua recusado.
 */
function alimentoDoNome(cat: CatalogoDaTarefa, bruto: string): AlimentoEncontrado | undefined {
  const alvo = nomeSimples(bruto);
  if (!alvo) return undefined;
  let achado: AlimentoEncontrado | undefined;
  for (const a of cat.porLocal.values()) {
    if (nomeSimples(a.nome) !== alvo) continue;
    if (achado && achado.id !== a.id) return undefined; // ambíguo
    achado = a;
  }
  return achado;
}
/** A FORMA de um código recusado, sem o conteúdo: letras viram "a", dígitos "9", o resto "_" ("A12" → "a9"; um uuid → "9a9a9"). */
export const formaDoCodigo = (s: string): string => s.slice(0, 40).replace(/[A-Za-z]+/g, 'a').replace(/\d+/g, '9').replace(/[^a9]+/g, '_').slice(0, 10) || 'vazio';

/** Com medida, os gramas são do sistema (quantidade × gramas da medida); os do modelo são ignorados. */
function lerItem(it: ItemBruto, cat: CatalogoDaTarefa): { ok: true; item: ItemIa } | { ok: false; motivo: 'alimento' | 'medida' | 'gramas' } {
  const a = alimentoDoCodigo(cat, it.alimento);
  if (!a) return { ok: false, motivo: 'alimento' };
  if (it.medida) {
    const m = a.medidas[it.medida.indice - 1];
    if (!m || !(it.medida.quantidade > 0) || it.medida.quantidade > QTD_MEDIDA_MAX) return { ok: false, motivo: 'medida' };
    const g = lerQuantidade(gramasDaMedida(it.medida.quantidade, m.gramas));
    return g === null ? { ok: false, motivo: 'gramas' } : { ok: true, item: { foodId: a.id, quantidadeG: g, medida: { nome: m.nome, plural: m.plural, gramas: m.gramas, qtd: it.medida.quantidade }, substitui: null } };
  }
  const g = lerQuantidade(it.gramas);
  return g === null ? { ok: false, motivo: 'gramas' } : { ok: true, item: { foodId: a.id, quantidadeG: Math.round(g * 100) / 100, medida: null, substitui: null } };
}
