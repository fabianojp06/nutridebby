import { FONTES } from './fontes';
import { ehGrupo, type GrupoAlimento } from './grupos';
import { MICRO_MAX, NUTRIENTES, type ChaveNutriente, type UnidadeNutriente } from './nutrientes';

/**
 * RN-231 (Plano 19, Tarefa 12): seed da USDA FoodData Central. Os zips (CC0) ficam FORA do repositório versionado:
 * baixados uma vez de `url` para `pasta` (ou `USDA_FONTE_DIR`), com o sha256 em `FONTES.usda.sha256` (na ordem de
 * `conjuntos`). `pnpm usda:preparar` refaz os CSVs de `seeds/`; `pnpm seed:usda` gera a migration a partir do CSV
 * versionado. O teste `usda-fonte.test.ts` refaz os CSVs quando os zips estão na máquina.
 */
export const USDA_FONTE = {
  url: 'https://fdc.nal.usda.gov/fdc-datasets/',
  pasta: '.superpowers/sdd/2026-11-16-nutridebby-19-plano-alimentar-2/usda-fonte',
  conjuntos: [
    { conjunto: 'foundation', dataType: 'foundation_food', zip: 'FoodData_Central_foundation_food_csv_2026-04-30.zip' },
    { conjunto: 'sr_legacy', dataType: 'sr_legacy_food', zip: 'FoodData_Central_sr_legacy_food_csv_2018-04.zip' },
  ],
  alimentos: 'seeds/usda-alimentos.csv',
  nomes: 'seeds/usda-nomes-pt.csv',
  nutrientes: 'seeds/usda-nutrientes.csv',
  grupos: 'seeds/usda-grupos.csv',
  exclusoes: 'seeds/usda-exclusoes.csv',
} as const;

export type Conjunto = (typeof USDA_FONTE.conjuntos)[number]['conjunto'];

/** sha256 esperado de cada zip, na ordem de `USDA_FONTE.conjuntos`. */
export function sha256DoConjunto(i: number): string {
  const s = FONTES.usda.sha256?.[i];
  if (!s) throw new Error(`FONTES.usda.sha256 sem o hash do conjunto ${i}`);
  return s;
}

/** RN-231: categorias da SR Legacy que são de marca ou de restaurante (fora do seed). */
export const CATEGORIAS_EXCLUIDAS = ['Baby Foods', 'Fast Foods', 'Restaurant Foods', 'Breakfast Cereals', 'Meals, Entrees, and Side Dishes'] as const;

/**
 * D2: marcas que a SR Legacy escreve em caixa mista (a regra da caixa alta não as pega). Lista revisada na tradução
 * (PM-PA4): cada termo casa com palavra inteira, sem caixa. Ampliar aqui quando a revisão achar outra.
 */
export const MARCAS = [
  "Andrea's",
  'Archway',
  'Brownberry',
  'Continental Mills',
  'Creamsicle',
  'Crunchmaster',
  'Gamesa',
  'George Weston',
  'Glutino',
  'Goldfish',
  'Goya',
  'Heinz',
  'Hormel',
  'Interstate Brands',
  'Kraft',
  'Krusteaz',
  'La Moderna',
  'La Ricura',
  'Little Debbie',
  'Martha White',
  "Mary's Gone",
  'Mission Foods',
  'Monster',
  'Muscle Milk',
  'Nabisco',
  'Natreon',
  'Oscar Mayer',
  'Pepperidge Farm',
  'Pillsbury',
  'Powerade',
  'Propel',
  'Ready Crust',
  'Reddi Wip',
  "Rudi's",
  'Sage Valley',
  'Schar',
  'Snackwell',
  'Spam',
  'Stove Top',
  "Udi's",
  "Van's",
  'Weight Watcher',
] as const;

/** Linha de uma tabela do FoodData Central (CSV com cabeçalho). */
export type LinhaFdc = Record<string, string>;

/** As tabelas de um conjunto (Foundation ou SR Legacy) que o seed lê. */
export type TabelasFdc = { food: LinhaFdc[]; foodNutrient: LinhaFdc[]; nutrient: LinhaFdc[]; foodCategory: LinhaFdc[] };

/** Linha de `seeds/usda-nutrientes.csv`: várias linhas da mesma chave = ordem de preferência (a primeira com valor vale). */
export type LinhaMapaNutriente = { chave: string; nutrient_id: string; nome_usda: string; unidade_usda: string; unidade: string; fator: string };

/** Linha de `seeds/usda-grupos.csv`: categoria (e, se houver, começo do nome) → um dos 15 grupos da TACO. */
export type LinhaMapaGrupo = { categoria: string; prefixo: string; grupo: string; justificativa: string };

/** Linha de `seeds/usda-nomes-pt.csv` (D3): a tradução feita uma vez, revisável por PR. */
export type LinhaNome = { fdc_id: string; original: string; traducao: string };

export const MACROS = ['kcal', 'proteina_g', 'carboidrato_g', 'lipidio_g', 'fibra_g'] as const;
export type Macro = (typeof MACROS)[number];

/** Unidade de cada macro na tabela `foods` (valores por 100 g). */
export const UNIDADE_DO_MACRO: Record<Macro, string> = { kcal: 'kcal', proteina_g: 'g', carboidrato_g: 'g', lipidio_g: 'g', fibra_g: 'g' };

/** RN-235: as chaves do catálogo que a USDA traz, na ordem do catálogo (colunas do CSV e do `micros`). */
export const CHAVES_USDA = NUTRIENTES.filter((n) => (n.fontes as readonly string[]).includes('usda')).map((n) => n.chave) as ChaveNutriente[];

/** Unidade da USDA (`nutrient.unit_name`) → unidade do catálogo → fator. O mapa só aceita estes pares (teste). */
export const CONVERSOES: Record<string, Partial<Record<UnidadeNutriente | 'kcal', number>>> = {
  KCAL: { kcal: 1 },
  G: { g: 1, '%': 1, mg: 1000 }, // g por 100 g = % (umidade)
  MG: { mg: 1, g: 0.001, mcg: 1000 },
  UG: { mcg: 1, mg: 0.001 },
};

export type RegistroUsda = {
  fdcId: number;
  conjunto: Conjunto;
  nome: string;
  nomeOriginal: string;
  grupo: GrupoAlimento;
  macros: Record<Macro, number | null>;
  micros: Record<ChaveNutriente, number | null>;
};

export type ExclusaoUsda = { fdcId: number; conjunto: Conjunto; descricao: string; motivo: string };

/** D2: mesmo id em todo ambiente, sem colidir com a TACO (`…-8000-…`). 170567 → 00000000-0000-4000-9000-000000170567 */
export const idUsda = (fdcId: number): string => `00000000-0000-4000-9000-${String(fdcId).padStart(12, '0')}`;

/** Descrição da USDA com os espaços normalizados (o `nome_original`). */
export const descricaoUsda = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** RN-231: palavra de 3 letras ou mais toda em caixa alta (a convenção da SR Legacy para marca, ex.: "KELLOGG'S"). */
export const temCaixaAlta = (s: string): boolean => /[A-Z]{3,}/.test(s);

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RE_MARCA = new RegExp(`(?<![A-Za-z])(?:${MARCAS.map(escapar).join('|')})(?![A-Za-z])`, 'i');

/** D2: a marca da lista revisada (`MARCAS`) que aparece no nome, ou nulo. */
export const marcaNoNome = (s: string): string | null => RE_MARCA.exec(s)?.[0] ?? null;

const numero = (s: string | undefined): number | null => {
  const t = (s ?? '').trim();
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) throw new Error(`Valor inesperado na USDA: ${t}`);
  return n;
};

const arred = (n: number, casas: number) => {
  const r = Math.round(n * 10 ** casas) / 10 ** casas;
  return Object.is(r, -0) ? 0 : r;
};

/** Mapa de grupos: a linha com o prefixo mais longo que casa com o começo da descrição; sem prefixo vale a categoria toda. */
function grupoDe(mapa: LinhaMapaGrupo[], categoria: string, descricao: string): GrupoAlimento | null {
  const linhas = mapa.filter((m) => m.categoria === categoria && descricao.startsWith(m.prefixo)).sort((a, b) => b.prefixo.length - a.prefixo.length);
  const g = linhas[0]?.grupo;
  if (g === undefined) return null;
  if (!ehGrupo(g)) throw new Error(`Grupo fora dos 15 da TACO no mapa: ${g}`);
  return g;
}

/**
 * RN-231: Foundation + SR Legacy → registros do seed e exclusões (com o motivo). Ordem por `fdc_id`. Energia: "Energy"
 * (kcal); sem ele, Atwater específica, depois geral (a ordem das linhas de `kcal` no mapa); sem nenhuma, nulo. Valores
 * por 100 g, macros com 2 casas (as da coluna), micros com 3. `nome` vem de `nomes` (vazio quando ainda sem tradução).
 */
export function converterUsda(
  conjuntos: { conjunto: Conjunto; dataType: string; tabelas: TabelasFdc }[],
  mapaNutrientes: LinhaMapaNutriente[],
  mapaGrupos: LinhaMapaGrupo[],
  nomes: LinhaNome[] = [],
): { alimentos: RegistroUsda[]; exclusoes: ExclusaoUsda[] } {
  const traducao = new Map(nomes.map((n) => [Number(n.fdc_id), n.traducao]));
  const alimentos: RegistroUsda[] = [];
  const exclusoes: ExclusaoUsda[] = [];
  for (const { conjunto, dataType, tabelas } of conjuntos) {
    const unidadeDaUsda = new Map(tabelas.nutrient.map((n) => [n.id, n.unit_name]));
    for (const m of mapaNutrientes) {
      const u = unidadeDaUsda.get(m.nutrient_id);
      if (u !== undefined && u !== m.unidade_usda) throw new Error(`Unidade do nutriente ${m.nutrient_id} na ${conjunto}: ${u}, mapa: ${m.unidade_usda}`);
    }
    const categorias = new Map(tabelas.foodCategory.map((c) => [c.id, c.description]));
    const selecionados = new Map(tabelas.food.filter((f) => f.data_type === dataType).map((f) => [f.fdc_id, f]));
    // valor por alimento e nutriente; repetido (4 na Foundation 2026-04): vale a linha de menor `id`
    const valores = new Map<string, Map<string, { id: number; v: number | null }>>();
    for (const r of tabelas.foodNutrient) {
      if (!selecionados.has(r.fdc_id)) continue;
      const doAlimento = valores.get(r.fdc_id) ?? new Map<string, { id: number; v: number | null }>();
      valores.set(r.fdc_id, doAlimento);
      const atual = doAlimento.get(r.nutrient_id);
      const id = Number(r.id);
      if (!atual || id < atual.id) doAlimento.set(r.nutrient_id, { id, v: numero(r.amount) });
    }
    for (const f of selecionados.values()) {
      const fdcId = Number(f.fdc_id);
      const descricao = descricaoUsda(f.description);
      const categoria = categorias.get(f.food_category_id) ?? '';
      const excluir = (motivo: string) => exclusoes.push({ fdcId, conjunto, descricao, motivo });
      if ((CATEGORIAS_EXCLUIDAS as readonly string[]).includes(categoria)) {
        excluir(`categoria de marca ou restaurante (${categoria})`);
        continue;
      }
      if (temCaixaAlta(descricao)) {
        excluir('palavra em caixa alta (marca)');
        continue;
      }
      const marca = marcaNoNome(descricao);
      if (marca) {
        excluir(`marca (${marca})`);
        continue;
      }
      const grupo = grupoDe(mapaGrupos, categoria, descricao);
      if (!grupo) throw new Error(`Categoria da USDA sem grupo no mapa: ${categoria} (fdc_id ${fdcId})`);
      const doAlimento = valores.get(f.fdc_id) ?? new Map();
      const valor = (chave: string, casas: number): number | null => {
        for (const m of mapaNutrientes.filter((x) => x.chave === chave)) {
          const v = doAlimento.get(m.nutrient_id)?.v;
          if (v !== null && v !== undefined) return arred(v * Number(m.fator), casas);
        }
        return null;
      };
      const macros = Object.fromEntries(MACROS.map((k) => [k, valor(k, 2)])) as RegistroUsda['macros'];
      const micros = Object.fromEntries(CHAVES_USDA.map((k) => [k, valor(k, 3)])) as RegistroUsda['micros'];
      const fora = [
        ...MACROS.filter((k) => macros[k] !== null && !(macros[k]! >= 0 && macros[k]! <= (k === 'kcal' ? 1000 : 100))),
        ...CHAVES_USDA.filter((k) => micros[k] !== null && !(micros[k]! >= 0 && micros[k]! <= MICRO_MAX)),
      ];
      if (fora.length) {
        excluir(`fora da faixa do CHECK (${fora.join(', ')})`);
        continue;
      }
      alimentos.push({ fdcId, conjunto, nome: traducao.get(fdcId) ?? '', nomeOriginal: descricao, grupo, macros, micros });
    }
  }
  const porId = (a: { fdcId: number }, b: { fdcId: number }) => a.fdcId - b.fdcId;
  return { alimentos: alimentos.sort(porId), exclusoes: exclusoes.sort(porId) };
}

const num = (n: number | null) => (n === null ? '' : String(n));
const csvCampo = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const csv = (cab: readonly string[], linhas: string[][]) => `${[cab.join(','), ...linhas.map((l) => l.join(','))].join('\n')}\n`;

export const CABECALHO_ALIMENTOS = ['fdc_id', 'conjunto', 'nome', 'nome_original', 'grupo', ...MACROS, ...CHAVES_USDA] as const;

/** `seeds/usda-alimentos.csv` (gerado; ponto decimal, vazio = sem valor na USDA). */
export function paraCsvAlimentos(rs: RegistroUsda[]): string {
  return csv(
    CABECALHO_ALIMENTOS,
    rs.map((r) => [String(r.fdcId), r.conjunto, csvCampo(r.nome), csvCampo(r.nomeOriginal), csvCampo(r.grupo), ...MACROS.map((k) => num(r.macros[k])), ...CHAVES_USDA.map((k) => num(r.micros[k]))]),
  );
}

/** `seeds/usda-exclusoes.csv` (gerado): o relatório do que ficou de fora e por quê. */
export function paraCsvExclusoes(es: ExclusaoUsda[]): string {
  return csv(['fdc_id', 'conjunto', 'descricao', 'motivo'], es.map((e) => [String(e.fdcId), e.conjunto, csvCampo(e.descricao), csvCampo(e.motivo)]));
}

/** `seeds/usda-nomes-pt.csv`: um por alimento do seed, mantendo a tradução já feita (vazia = falta traduzir). */
export function paraCsvNomes(rs: RegistroUsda[]): string {
  return csv(['fdc_id', 'original', 'traducao'], rs.map((r) => [String(r.fdcId), csvCampo(r.nomeOriginal), csvCampo(r.nome)]));
}

/** Linha de `seeds/usda-alimentos.csv` lida de volta (para a migration e os testes). */
export function deCsvAlimento(l: Record<string, string>): RegistroUsda {
  const n = (k: string) => numero(l[k]);
  if (!ehGrupo(l.grupo)) throw new Error(`Grupo inválido no CSV da USDA: ${l.grupo}`);
  return {
    fdcId: Number(l.fdc_id),
    conjunto: l.conjunto as Conjunto,
    nome: l.nome,
    nomeOriginal: l.nome_original,
    grupo: l.grupo,
    macros: Object.fromEntries(MACROS.map((k) => [k, n(k)])) as RegistroUsda['macros'],
    micros: Object.fromEntries(CHAVES_USDA.map((k) => [k, n(k)])) as RegistroUsda['micros'],
  };
}

const sqlTexto = (s: string) => `'${s.replace(/'/g, "''")}'`;
const sqlNum = (n: number | null) => (n === null ? 'NULL' : String(n));

/** RNF-231: cada parte da migration fica abaixo disto; passando, o seed vira várias migrations custom em sequência. */
export const LIMITE_DA_PARTE = 10 * 1024 * 1024;

/** RNF-230: o índice de trigramas do nome em inglês, criado DEPOIS dos INSERTs (molde do `foods_busca_idx` da 0040). */
export const INDICE_NOME_ORIGINAL =
  'CREATE INDEX foods_busca_original_idx ON foods USING gin (app_unaccent(lower(nome_original)) gin_trgm_ops) WHERE nome_original IS NOT NULL;';

/**
 * Migration(s) de seed (D29): molde NO FORCE/FORCE da 0042 (`foods` tem FORCE RLS e o migrator de produção é
 * NOBYPASSRLS; nenhuma política de escrita com tenant_id nulo). INSERTs de 500 em 500; o índice de `nome_original` no
 * fim da última parte. Mais de uma parte só se passar de `limite` (RNF-231).
 */
export function sqlSeedUsda(rs: RegistroUsda[], limite = LIMITE_DA_PARTE): string[] {
  const cab = (i: number, total: number) =>
    `-- Gerado por \`pnpm seed:usda\` a partir de ${USDA_FONTE.alimentos} (USDA FoodData Central: Foundation e SR Legacy, CC0)${total > 1 ? `, parte ${i + 1} de ${total}` : ''}. Não editar.\n` +
    'ALTER TABLE "foods" NO FORCE ROW LEVEL SECURITY;\n--> statement-breakpoint\n';
  const fim = '--> statement-breakpoint\nALTER TABLE "foods" FORCE ROW LEVEL SECURITY;\n';
  const indice = `--> statement-breakpoint\n${INDICE_NOME_ORIGINAL}\n`;
  const blocos: string[] = [];
  for (let i = 0; i < rs.length; i += 500) {
    const valores = rs.slice(i, i + 500).map(
      (r) =>
        `(${sqlTexto(idUsda(r.fdcId))}, 'usda', ${sqlTexto(String(r.fdcId))}, ${sqlTexto(r.nome)}, ${sqlTexto(r.nomeOriginal)}, ${sqlTexto(r.grupo)}, ${MACROS.map((k) => sqlNum(r.macros[k])).join(', ')}, ${sqlTexto(JSON.stringify(r.micros))})`,
    );
    blocos.push(
      `INSERT INTO "foods" ("id", "fonte", "fonte_ref", "nome", "nome_original", "grupo", "kcal", "proteina_g", "carboidrato_g", "lipidio_g", "fibra_g", "micros") VALUES\n${valores.join(',\n')};\n`,
    );
  }
  // agrupa os blocos em partes abaixo do limite (com cabeçalho, rodapé e, na última, o índice)
  const folga = cab(9, 9).length + fim.length + indice.length;
  const partes: string[][] = [[]];
  let tamanho = 0;
  for (const b of blocos) {
    const t = Buffer.byteLength(b) + 32;
    if (tamanho + t + folga > limite && partes.at(-1)!.length) {
      partes.push([]);
      tamanho = 0;
    }
    partes.at(-1)!.push(b);
    tamanho += t;
  }
  return partes.map((p, i) => `${cab(i, partes.length)}${p.join('--> statement-breakpoint\n')}${i === partes.length - 1 ? indice : ''}${fim}`);
}
