/**
 * PF-B1/F8: constantes sem nenhum import, para o formulário `'use client'` da antropometria
 * importá-las sem puxar `antropometria.ts` (pg, env, auditoria) para o navegador.
 */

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

/**
 * Plano 21B (spec §4.3, §9.2, RN-646): os 14 ids que a IA pode transcrever do relatório da balança (`peso_kg` é a coluna;
 * `perc_gordura` é coluna e chave; o resto, chaves de `bioimpedancia`; `equipamento` é texto). Igual à lista do CHECK
 * `anthropometry_bia_ia_campos` (teste em `src/db/leitura-bia-schema.test.ts`) e contida em `CAMPOS_BIA` + `peso_kg`.
 * `jejum` nunca vem da IA. Sem import: a tela e o servidor podem ler.
 */
export const CAMPOS_LIDOS_PELA_IA = [
  'perc_gordura', 'massa_gorda_kg', 'perc_massa_magra', 'massa_magra_kg', 'perc_agua', 'agua_kg',
  'peso_osseo_kg', 'peso_residual_kg', 'peso_muscular_kg', 'gordura_visceral_nivel', 'idade_metabolica',
  'perc_musculo_esqueletico', 'equipamento', 'peso_kg',
] as const;
export type CampoLidoPelaIa = (typeof CAMPOS_LIDOS_PELA_IA)[number];

/**
 * Plano 21B (RN-663): a leitura do relatório da balança pela IA. Ligada no PR 4 (`liberada: true`, decisão do dono em 10/12/2026; a volta atrás é `false` e novo deploy). Lida SÓ
 * por `leituraBiaLiberada()` (`src/modules/ia/bioimpedancia/liberacao.ts`), na hora da chamada; nunca desestruturada no
 * carregamento do módulo (o `test/liberar-bia.ts` a liga e restaura) nem importada por arquivo `'use client'` (LB-D39).
 */
export const LEITURA_BIOIMPEDANCIA: { liberada: boolean } = { liberada: true };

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
  // Plano 21 (T3, spec §6.2): o resto dos textos da avaliação. Rótulos de grupo, circunferência, dobra, protocolo e campo da
  // bioimpedância ficam nas listas (GRUPOS_DE_CIRCUNFERENCIA, DOBRAS, PROTOCOLOS, CAMPOS_BIA), não aqui.
  // Estimativa não é conduta (C-333, RN-339): nenhum texto com "diagnóstico", "peso ideal", "recomendado", "meta", "use só"
  // nem "risco aumentado" sozinho (teste em textos-avaliacao.test.ts).
  secoes: {
    medidasBasicas: 'Medidas básicas',
    fase: 'Fase da vida',
    circunferencias: 'Circunferências',
    diametros: 'Diâmetros ósseos',
    composicao: 'Composição corporal',
    ferramentas: 'Ferramentas',
    observacao: 'Observação',
  },
  irPara: (grupo: string) => `Ir para ${grupo}`,
  lados: { d: 'Direito', e: 'Esquerdo' } satisfies Record<Lado, string>,
  // Legado (RN-331)
  legadoSemLado: (rotulo: string) => `${rotulo} (medida antiga, sem lado)`,
  legadoLegenda: (rotulo: string, sucessora: string) => `Medida antiga sem lado: ${rotulo}. Ela passa a ${sucessora}. Lado:`,
  legadoNaoSei: 'Não sei (manter como medida antiga)',
  legadoLadoOcupado: (lado: string, medida: string) => `O lado ${lado} já tem ${medida}. Apague um dos valores.`,
  // Diâmetros e joelho (RN-332)
  diametroPunho: 'Diâmetro do punho',
  diametroFemur: 'Diâmetro do fêmur',
  alturaJoelho: 'Altura do joelho',
  diametroFaixa: 'Diâmetro deve estar entre 3 e 20 cm',
  alturaJoelhoFaixa: 'Altura do joelho deve estar entre 30 e 70 cm',
  // Bioimpedância (RN-335; rótulos dos campos em CAMPOS_BIA)
  jejum: { sim: 'Sim', nao: 'Não', naoInformado: 'Não informado' },
  doEquipamento: (equipamento: string) => `Informado pelo equipamento ${equipamento}`,
  informeEquipamento: 'Informe o equipamento.',
  percentualFaixa: 'Percentual deve estar entre 0 e 100',
  massaAcimaDoPeso: 'A massa não pode passar do peso da avaliação.',
  nivelFaixa: 'Nível deve estar entre 1 e 59',
  idadeMetabolicaFaixa: 'Idade metabólica deve estar entre 10 e 120 anos',
  somaDasMassas: (soma: string, peso: string) => `A soma da massa gorda e da massa magra (${soma} kg) difere do peso (${peso} kg) em mais de 1 kg. Confira os valores.`,
  // Laudo do equipamento (RN-347)
  anexarLaudo: 'Anexar laudo do equipamento',
  laudoAjuda: 'PDF, JPEG ou PNG. Envie só o relatório do equipamento, sem fotos do paciente.',
  laudo: 'Laudo do equipamento',
  laudoDuplicado: 'Esta avaliação já tem um laudo do equipamento. Exclua o laudo antes de anexar outro.',
  // Classificação do IMC (RN-339; cortes em ferramentas-avaliacao.ts, a conferir na P-08)
  imcAdulto: (faixa: string) => `Classificação segundo a OMS (2000): ${faixa}`,
  imcIdoso: (faixa: string) => `Classificação segundo Lipschitz (1994), usada para pessoas com 60 anos ou mais: ${faixa}`,
  faixasImc: {
    baixoPeso: 'Baixo peso',
    eutrofia: 'Eutrofia',
    sobrepeso: 'Sobrepeso',
    obesidade1: 'Obesidade grau I',
    obesidade2: 'Obesidade grau II',
    obesidade3: 'Obesidade grau III',
  },
  // RCQ: nunca "risco aumentado" sozinho, sempre o ponto de corte da referência
  rcq: (valor: string, sexo: 'mulheres' | 'homens', corte: string, posicao: 'acima do' | 'abaixo do' | 'no') =>
    `Relação cintura/quadril: ${valor}. Ponto de corte da OMS (2008) para ${sexo}: ${corte}. O valor está ${posicao} ponto de corte.`,
  rcqFaltando: 'Para a relação cintura/quadril, informe a cintura e o quadril.',
  // Faixa de peso (AF-D11: nunca "peso ideal")
  faixaDePeso: (de: string, ate: string, imcDe: string, imcAte: string, referencia: string) => `Faixa de peso pelo IMC: de ${de} a ${ate} kg (IMC de ${imcDe} a ${imcAte}, ${referencia})`,
  superficieCorporal: (m2: string) => `Superfície corporal: ${m2} m² (Mosteller, 1987)`,
  // Estimativas (RN-340). avisoChumlea na forma factual, sem imperativo: a RN-339 prevalece sobre o texto literal da US-335
  // ("Use só quando não for possível medir."), decisão do controlador em 17/11/2026; emenda da spec no fechamento do plano
  estimarAltura: 'Estimar altura',
  estimarPeso: 'Estimar peso',
  // a população vem de POPULACAO_CHUMLEA (ferramentas-avaliacao.ts): a altura e o peso foram criados com amostras diferentes
  avisoChumlea: (ano: number | string, populacao: string) => `Estimativa de Chumlea (${ano}), criada com ${populacao}, para quando não for possível medir.`,
  usarValorEstimado: 'Usar valor estimado',
  estimado: '(estimado)',
  informeMedidaDoLado: (medida: string, lado: string) => `Informe ${medida} do lado ${lado}.`,
  // o campo "Altura do joelho" da avaliação não tem lado (RN-332)
  informeAlturaDoJoelho: 'Informe a altura do joelho.',
  // Fase (RN-341)
  faseLegenda: 'Fase da vida',
  fases: { adulto: 'Adulto', idoso: 'Idoso', gestante: 'Gestante' } satisfies Record<Fase, string>,
  gestanteSemSexo: 'Para escolher Gestante, preencha o sexo no cadastro do paciente.',
  semCadastro: 'Para calcular, preencha o sexo e a data de nascimento no cadastro do paciente.',
  idadeGestacional: 'Idade gestacional',
  semanas: 'semanas',
  dias: 'dias',
  calcularPelaDum: 'Calcular pela data da última menstruação',
  dum: 'Data da última menstruação (não é gravada)',
  pesoPreGestacional: 'Peso antes da gestação (kg)',
  informeIdadeGestacional: 'Informe a idade gestacional.',
  idadeGestacionalFaixa: 'Idade gestacional deve estar entre 1 semana e 42 semanas e 6 dias',
  informePesoPreGestacional: 'Informe o peso antes da gestação.',
  pesoPreGestacionalFaixa: 'Peso deve estar entre 30 e 300 kg',
  // Gestação (detalhe). As faixas de ganho são as de Surita et al. (2023), não as curvas de Kac et al. (2021), que não são
  // recomendação de ganho (revisão de normas, N-01; emenda da spec no fechamento). O "adotada pelo Ministério da Saúde" só
  // com o documento do MS validado na P-08
  imcPreGestacional: (imc: string, faixa: string) => `IMC antes da gestação: ${imc}. Classificação segundo a OMS (2000): ${faixa}`,
  ganhoAteAgora: (ganho: string) => `Ganho até agora: ${ganho} kg`,
  faixaDeGanho: (de: string, ate: string) => `Faixa de ganho total na gestação segundo Surita et al. (2023): de ${de} a ${ate} kg`,
  imcGestante: 'O IMC atual não é classificado na gestação.',
  // Observação (RN-344)
  observacaoRotulo: 'Observação (opcional)',
  observacaoAjuda: 'Não escreva aqui o que já está nos campos. Até 2.000 caracteres.',
  observacaoFaixa: 'A observação tem no máximo 2.000 caracteres.',
  // Lista
  colunas: {
    data: 'Data',
    fase: 'Fase',
    peso: 'Peso',
    altura: 'Altura',
    imc: 'IMC',
    percGordura: '% de gordura',
    metodo: 'Método',
    fotos: 'Fotos',
    acoes: 'Ações',
  },
  abrir: 'Abrir',
  excluir: 'Excluir',
  abrirAvaliacao: (data: string) => `Abrir a avaliação de ${data}`,
  excluirAvaliacaoDe: (data: string) => `Excluir a avaliação de ${data}`,
  // Detalhe
  editar: 'Editar',
  versoesAnteriores: 'Versões anteriores',
  excluirAvaliacao: 'Excluir avaliação',
  voltar: 'Voltar para Antropometria',
  tituloMedidas: 'Medidas',
  tituloComposicao: 'Composição corporal',
  tituloFerramentas: 'Ferramentas',
  tituloFotosEAnexos: 'Fotos e anexos',
  tituloObservacao: 'Observação',
  // Edição (RN-342)
  justificativaRotulo: 'Justificativa da alteração',
  justificativaAjuda: 'Fica nas versões anteriores. Só a equipe vê.',
  salvarAlteracoes: 'Salvar alterações',
  alterada: 'Avaliação alterada. A versão anterior foi guardada.',
  recalculado: (versao: number | string) => `O % de gordura foi recalculado com a versão ${versao} das fórmulas.`,
  justificativaFaixa: 'Informe por que a avaliação foi alterada (de 5 a 500 caracteres).',
  nadaAlterado: 'Nada foi alterado.',
  alteradaPorOutro: 'Esta avaliação foi alterada por outra pessoa ou em outra aba. Abra de novo para ver a versão atual.',
  // Versões anteriores (RN-343)
  versaoLinha: (versao: number | string, quando: string, quem: string) => `Versão ${versao} · ${quando} · ${quem}`,
  justificativa: (texto: string) => `Justificativa: ${texto}`,
  mudanca: (campo: string, antes: string, depois: string) => `${campo}: ${antes} → ${depois}`,
  semVersoes: 'Esta avaliação ainda não foi alterada.',
  // Fotos e anexos (RN-347 a RN-350)
  incluirFoto: 'Incluir foto',
  incluirAnexo: 'Incluir anexo',
  posicaoLegenda: 'Posição',
  posicoes: { frente: 'Frente', direita: 'Lado direito', esquerda: 'Lado esquerdo', costas: 'Costas', livre: 'Livre' } satisfies Record<(typeof POSICOES_DE_FOTO)[number], string>,
  concordancia: 'O paciente concordou com as fotos desta avaliação.',
  enquadre: 'Enquadre só o corpo. Evite o rosto, salvo se for necessário para a avaliação.',
  linhaFoto: (posicao: string, tamanho: string, data: string) => `Foto — ${posicao} · ${tamanho} · incluída em ${data}`,
  linhaAnexo: (tipo: 'PDF' | 'JPEG' | 'PNG', tamanho: string, data: string) => `Anexo · ${tipo} · ${tamanho} · incluído em ${data}`,
  linhaLaudo: (tipo: string, tamanho: string, data: string) => `Laudo do equipamento · ${tipo} · ${tamanho} · incluído em ${data}`,
  verFotos: 'Ver fotos',
  totalArquivos: (total: string) => `Total: ${total} de 8 MB`,
  semArquivos: 'Nenhuma foto ou anexo.',
  fotoIncluida: 'Foto incluída.',
  anexoIncluido: 'Anexo incluído.',
  laudoAnexado: 'Laudo anexado.',
  fotoExcluida: 'Foto excluída.',
  anexoExcluido: 'Anexo excluído.',
  avaliacaoExcluida: 'Avaliação excluída.',
  confirmeConcordancia: 'Confirme que o paciente concordou com as fotos.',
  escolhaPosicao: 'Escolha a posição da foto.',
  posicaoOcupada: 'Esta avaliação já tem uma foto nesta posição. Exclua a foto antes de incluir outra.',
  fotoTipo: 'Envie uma foto em JPEG ou PNG.',
  anexoTipo: 'Envie o anexo em PDF, JPEG ou PNG.',
  anexosNoMaximo: 'Esta avaliação já tem 5 anexos.',
  passariaDe8Mb: 'Os arquivos desta avaliação passariam de 8 MB. Exclua um arquivo ou envie um menor.',
  passaDe15Mb: 'O arquivo passa de 15 MB.',
  imagemIlegivel: 'Não foi possível ler a imagem. Envie outra foto.',
  confirmarExcluirFoto: 'Excluir esta foto? Não é possível desfazer.',
  confirmarExcluirAnexo: 'Excluir este anexo? Não é possível desfazer.',
  confirmarExcluirAvaliacao: 'Excluir esta avaliação? As fotos e os anexos dela também serão excluídos. Não é possível desfazer.',
  // Comparar fotos (US-339)
  compararFotos: 'Comparar fotos',
  primeiraAvaliacao: 'Primeira avaliação',
  segundaAvaliacao: 'Segunda avaliação',
  comparar: 'Comparar',
  soNaTela: 'As fotos aparecem só nesta tela. O sistema não oferece download, impressão nem compartilhamento da comparação.',
  naoImprime: 'As fotos não são impressas por esta tela.',
  expira: 'As imagens expiram depois de 5 minutos. Recarregue a página para vê-las de novo.',
  opcaoComparar: (data: string, fase: string, metodo: string) => `${data} · ${fase} · ${metodo}`,
  duasDiferentes: 'Escolha duas avaliações diferentes.',
  semFotosNaPosicao: 'Nenhuma avaliação com fotos nesta posição.',
  // Evolução (RN-355; os grupos de séries são os de `secoes`)
  seriesLegenda: 'Séries',
  seriesDeGordura: { dobras: '% de gordura — dobras', bioimpedancia: '% de gordura — bioimpedância', weltman: '% de gordura — Weltman' },
  faseFiltro: 'Fase',
  todas: 'Todas',
  fasesDiferentes: 'Fases diferentes',
  marcas: { gestante: 'Gestante', estimado: 'estimado' },
  colunaObservacao: 'Observação',
  semAvaliacaoDaFase: 'Nenhuma avaliação desta fase.',
  serieComUmRegistro: 'Esta série tem só um registro.',
  // Plano 21 (T4): textos do serviço sem modelo na §6.2 — o erro de campo forjado (chave fora da lista, NUL, valor fora das
  // opções; o mesmo texto dos outros módulos) e os nomes de campo de "Versões anteriores" que a §6.2 não traz
  formulario: 'Formulário inválido.',
  camposDaVersao: { protocolo: 'Protocolo', densidade: 'Densidade', pesoEstimado: 'Peso estimado', alturaEstimada: 'Altura estimada', versaoFormulas: 'Versão das fórmulas' },
  // Plano 21 (T5): textos das telas sem modelo na §6.2 — os rótulos de hoje do formulário (os E2E os usam), os títulos das
  // subrotas (§4.1), as prévias e o que o detalhe e as versões precisam. Rascunho para o revisor-interface e a Debby (AF-P5)
  tela: {
    novaAvaliacao: 'Nova avaliação',
    avaliacoes: 'Avaliações',
    semAvaliacoes: 'Nenhuma avaliação registrada.',
    legendaDaLista: 'Avaliações antropométricas, da mais recente para a mais antiga',
    dataDaAvaliacao: 'Data da avaliação',
    pesoKg: 'Peso (kg)',
    alturaCm: 'Altura (cm)',
    emCm: 'Valores em centímetros.',
    emMm: 'Valores em milímetros.',
    imc: (valor: string) => `IMC: ${valor}`,
    imcFaltando: 'IMC: informe peso e altura',
    percGordura: (valor: string) => `% de gordura: ${valor}`,
    percGorduraSemMedidas: '% de gordura: informe peso e altura',
    protocolo: 'Protocolo',
    dobras: 'Dobras cutâneas (mm)',
    atalhos: 'Atalhos das circunferências',
    abrirPerfil: 'Abrir o Perfil do paciente',
    ligadaAoAtendimento: 'Esta avaliação fica ligada ao atendimento.',
    salvarAvaliacao: 'Salvar avaliação',
    salva: 'Avaliação salva.',
    tituloDetalhe: (data: string) => `Avaliação de ${data}`,
    tituloEdicao: (data: string) => `Editar a avaliação de ${data}`,
    tituloVersoes: (data: string) => `Versões anteriores da avaliação de ${data}`,
    metodoCurto: { dobras: 'dobras', bioimpedancia: 'bioimpedância', weltman: 'Weltman' },
    comMetodo: (valor: string, metodo: string) => `${valor} (${metodo})`,
    semFerramentas: 'Nenhuma ferramenta disponível.',
    alturaEstimada: (valor: string) => `Altura estimada: ${valor} cm`,
    pesoEstimado: (valor: string) => `Peso estimado: ${valor} kg`,
    medidasDoPeso: 'Medidas do lado esquerdo para estimar o peso',
    medida: 'Medida',
    semCircunferencias: 'Nenhuma circunferência registrada.',
    densidade: (valor: string) => `Densidade: ${valor}`,
    // singular e plural; "e 0 dias" não aparece (revisão da T4)
    idadeGestacionalValor: (semanas: number, dias: number) => `${semanas} ${semanas === 1 ? 'semana' : 'semanas'}${dias === 0 ? '' : ` e ${dias} ${dias === 1 ? 'dia' : 'dias'}`}`,
    antes: 'Antes',
    depois: 'Depois',
  },
  // Plano 21 (T6): textos das fotos e anexos sem modelo na §6.2 — título e `alt` das fotos (§7), o seletor de posição, o
  // envio, a recusa do semáforo (RNF-335), os nomes acessíveis de cada linha e a coluna "Fotos". Rascunho para o
  // revisor-interface e a Debby (AF-P5)
  arquivos: {
    tituloFotos: (data: string) => `Fotos da avaliação de ${data}`,
    altFoto: (posicao: string, data: string) => `Foto de ${posicao}, avaliação de ${data}`,
    legendaFoto: (data: string, fase: string) => `${data} · ${fase}`,
    jaTemFoto: (posicao: string) => `${posicao} (já tem foto)`,
    arquivoFoto: 'Foto (JPEG ou PNG)',
    arquivoAnexo: 'Arquivo (PDF, JPEG ou PNG)',
    enviar: 'Enviar',
    enviando: 'Enviando…',
    cancelar: 'Cancelar',
    muitosEnvios: 'Muitos envios ao mesmo tempo. Tente de novo em instantes.',
    falhaNoEnvio: 'Não foi possível enviar o arquivo. Tente de novo.',
    escolhaArquivo: 'Escolha o arquivo.',
    naoEncontrada: 'Avaliação não encontrada.',
    voltarParaAvaliacao: 'Voltar para a avaliação',
    voltarParaEvolucao: 'Voltar para a Evolução',
    semFotos: 'Nenhuma foto nesta avaliação.',
    semFotoNaPosicao: 'Sem foto nesta posição.',
    abrirAnexo: (n: number) => `Abrir o anexo ${n}`,
    excluirAnexo: (n: number) => `Excluir o anexo ${n}`,
    abrirLaudo: 'Abrir o laudo do equipamento',
    excluirLaudo: 'Excluir o laudo do equipamento',
    excluirFoto: (posicao: string) => `Excluir a foto de ${posicao}`,
    contagem: (fotos: number, anexos: number) =>
      [fotos ? `${fotos} ${fotos === 1 ? 'foto' : 'fotos'}` : '', anexos ? `${anexos} ${anexos === 1 ? 'anexo' : 'anexos'}` : ''].filter(Boolean).join(', ') || '—',
  },
  // Plano 21 (T7): textos da Evolução sem modelo na §6.2 — a coluna "Fase" da tabela "Primeira e última" (com a primeira
  // e a última em fases diferentes, as duas) e o botão do filtro "Fase" (formulário GET, funciona sem JavaScript).
  // Rascunho para o revisor-interface e a Debby (AF-P5)
  evolucao: {
    fasesDaLinha: (primeira: string, ultima: string) => (primeira === ultima ? primeira : `${primeira} e ${ultima}`),
    filtrar: 'Filtrar',
    // nenhuma série com 2 registros no filtro (ou séries que não se repetem): no lugar da tabela vazia (revisão da T7)
    semDiferenca: 'Nenhuma medida tem dois registros para comparar.',
  },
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
  // Plano 21B (RN-651): a origem por valor da IA vai à versão (a versão guarda a de antes); quem conferiu não (LB-D10)
  { coluna: 'bia_ia_tarefa_id', campo: 'biaIaTarefaId' },
  { coluna: 'bia_ia_campos', campo: 'biaIaCampos' },
  { coluna: 'bia_ia_conferido_em', campo: 'biaIaConferidoEm' },
];

/**
 * Plano 21B (spec §6.2): os textos da leitura do relatório da balança, **exatos** da spec. Sem import (o formulário
 * `'use client'` os lê). Nenhum texto contém diagnóstico, recomendação, meta nem ordem de conduta (RN-646, RN-647). Os
 * textos de falha da tarefa estão em `MSG_FALHA_BIA` (`src/modules/ia/constantes.ts`).
 */
export const MSG_LEITURA_BIA = {
  titulo: 'Ler o relatório da balança com IA',
  explicacao: 'Envie o relatório da balança de bioimpedância e a IA sugere os valores desta seção. Você confere cada valor antes de salvar. Nenhum valor entra no prontuário até você salvar a avaliação.',
  campoArquivo: 'Relatório da balança',
  ajudaArquivo: 'PDF de até 2 páginas, JPEG ou PNG. Fotografe só o relatório, sem o paciente e sem outros papéis.',
  avisoEnvio: 'O relatório vai à IA com o que estiver impresso nele, como nome e data de nascimento. Se puder, envie só a página dos resultados.',
  confiraPaciente: (nome: string) => `Confira se este é o relatório de ${nome}.`,
  altPrevia: 'Prévia do arquivo escolhido',
  previaPdf: (tamanho: string) => `PDF escolhido · ${tamanho}`,
  semArquivo: 'Escolha o arquivo.',
  muitosEnvios: 'Muitos envios ao mesmo tempo. Tente de novo em instantes.',
  falhaNoEnvio: 'Não foi possível enviar o arquivo. Tente de novo.',
  semEspaco: 'Espaço de armazenamento esgotado. Fale com o suporte.',
  menorDeIdade: 'A leitura do relatório pela IA é só para pacientes com 18 anos ou mais. Você pode digitar os valores.',
  enviar: 'Enviar e ler com IA',
  enviando: 'Enviando o relatório…',
  lendo: 'Lendo o relatório… isso leva até 1 minuto.',
  demorando: 'Está demorando mais que o normal. Você pode continuar preenchendo; a leitura continua.',
  prontaAnuncio: 'Leitura concluída. Toque em "Ver valores lidos" para conferir.',
  verValores: 'Ver valores lidos',
  pendente: (data: string, situacao: string) => `Há um relatório importado em ${data}. ${situacao}`,
  situacaoPendente: {
    andamento: 'Leitura em andamento.',
    pronta: 'Valores lidos aguardando conferência.',
    falhou: 'A leitura não deu certo.',
    descartada: 'Sugestão descartada.',
    expirada: 'Sugestão vencida.',
    cancelada: 'Leitura cancelada.',
  },
  retomar: 'Retomar',
  jaPendente: 'Este paciente já tem um relatório importado aguardando. Abra-o em "Retomar" ou remova-o antes de importar outro.',
  faixa: 'Sugestão gerada por inteligência artificial. Ela pode errar: confira cada valor com o relatório do equipamento antes de salvar. A responsabilidade pelas informações do prontuário é da nutricionista.',
  abrirRelatorio: 'Abrir o relatório',
  altRelatorio: 'Relatório da balança importado',
  legendaTabela: 'Valores lidos do relatório',
  colunas: ['Usar', 'Campo', 'Valor sugerido', 'Como está no relatório', 'Página'],
  naoLido: 'A IA lê só os campos desta seção. Classificações, faixas, metas e recomendações impressas pelo equipamento não são lidas.',
  naoEncontrado: 'Não encontrado no relatório',
  // m4: a faixa do campo aparece junto ("Fora da faixa aceita neste campo (1 a 59): …")
  foraDaFaixa: (faixa: string) => `Fora da faixa aceita neste campo (${faixa}): confira e digite o valor.`,
  unidadeDiferente: (u: string) => `Unidade diferente de ${u}: digite o valor.`,
  ambiguo: 'O ponto ou a vírgula pode ser de milhar ou decimal. Confira no relatório e digite o valor no campo do formulário.',
  naoNumerico: 'Valor não numérico. Digite o valor no campo do formulário.',
  massaAcimaDoPeso: 'Esta massa passa do peso informado na avaliação: confira.',
  equipamentoLido: (t: string) => `Equipamento no relatório: ${t}`,
  usarEquipamento: 'Usar no campo Equipamento',
  pesoLido: (p: string) => `Peso no relatório: ${p} kg`,
  usarPeso: 'Usar no campo Peso',
  dataLida: (d: string) => `A data da medição no relatório é ${d}.`,
  usarData: 'Usar esta data na avaliação',
  preencher: 'Preencher os campos marcados',
  preenchidoPelaIa: 'Preenchido pela sugestão da IA',
  preenchidos: (n: number) => (n === 1 ? '1 campo preenchido. Confira e salve a avaliação.' : `${n} campos preenchidos. Confira e salve a avaliação.`),
  nadaMarcado: 'Marque ao menos um valor para preencher.',
  descartar: 'Descartar a sugestão',
  confirmarDescartar: 'Descartar a sugestão da IA? Os valores lidos somem desta tela, e os campos preenchidos por ela que você não editou são limpos. O relatório continua e será anexado quando você salvar.',
  descartada: 'Sugestão descartada. O relatório será anexado a esta avaliação quando você salvar.',
  valoresIaLimpos: 'Os valores preenchidos pela IA foram limpos.',
  lerDeNovo: 'Ler de novo com IA',
  novaCota: 'Esta nova leitura conta de novo no limite de uso da IA.',
  expirada: 'A sugestão da IA venceu (7 dias).',
  cancelada: 'A leitura pela IA foi cancelada.',
  canceladaAoSalvar: 'A leitura pela IA foi cancelada porque a avaliação foi salva.',
  anexarMesmoAssim: 'Anexar este arquivo como laudo do equipamento',
  relatorioIndisponivelPainel: 'Este relatório não está mais disponível. Ele foi salvo com uma avaliação ou removido.',
  mostrarRelatorio: 'Mostrar o relatório',
  abrirRelatorioOutraAba: 'Abrir o relatório (abre em outra aba)',
  anexoAoSalvar: 'O relatório será anexado a esta avaliação como "Laudo do equipamento" quando você salvar.',
  remover: 'Remover o relatório',
  confirmarRemover: 'Remover o relatório importado? A sugestão da IA também é descartada, e os campos preenchidos por ela que você não editou são limpos.',
  removido: 'Relatório removido.',
  tentarDeNovo: 'Tentar de novo',
  salvoComRelatorio: 'O relatório foi anexado como "Laudo do equipamento".',
  relatorioIndisponivel: 'Este relatório não está mais disponível. A avaliação foi salva sem ele.',
  autorizacaoRetiradaAoSalvar: 'A autorização do paciente para o uso de IA não está em vigor. Os valores preenchidos pela IA foram limpos: digite-os a partir do relatório.',
  sugestaoIndisponivelAoSalvar: 'A sugestão da IA não vale mais (venceu, foi descartada ou já foi usada em outra aba). Os valores preenchidos pela IA foram limpos: digite-os a partir do relatório.',
  semUsoBia: 'Este paciente ainda não autorizou a leitura do relatório da balança pela IA. Peça a autorização atual (Privacidade > Uso de IA). Você pode digitar os valores.',
  aditivoBia: 'Para ler o relatório da balança com IA, aceite a versão atual do aditivo de inteligência artificial em Configurações > Inteligência artificial.',
  abrirConfiguracoesIa: 'Abrir Configurações > Inteligência artificial',
  tipoInvalido: 'Envie o relatório em PDF, JPEG ou PNG.',
  grandeDemais: 'O relatório passa de 8 MB depois de preparado. Envie um arquivo menor.',
  entradaGrande: 'O arquivo passa de 15 MB.',
  marcaOrigem: (data: string) => `IA · conferido em ${data}`,
  notaOrigem: 'Valores marcados com "IA" foram lidos do relatório do equipamento com inteligência artificial e conferidos pela nutricionista antes de salvar.',
  ajudaEdicao: 'Ao mudar um valor lido com IA, a marca "IA" sai desse valor.',
  origemNaVersao: 'Origem dos valores',
} as const;
