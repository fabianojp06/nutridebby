/**
 * Plano 29 (spec §6.2): textos e limites de Tarefas e Notas. Puro (sem banco): os componentes cliente importam daqui.
 * Os limites são os dos CHECKs de `tarefas` e `notas` (src/db/schema/tarefas.ts).
 */
export const TITULO_MAX = 200;
export const DETALHES_MAX = 2000;
export const NOTA_TITULO_MAX = 120;
export const NOTA_TEXTO_MAX = 10_000;
export const POR_PAGINA = 50;
export const NOTAS_FIXADAS_MAX = 10;
/** A prévia do cartão da nota (a tela corta em 3 linhas com `line-clamp-3`): a lista não carrega os 10000 caracteres de cada uma. */
export const NOTA_PREVIA_MAX = 500;

export const FILTROS_DE_TAREFAS = ['abertas', 'hoje', 'atrasadas', 'concluidas'] as const;
export type FiltroDeTarefas = (typeof FILTROS_DE_TAREFAS)[number];
export type SituacaoDaTarefa = 'atrasada' | 'hoje' | 'aberta' | 'concluida';

export const MSG_TAREFAS = {
  titulo: 'Tarefas',
  nova: 'Nova tarefa',
  tituloTarefa: 'Tarefa',
  campoTitulo: 'O que precisa ser feito',
  ajudaTitulo: 'Evite dados de saúde no título: ele aparece nas listas e no menu. Até 200 caracteres.',
  /** Segunda ajuda do título (RN-601; M2 da revisão normativa da T5a): texto novo, fora da §6.2 — vai para a tabela de textos (T12). */
  ajudaTituloPaciente: 'Se a tarefa é sobre um paciente, escolha o paciente em vez de escrever o nome.',
  campoDetalhes: 'Detalhes (opcional)',
  ajudaDetalhes: 'Não escreva dados de saúde aqui. Para anotações clínicas, use o prontuário. Até 2000 caracteres.',
  campoPrazo: 'Prazo (opcional)',
  campoPaciente: 'Paciente (opcional)',
  ajudaPaciente: 'O paciente pode receber uma cópia desta tarefa se pedir os dados dele (LGPD).',
  salvar: 'Salvar tarefa',
  semTitulo: 'Informe o que precisa ser feito.',
  tituloLongo: 'Use no máximo 200 caracteres.',
  detalhesLongos: 'Use no máximo 2000 caracteres nos detalhes.',
  /** Os anos de hoje − 5 e hoje + 5, no fuso do consultório (RN-601). */
  prazoInvalido: (de: number, ate: number) => `Informe uma data entre ${de} e ${ate}.`,
  pacienteInvalido: 'Escolha um paciente ativo.',
  filtros: { abertas: 'Abertas', hoje: 'Para hoje', atrasadas: 'Atrasadas', concluidas: 'Concluídas' } satisfies Record<FiltroDeTarefas, string>,
  selos: {
    atrasada: 'Atrasada',
    hoje: 'Para hoje',
    aberta: 'Aberta',
    concluida: (data: string) => `Concluída em ${data}`,
  },
  prazo: (data: string) => `Prazo: ${data}`,
  semPrazo: 'Sem prazo',
  filtroPaciente: (nome: string) => `Paciente: ${nome}`,
  limparFiltro: 'Limpar',
  ordemAbertas: 'As atrasadas e as de hoje aparecem primeiro.',
  acoes: {
    concluir: 'Concluir',
    reabrir: 'Reabrir',
    editar: 'Editar',
    excluir: 'Excluir tarefa',
    /** Nome acessível do botão repetido na lista, começando pelo texto visível. */
    rotulo: (acao: string, titulo: string) => `${acao}: ${titulo}`,
  },
  confirmarExcluir: 'Excluir esta tarefa? Não dá para desfazer.',
  ok: {
    criada: 'Tarefa criada.',
    salva: 'Tarefa salva.',
    concluida: 'Tarefa concluída.',
    reaberta: 'Tarefa reaberta.',
    excluida: 'Tarefa excluída.',
  },
  vazias: {
    abertas: 'Nenhuma tarefa aberta.',
    hoje: 'Nada para hoje.',
    atrasadas: 'Nenhuma tarefa atrasada.',
    concluidas: 'Nenhuma tarefa concluída.',
  } satisfies Record<FiltroDeTarefas, string>,
  naoEncontrada: 'Tarefa não encontrada.',
  voltar: 'Voltar para Tarefas',
  paginacao: {
    anterior: 'Anterior',
    proxima: 'Próxima',
    pagina: (n: number, total: number) => `Página ${n} de ${total}`,
    rotulo: 'Páginas de tarefas',
  },
  /** Rótulo genérico dos itens da seção da ficha (TN-D43); o resto da seção usa MSG_FICHA. */
  rotuloSecao: 'Tarefa',
  adicionar: 'Tarefa',
  criadaEm: (data: string) => `Criada em ${data}`,
  abas: { tarefas: 'Tarefas', notas: 'Notas', rotulo: 'Seções de Tarefas' },
  erroGeral: 'Não foi possível salvar a tarefa. Tente de novo.',
  /**
   * Aba Privacidade do paciente, logo depois da frase do Financeiro (decisão provisória da orquestradora: a tarefa ligada ao
   * paciente é tratada como prontuário — guardada no bloqueio, apagada na anonimização, RN-612 — até o E-09/CRN-4 responder).
   */
  lgpd: {
    // texto provisório (Plano 29, E-09 itens 24–26)
    privacidadePainel: 'As tarefas ligadas ao paciente também ficam guardadas e escondidas pelo mesmo prazo.',
  },
} as const;

export const MSG_NOTAS = {
  titulo: 'Notas',
  aviso:
    'As notas são do consultório e não ficam ligadas a paciente. Para anotar algo sobre um paciente, use as notas privadas do atendimento.',
  campos: { titulo: 'Título', ajudaTitulo: 'Até 120 caracteres.', texto: 'Texto', ajudaTexto: 'Até 10000 caracteres.' },
  salvar: 'Salvar nota',
  excluir: 'Excluir nota',
  erros: {
    semTitulo: 'Informe o título.',
    semTexto: 'Escreva o texto da nota.',
    tituloLongo: 'Use no máximo 120 caracteres no título.',
    textoLongo: 'Use no máximo 10000 caracteres.',
  },
  fixar: {
    fixar: 'Fixar no topo',
    desafixar: 'Desafixar',
    selo: 'Fixada',
    limite: 'Desafixe outra nota antes (máximo de 10).',
    rotulo: (acao: string, titulo: string) => `${acao}: ${titulo}`,
  },
  confirmarExcluir: 'Excluir esta nota? Não dá para desfazer.',
  ok: {
    criada: 'Nota criada.',
    salva: 'Nota salva.',
    excluida: 'Nota excluída.',
    fixada: 'Nota fixada.',
    desafixada: 'Nota desafixada.',
  },
  vazia: 'Nenhuma nota ainda.',
  atualizada: (data: string, hora: string) => `Atualizada em ${data} às ${hora}`,
  nova: 'Nova nota',
  tituloNota: 'Nota',
  /** Fora da §6.2 (como `MSG_TAREFAS.naoEncontrada`/`voltar`): a nota apagada, de outro consultório ou id inválido. */
  naoEncontrada: 'Nota não encontrada.',
  voltar: 'Voltar para Notas',
  erroGeral: 'Não foi possível salvar a nota. Tente de novo.',
  /** O erro inesperado do "Fixar no topo" sem JavaScript (`?erro=falha`); fora da §6.2, no molde de `erroGeral`. */
  erroFixar: 'Não foi possível fixar a nota. Tente de novo.',
} as const;
