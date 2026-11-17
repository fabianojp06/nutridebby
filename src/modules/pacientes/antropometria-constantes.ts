/**
 * PF-B1/F8: constantes sem nenhum import, para o formulário `'use client'` da antropometria
 * importá-las sem puxar `antropometria.ts` (pg, env, auditoria) para o navegador.
 */

export const CIRCUNFERENCIAS = [
  { id: 'braco', rotulo: 'Braço' },
  { id: 'cintura', rotulo: 'Cintura' },
  { id: 'abdome', rotulo: 'Abdome' },
  { id: 'quadril', rotulo: 'Quadril' },
  { id: 'coxa', rotulo: 'Coxa' },
  { id: 'panturrilha', rotulo: 'Panturrilha' },
] as const;
export type CircunferenciaId = (typeof CIRCUNFERENCIAS)[number]['id'];

/**
 * Plano 21 (spec §9.7, RN-331): as circunferências em três grupos. As medidas com lado gravam `<prefixo>_d`/`<prefixo>_e`;
 * as do tronco, o próprio prefixo (`cintura`, `abdome` e `quadril` são os ids de hoje). 13 medidas, 20 ids.
 */
export type Lado = 'd' | 'e';
export type GrupoCircunferencia = 'membros_superiores' | 'tronco' | 'membros_inferiores';
export const GRUPOS_DE_CIRCUNFERENCIA: readonly { grupo: GrupoCircunferencia; rotulo: string; medidas: readonly { prefixo: string; rotulo: string; comLado: boolean }[] }[] = [
  {
    grupo: 'membros_superiores',
    rotulo: 'Membros superiores',
    medidas: [
      { prefixo: 'braco_relaxado', rotulo: 'Braço relaxado', comLado: true },
      { prefixo: 'braco_contraido', rotulo: 'Braço contraído', comLado: true },
      { prefixo: 'antebraco', rotulo: 'Antebraço', comLado: true },
      { prefixo: 'punho', rotulo: 'Punho', comLado: true },
    ],
  },
  {
    grupo: 'tronco',
    rotulo: 'Tronco',
    medidas: [
      { prefixo: 'pescoco', rotulo: 'Pescoço', comLado: false },
      { prefixo: 'ombro', rotulo: 'Ombro', comLado: false },
      { prefixo: 'peitoral', rotulo: 'Peitoral', comLado: false },
      { prefixo: 'cintura', rotulo: 'Cintura', comLado: false },
      { prefixo: 'abdome', rotulo: 'Abdome', comLado: false },
      { prefixo: 'quadril', rotulo: 'Quadril', comLado: false },
    ],
  },
  {
    grupo: 'membros_inferiores',
    rotulo: 'Membros inferiores',
    medidas: [
      { prefixo: 'panturrilha', rotulo: 'Panturrilha', comLado: true },
      { prefixo: 'coxa', rotulo: 'Coxa', comLado: true },
      { prefixo: 'coxa_proximal', rotulo: 'Coxa proximal', comLado: true },
    ],
  },
];

const LADOS: readonly { lado: Lado; rotulo: string }[] = [
  { lado: 'd', rotulo: 'direito' },
  { lado: 'e', rotulo: 'esquerdo' },
];

/** id → rótulo dos 20 ids ("Braço relaxado (direito)", "Cintura"), na ordem dos grupos. */
const ROTULO_DO_ID: ReadonlyMap<string, string> = new Map(
  GRUPOS_DE_CIRCUNFERENCIA.flatMap((g) =>
    g.medidas.flatMap((m) => (m.comLado ? LADOS.map((l) => [`${m.prefixo}_${l.lado}`, `${m.rotulo} (${l.rotulo})`] as const) : [[m.prefixo, m.rotulo] as const])),
  ),
);

/** Os 20 ids gravados pelo formulário novo. */
export const IDS_DE_CIRCUNFERENCIA: readonly string[] = [...ROTULO_DO_ID.keys()];

/** RN-331, AF-D3: os ids de antes do Plano 21, só de leitura (o serviço novo não os grava). */
export const CIRCUNFERENCIAS_LEGADAS: readonly { id: 'braco' | 'coxa' | 'panturrilha'; rotulo: string }[] = [
  { id: 'braco', rotulo: 'Braço' },
  { id: 'coxa', rotulo: 'Coxa' },
  { id: 'panturrilha', rotulo: 'Panturrilha' },
];

/** RN-331: o PREFIXO da sucessora de cada legado; o serviço anexa `_d`/`_e` pelo lado que a nutricionista disser. */
export const SUCESSORA_DA_LEGADA: Record<'braco' | 'coxa' | 'panturrilha', string> = { braco: 'braco_relaxado', coxa: 'coxa', panturrilha: 'panturrilha' };

/**
 * Fonte única do rótulo de uma circunferência (R17): os 20 ids ("Braço relaxado (direito)") e os 3 legados ("Braço (medida
 * antiga)", a série própria da Evolução do painel, RN-355). Id desconhecido lança (nunca mostrar o id cru nem "undefined").
 */
export function rotuloDaCircunferencia(id: string): string {
  const r = ROTULO_DO_ID.get(id);
  if (r !== undefined) return r;
  const legada = CIRCUNFERENCIAS_LEGADAS.find((l) => l.id === id);
  if (legada) return `${legada.rotulo} (medida antiga)`;
  throw new Error('circunferência desconhecida');
}

/**
 * AF-D4 (RN-345): as únicas circunferências que o app do paciente (Evolução e Jornada) recebe, por id exato — as 6 de hoje
 * e as sucessoras com lado do braço, da coxa e da panturrilha.
 */
export const CIRCUNFERENCIAS_DO_APP: readonly string[] = ['braco', 'cintura', 'abdome', 'quadril', 'coxa', 'panturrilha', 'braco_relaxado_d', 'braco_relaxado_e', 'coxa_d', 'coxa_e', 'panturrilha_d', 'panturrilha_e'];

/** AF-D5 (RN-346): as únicas circunferências que o resumo da IA envia. Hoje igual à do app, numa constante própria (podem divergir por decisão). */
export const CIRCUNFERENCIAS_DA_IA: readonly string[] = ['braco', 'cintura', 'abdome', 'quadril', 'coxa', 'panturrilha', 'braco_relaxado_d', 'braco_relaxado_e', 'coxa_d', 'coxa_e', 'panturrilha_d', 'panturrilha_e'];

/** §9.7: chaves de `diametros_cm` (3 a 20 cm) e de `weltman_cm` (30 a 250 cm, as duas obrigatórias no Weltman). */
export const CHAVES_DE_DIAMETRO = ['punho', 'femur'] as const;
export const CHAVES_WELTMAN = ['abdome_1', 'abdome_2'] as const;

/**
 * §9.7, US-333 (RN-337): os campos da bioimpedância digitada (chaves de `bioimpedancia`). `perc_gordura` também vai para a
 * coluna `perc_gordura`. Faixa `percentual` = 0 a 100; `massa` = de 0 até o peso da avaliação. `equipamento` (2 a 60
 * caracteres) e `jejum` (sim, não ou não informado) não são números. Nenhum vai ao app nem à IA (RN-345, RN-346).
 */
export const CAMPOS_BIA: readonly {
  id: string;
  rotulo: string;
  unidade: '%' | 'kg' | 'nivel' | 'anos' | null;
  faixa: 'percentual' | 'massa' | { min: number; max: number; inteiro?: boolean } | null;
}[] = [
  { id: 'perc_gordura', rotulo: '% de gordura', unidade: '%', faixa: 'percentual' },
  { id: 'massa_gorda_kg', rotulo: 'Massa gorda (kg)', unidade: 'kg', faixa: 'massa' },
  { id: 'perc_massa_magra', rotulo: '% de massa magra', unidade: '%', faixa: 'percentual' },
  { id: 'massa_magra_kg', rotulo: 'Massa magra (kg)', unidade: 'kg', faixa: 'massa' },
  { id: 'perc_agua', rotulo: '% de água', unidade: '%', faixa: 'percentual' },
  { id: 'agua_kg', rotulo: 'Água corporal (kg)', unidade: 'kg', faixa: 'massa' },
  { id: 'peso_osseo_kg', rotulo: 'Peso ósseo (kg)', unidade: 'kg', faixa: 'massa' },
  { id: 'peso_residual_kg', rotulo: 'Peso residual (kg)', unidade: 'kg', faixa: 'massa' },
  { id: 'peso_muscular_kg', rotulo: 'Peso muscular (kg)', unidade: 'kg', faixa: 'massa' },
  // AF-D50: o nível do equipamento, inteiro de 1 a 59, sem classificação do sistema
  { id: 'gordura_visceral_nivel', rotulo: 'Gordura visceral (nível do equipamento)', unidade: 'nivel', faixa: { min: 1, max: 59, inteiro: true } },
  { id: 'idade_metabolica', rotulo: 'Idade metabólica (anos)', unidade: 'anos', faixa: { min: 10, max: 120 } },
  { id: 'perc_musculo_esqueletico', rotulo: '% de músculo esquelético', unidade: '%', faixa: 'percentual' },
  { id: 'equipamento', rotulo: 'Equipamento', unidade: null, faixa: null },
  { id: 'jejum', rotulo: 'Em jejum?', unidade: null, faixa: null },
];

/** RN-347: uma foto por posição, no máximo 5 por avaliação. */
export const POSICOES_DE_FOTO = ['frente', 'direita', 'esquerda', 'costas', 'livre'] as const;

/** §9.1 (RN-333, RN-338): fase e método de uma avaliação; nulos no legado — leia pelos helpers de `ferramentas-avaliacao.ts`. */
export const FASES = ['adulto', 'idoso', 'gestante'] as const;
export const METODOS = ['nenhum', 'dobras', 'bioimpedancia', 'weltman'] as const;
export type Fase = (typeof FASES)[number];
export type MetodoComposicao = (typeof METODOS)[number];

export const MSG_ANTROPO = {
  data: 'Informe a data da avaliação',
  futuro: 'A data não pode ser no futuro',
  antesDoNascimento: 'A data não pode ser anterior à data de nascimento',
  peso: 'Peso deve estar entre 1 e 400 kg',
  altura: 'Altura deve estar entre 30 e 250 cm',
  circunferencia: 'Circunferência deve estar entre 5 e 300 cm',
  dobra: 'Dobra deve estar entre 1 e 100 mm',
  dobrasFaltando: (n: number) => `Preencha as ${n} dobras para calcular o % de gordura`,
  // Plano 21 (spec §6.2): os textos novos têm ponto final; rótulos e erros de faixa ficam como a spec escreve
  metodoLegenda: 'Método',
  metodos: { nenhum: 'Nenhum', dobras: 'Dobras cutâneas', bioimpedancia: 'Bioimpedância', weltman: 'Weltman (circunferências)' } satisfies Record<MetodoComposicao, string>,
  metodoUnico: 'Use um método por avaliação. Os resultados de métodos diferentes não se comparam.',
  trocaDeMetodo: (metodo: string) => `Ao salvar, os dados de ${metodo} desta avaliação serão descartados.`,
  usadaNoProtocolo: 'usada neste protocolo',
  conversao: 'Densidade convertida em % de gordura pela equação de Siri (1961).',
  foraDaPopulacao: (populacao: string) => `Fora da população em que a fórmula foi criada (${populacao}).`,
  fonteNaoRevisada: (fonte: string) => `Fonte: ${fonte}, sem revisão por pares.`,
  protocoloIndisponivel: 'Protocolo indisponível.',
  gestanteSemDobras: 'Na gestação, o sistema não calcula o % de gordura por dobras nem pelo Weltman: os protocolos não foram criados com gestantes.',
  biaGestante: 'Confira no manual do equipamento se ele pode ser usado na gestação.',
  weltmanAbdome1: 'Abdome 1 (entre o apêndice xifoide e a cicatriz umbilical)',
  weltmanAbdome2: 'Abdome 2 (na altura da cicatriz umbilical)',
  weltmanAjuda: 'O protocolo usa a média das duas medidas. Ele foi criado com adultos com obesidade.',
  weltmanFaixa: 'Circunferência deve estar entre 30 e 250 cm',
  massaGorda: 'Massa gorda',
  massaOssea: 'Massa óssea',
  massaResidual: 'Massa residual',
  massaMuscular: 'Massa muscular',
  fonteMassaOssea: 'Von Döbeln, modificada por Rocha (1975)',
  fonteMassaResidual: 'Würch (1974)',
  faltamDiametros: 'Para calcular as massas óssea, residual e muscular, informe os diâmetros do punho e do fêmur.',
} as const;

/**
 * Plano 21 (spec §9.3, RN-342, AF-D57): as 20 colunas clínicas de `anthropometry` que a versão guarda (o OLD, em
 * `anthropometry_versoes.dados`). `coluna` = nome no banco (o gatilho e as chaves de `dados`); `campo` = chave do Drizzle
 * (a linha travada pelo serviço). São todas as colunas menos as fixas (`id`, `tenant_id`, `patient_id`, `consultation_id`,
 * `created_at`) e as técnicas (`updated_at`, `imc`, gerada) — teste em `src/db/avaliacao-fisica-schema.test.ts`. O gatilho
 * `anthropometry_colunas_fixas` detecta a mudança por diferença, não por esta lista: coluna nova fora daqui também exige versão.
 */
export const COLUNAS_DA_VERSAO: readonly { coluna: string; campo: string }[] = [
  { coluna: 'data', campo: 'data' },
  { coluna: 'peso_kg', campo: 'pesoKg' },
  { coluna: 'altura_cm', campo: 'alturaCm' },
  { coluna: 'circunferencias', campo: 'circunferencias' },
  { coluna: 'dobras_mm', campo: 'dobrasMm' },
  { coluna: 'protocolo', campo: 'protocolo' },
  { coluna: 'densidade', campo: 'densidade' },
  { coluna: 'perc_gordura', campo: 'percGordura' },
  { coluna: 'metodo_composicao', campo: 'metodoComposicao' },
  { coluna: 'fase', campo: 'fase' },
  { coluna: 'idade_gestacional_dias', campo: 'idadeGestacionalDias' },
  { coluna: 'peso_pre_gestacional_kg', campo: 'pesoPreGestacionalKg' },
  { coluna: 'diametros_cm', campo: 'diametrosCm' },
  { coluna: 'bioimpedancia', campo: 'bioimpedancia' },
  { coluna: 'weltman_cm', campo: 'weltmanCm' },
  { coluna: 'altura_joelho_cm', campo: 'alturaJoelhoCm' },
  { coluna: 'altura_estimada', campo: 'alturaEstimada' },
  { coluna: 'peso_estimado', campo: 'pesoEstimado' },
  { coluna: 'observacao', campo: 'observacao' },
  { coluna: 'versao_formulas', campo: 'versaoFormulas' },
];
