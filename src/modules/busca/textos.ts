/**
 * Plano 28 (spec §6.2, linha "Busca"): textos exatos da busca do painel. Puro: o combobox do cabeçalho (cliente) e a página
 * `/painel/busca` importam daqui. A marca da sugestão da IA mora aqui, e não vem de `src/modules/ia`: a busca não importa a
 * IA (RN-597; guarda em `src/modules/ia/guardas.test.ts`).
 */
export const MSG_BUSCA = {
  rotulo: 'Buscar',
  placeholder: 'Pacientes, telas, conteúdos e modelos',
  /** T10b (RN-596): a recepção busca só pacientes e telas. */
  placeholderDaRecepcao: 'Pacientes e telas',
  grupos: { pacientes: 'Pacientes', telas: 'Telas', conteudos: 'Conteúdos', modelos: 'Modelos' },
  inativo: 'Inativo',
  rascunho: 'Rascunho',
  tipos: { video: 'Vídeo', receita: 'Receita', orientacao: 'Orientação' },
  modeloDePlano: 'Modelo de plano',
  modeloDeAnamnese: 'Modelo de anamnese',
  // T10d: fontes dos Planos 22 e 27
  modeloDeSolicitacao: 'Modelo de solicitação de exames',
  modeloDePrescricao: 'Modelo de prescrição',
  itemDePrescricao: 'Item salvo de prescrição',
  questionario: 'Questionário',
  modeloDeMetas: 'Modelo de metas',
  /** SP-D69: acrescentado ao detalhe do modelo sugerido pela IA ainda não aprovado (com o separador no começo). */
  sugestaoIa: ' · Sugestão da IA — revise',
  buscando: 'Buscando…',
  resultados: (n: number) => (n === 1 ? '1 resultado' : `${n} resultados`),
  nada: (q: string) => `Nada encontrado para “${q}”.`,
  termoCurto: 'Digite pelo menos 2 letras.',
  erro: 'Não foi possível buscar. Tente de novo.',
  verTodos: 'Ver todos os resultados',
  verTodosPacientes: 'Ver todos na lista de pacientes',
  titulo: (q: string) => `Resultados para “${q}”`,
  tituloDaPagina: 'Buscar',
  linkDoCelular: 'Buscar',
  dicaAtalho: 'Atalho: Ctrl+K',
} as const;
