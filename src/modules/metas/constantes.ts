import { sql, type SQL } from 'drizzle-orm';
import type { CategoriaMeta, LembreteSugerido, SituacaoMeta } from '@/db/schema/questionarios-metas';
import { somarDias } from '@/modules/pacientes/datas';

/**
 * Plano 27 (spec §6.2, US-527 a US-529, RN-545 a RN-549): textos, listas e regras puras das metas, e o filtro da meta
 * visível no app (`META_VISIVEL`). Sem import de servidor (o formulário do modelo e o card do portal são componentes
 * cliente): o `import type` some na compilação, `datas.ts` é puro e o `sql` do drizzle-orm é só o montador de SQL, sem banco.
 * O título da meta nunca entra num texto daqui que sai do app (RN-551).
 */

/** US-527: as categorias, na ordem da lista do formulário. `satisfies`: as chaves são exatamente as do CHECK do banco. */
export const ROTULO_CATEGORIA = {
  agua: 'Água',
  alimentacao: 'Alimentação',
  atividade: 'Atividade física',
  sono: 'Sono',
  habitos: 'Hábitos',
  outra: 'Outra',
} as const satisfies Record<CategoriaMeta, string>;
export const CATEGORIAS_META = Object.keys(ROTULO_CATEGORIA) as CategoriaMeta[];

/** US-527 "Sugerir lembrete": os tipos do Plano 17; "Nenhum" é o valor vazio do formulário (`lembrete_sugerido` nulo). */
export const ROTULO_LEMBRETE = {
  agua: 'Água',
  refeicoes: 'Refeições',
  suplemento: 'Suplemento',
  livre: 'Lembrete livre',
} as const satisfies Record<LembreteSugerido, string>;
export const LEMBRETES_SUGERIDOS = Object.keys(ROTULO_LEMBRETE) as LembreteSugerido[];

/** US-527: os limites do CHECK (`char_length`, em caracteres). */
export const TITULO_META = { min: 3, max: 80 } as const;
export const COMO_FAZER_MAX = 300;
/** US-528: até 8 metas vigentes por paciente; início de hoje a +30 dias; fim até 1 ano depois do início. */
export const LIMITE_METAS_ATIVAS = 8;
export const DIAS_INICIO_MAX = 30;
export const DIAS_FIM_MAX = 365;

const diasRegistrados = (n: number) => (n === 1 ? '1 dia registrado' : `${n} dias registrados`);
/** "Criar lembrete de {água | refeições | suplemento}"; o lembrete livre, só "Criar lembrete" (§6.2). */
const criarLembrete = (tipo: LembreteSugerido) =>
  tipo === 'agua' ? 'Criar lembrete de água' : tipo === 'refeicoes' ? 'Criar lembrete de refeições' : tipo === 'suplemento' ? 'Criar lembrete de suplemento' : 'Criar lembrete';

export const MSG_METAS = {
  // Configurações (§4.1, §6.2; QP-D63: o cartão só a partir do PR 3)
  configuracoes: { titulo: 'Modelos de metas', texto: 'Metas prontas para dar aos pacientes.' },
  // Biblioteca (US-527, RN-545)
  modelos: {
    titulo: 'Modelos de metas',
    novo: 'Novo modelo',
    incluirSugestoes: 'Incluir sugestões',
    dica: 'Sugestões gerais: ajuste cada meta ao paciente antes de atribuir.',
    salvo: 'Modelo salvo.',
    arquivado: 'Modelo arquivado.',
    vazio: 'Nenhum modelo de meta. Toque em Novo modelo ou em Incluir sugestões.',
    // derivado do vazio da §6.2: com tudo arquivado, "Incluir sugestões" já não existe (RN-545), e o texto não o cita
    vazioSemSugestoes: 'Nenhum modelo de meta. Toque em Novo modelo.',
    tituloRepetido: 'Já existe um modelo com este título.',
    // editor (rótulos da US-527)
    meta: 'Meta',
    comoFazer: 'Como fazer',
    categoria: 'Categoria',
    sugerirLembrete: 'Sugerir lembrete',
    nenhum: 'Nenhum',
    escolhaCategoria: 'Escolha a categoria',
    // sem texto na §6.2: o h1 é o nome do botão (como "Novo questionário"); o resto, no molde dos modelos de anamnese
    novoTitulo: 'Novo modelo',
    editarTitulo: 'Editar modelo',
    salvar: 'Salvar modelo',
    naoEncontrado: 'Modelo não encontrado.',
    // US-527 "Arquivar": a frase vem do cenário ("as metas já atribuídas não mudam"), como a do editor de questionário
    snapshot: 'As metas já dadas aos pacientes não mudam.',
    confirmarArquivar: 'Arquivar este modelo? As metas já dadas aos pacientes não mudam.',
    erros: {
      titulo: 'Escreva a meta (de 3 a 80 caracteres)',
      comoFazer: 'Use no máximo 300 caracteres',
      categoria: 'Escolha a categoria',
      lembrete: 'Escolha uma opção da lista',
    },
  },
  // Seção "Metas" da aba Plano alimentar (US-528, RN-546, RN-548, RN-549)
  painel: {
    titulo: 'Metas',
    nova: 'Nova meta',
    aPartirDeModelo: 'A partir de um modelo',
    adicionar: 'Adicionar meta',
    comecaEm: 'Começa em',
    terminaEm: 'Termina em',
    ativaDesde: (data: string) => `Ativa · desde ${data}`,
    alcancadaEm: (data: string) => `Alcançada em ${data}`,
    encerradaEm: (data: string) => `Encerrada em ${data}`,
    terminouEm: (data: string) => `Terminou em ${data}`,
    encerrar: 'Encerrar',
    opcoesEncerrar: { alcancada: 'Alcançada', encerrada: 'Encerrada sem alcançar' },
    confirmarEncerrar: 'Encerrar esta meta? Ela sai do app do paciente e não pode ser reaberta.',
    verRegistro: 'Ver registro',
    editar: 'Editar',
    criarLembrete,
    limite: 'Limite de 8 metas ativas. Encerre uma para incluir outra.',
    mostrarEncerradas: 'Mostrar metas encerradas',
    arquivado: 'Paciente arquivado: reative o cadastro para dar metas.',
    bloqueado: 'Paciente bloqueado: só consulta.',
    semApp: 'Este paciente não usa o app: ele não vê as metas nem pode registrar o dia.',
    adicionada: 'Meta adicionada.',
    salva: 'Meta salva.',
    encerrada: 'Meta encerrada.',
    vazio: 'Nenhuma meta.',
    erroInicio: (data: string) => `Escolha uma data de hoje até ${data}`,
    erroFim: 'A data final precisa ser depois do início (até 1 ano)',
    adesao: (cumpriu: number, registrados: number) => `Últimos 30 dias: cumpriu em ${cumpriu} de ${diasRegistrados(registrados)}`,
    semRegistro30: 'Nenhum registro nos últimos 30 dias.',
    // T7b, sem texto na §6.2 (derivados, registrados no relatório): o editor da meta, a faixa dos 7 dias e as recusas
    editarTitulo: 'Editar meta',
    salvar: 'Salvar meta',
    ultimos7: 'Últimos 7 dias',
    termina: (data: string) => `Termina em ${data}`,
    inicioFixo: 'O início não muda depois do primeiro registro.',
    escolhaOpcao: 'Escolha uma opção da lista',
  },
  // prontuario.pdf (RN-553: "Metas" com a lista e a adesão; derivados da §6.2)
  pdf: {
    secao: 'Metas',
    nenhuma: 'Nenhuma.',
    adesao: (cumpriu: number, registrados: number) => `Adesão: cumpriu em ${cumpriu} de ${diasRegistrados(registrados)}`,
    semRegistro: 'Nenhum registro.',
    registros: 'Registros',
  },
  // Detalhe da meta (`plano-alimentar/metas/[metaId]`): o <title> nunca leva o título da meta (RN-551)
  detalhe: { tituloDaPagina: 'Registro da meta', voltar: 'Voltar para Plano alimentar', subtitulo: 'Últimos 30 dias' },
  // Seção do Início da ficha (§4.6): rótulos genéricos, sem o título da meta
  inicio: { titulo: 'Metas', rotulo: 'Meta', situacoes: { ativa: 'Ativa', terminou: 'Terminou', alcancada: 'Alcançada', encerrada: 'Encerrada' } },
  // Portal (US-529)
  portal: {
    card: 'Metas de hoje',
    cumpri: 'Cumpri',
    naoCumpri: 'Não cumpri',
    registrado: (cumprida: boolean, quando: 'hoje' | 'ontem') => `Registrado: ${cumprida ? 'cumpriu' : 'não cumpriu'} ${quando}.`,
    verMinhas: 'Ver minhas metas',
    pagina: 'Minhas metas',
    hoje: 'Hoje',
    ontem: 'Ontem',
    dica: 'Você pode marcar hoje e ontem.',
    naoAtiva: 'Esta meta não está mais ativa.',
    falha: 'Não foi possível registrar. Confira a internet e tente de novo.',
    antesDoInicio: 'Antes do início',
    vazio: 'Nenhuma meta ativa no momento.',
    // T8, sem texto na §6.2 (derivado, registrado no relatório): o nome da lista dos 5 dias em leitura de "Minhas metas"
    anteriores: 'Dias anteriores',
    // T8d, sem texto na §6.2 (provisório, registrado no relatório): a tela ficou aberta na virada do dia (409 `dia_virou`)
    diaVirou: 'O dia virou. Confira as metas de hoje.',
  },
} as const;

/** O estado de um dia na faixa dos 7 dias e no registro de 30 dias (RN-548), sempre em texto (o ícone é só enfeite). */
export type EstadoDoDia = 'cumpriu' | 'nao_cumpriu' | 'sem_registro' | 'antes_do_inicio';
export const ROTULO_DIA: Record<EstadoDoDia, string> = {
  cumpriu: 'Cumpriu',
  nao_cumpriu: 'Não cumpriu',
  sem_registro: 'Sem registro',
  antes_do_inicio: 'Antes do início',
};

/**
 * T8d (revisão final do PR 3): a `key` das telas de registro do portal (o card de Hoje e "Minhas metas"), com o dia e os
 * valores que o servidor leu. O `router.refresh` da volta ao app (`AtualizarAoVoltar`) remonta a tela quando o servidor lê
 * outro dia ou outros registros — também com os mesmos valores num dia novo (a tela marcada no dia anterior ficaria com o
 * estado local velho: "Hoje" já marcado não enviaria nada). O toque não muda a chave (estado local, o foco fica no botão).
 */
export const chaveDoRegistro = (hoje: string, metas: readonly { id: string; hoje: boolean | null; ontem?: boolean | null }[]): string =>
  `${hoje}|${metas.map((m) => `${m.id}:${m.hoje}:${m.ontem ?? null}`).join(',')}`;

/**
 * RN-548: os `n` últimos dias até `hoje` (o dia no fuso do consultório, `hojeNoFuso`), do mais antigo ao de hoje, com o
 * estado de cada um. Dia antes do `inicio` é "Antes do início", nunca "Sem registro". Puro: as datas são 'AAAA-MM-DD'.
 */
export function diasDaMeta(hoje: string, n: number, inicio: string, registros: ReadonlyMap<string, boolean>): { dia: string; estado: EstadoDoDia }[] {
  return Array.from({ length: n }, (_, i) => {
    const dia = somarDias(hoje, i - (n - 1));
    const r = registros.get(dia);
    const estado: EstadoDoDia = dia < inicio ? 'antes_do_inicio' : r === undefined ? 'sem_registro' : r ? 'cumpriu' : 'nao_cumpriu';
    return { dia, estado };
  });
}

/**
 * QP-D55: meta **terminada** = `ativa` com `fim` antes de hoje (no fuso do consultório). Estado derivado na leitura, sem
 * gravação nem worker: não conta no limite de 8, não aparece no app e, no painel, é "Terminou em {data}".
 */
export const metaTerminada = (meta: { situacao: SituacaoMeta; fim: string | null }, hoje: string): boolean =>
  meta.situacao === 'ativa' && meta.fim !== null && meta.fim < hoje;

/**
 * RN-556, QP-D55: a meta que o app mostra — `ativa` e dentro do período hoje (`inicio <= hoje <= coalesce(fim, hoje)`).
 * O "hoje" é o do banco (`app_hoje_do_tenant()`, o mesmo `now()` que o gatilho `metas_registros_regras` usa, QP-D56), nunca
 * um dia calculado no TS. O mesmo filtro no card de Hoje (`metasDeHoje`), em `/p/metas` e no "No app" da seção do Início.
 */
export const META_VISIVEL = (): SQL =>
  sql`("metas_paciente"."situacao" = 'ativa' and "metas_paciente"."inicio" <= app_hoje_do_tenant() and ("metas_paciente"."fim" is null or "metas_paciente"."fim" >= app_hoje_do_tenant()))`;
