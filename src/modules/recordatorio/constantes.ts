import { REFEICOES_DO_DIARIO } from '@/modules/portal/diario-constantes';

/**
 * Plano 27, Tarefa 9 (US-526, RN-540 a RN-544; spec §6.2): textos e limites do recordatório alimentar de 24 h. Sem import de
 * servidor (o editor e a seção do Início são cliente ou vão ao cliente). O nome do alimento, o preparo e a observação nunca
 * entram num texto daqui que sai do app (RN-551).
 */
export { REFEICOES_DO_DIARIO };
export const MAX_REFEICOES_RECORDATORIO = 12;
export const MAX_ITENS_RECORDATORIO = 80;
/** US-526: o dia relatado vai de hoje a 30 dias antes. */
export const DIAS_PARA_TRAS_MAX = 30;
export const OBSERVACAO_MAX = 2000;
export const PREPARO_MAX = 200;
export const SEM_CADASTRO = { min: 2, max: 120 } as const;
export const REFEICAO_NOME = { min: 2, max: 40 } as const;
export const LOCAL = { min: 2, max: 60 } as const;

const itens = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export const MSG_RECORDATORIO = {
  titulo: 'Recordatórios 24 h',
  /** O rótulo genérico do Início (D14 do Plano 18: nunca o conteúdo). */
  rotulo: 'Recordatório',
  adicionar: 'Recordatório 24 h',
  novo: 'Novo recordatório',
  caption: 'Recordatórios 24 h registrados',
  colunas: { dia: 'Dia relatado', itens: 'Itens', energia: 'Energia' },
  foraDoComum: 'Fora do comum',
  diaForaDoComum: 'Dia fora do comum',
  diaRelatado: 'Dia relatado',
  diaDica: 'Normalmente, o dia anterior à consulta.',
  observacao: 'Observação',
  incluirRefeicao: 'Incluir refeição',
  incluirAlimento: 'Incluir alimento',
  itemSemCadastro: 'Item sem cadastro',
  semCalculo: 'Sem cálculo',
  totalDoDia: 'Total do dia',
  verNutrientes: 'Ver todos os nutrientes',
  semValorNaTabela: (n: number) => `${itens(n, 'item sem valor na tabela', 'itens sem valor na tabela')}`,
  itensSemCalculo: (n: number) => `${itens(n, 'item sem cálculo', 'itens sem cálculo')}`,
  salvar: 'Salvar recordatório',
  salvo: 'Recordatório salvo.',
  vazio: 'Nenhum recordatório.',
  voltar: 'Voltar para Anamnese',
  bloqueado: 'Paciente bloqueado: só consulta.',
  sairSemSalvar: 'Sair sem salvar? As mudanças serão perdidas.',
  sair: { sair: 'Sair', continuar: 'Continuar editando' },
  resumoErros: (n: number) => (n === 1 ? 'Corrija 1 campo para salvar.' : `Corrija ${n} campos para salvar.`),
  erro: {
    dia: (de: string) => `Escolha um dia entre ${de} e hoje`,
    refeicao: 'Escolha a refeição',
    refeicaoNome: 'Use entre 2 e 40 caracteres',
    horario: 'Horário inválido',
    local: 'Use entre 2 e 60 caracteres',
    alimento: 'Escolha um alimento da lista',
    quantidade: 'Informe a quantidade (de 0,1 a 5.000 g)',
    semCadastro: 'Descreva o item',
    preparo: 'Use no máximo 200 caracteres',
    observacao: 'Use no máximo 2.000 caracteres',
    /** Sem texto na spec: o recordatório e a refeição precisam de ao menos um item. */
    semItens: 'Inclua pelo menos um alimento.',
    refeicaoVazia: 'Inclua pelo menos um alimento nesta refeição.',
    limite: 'O recordatório pode ter até 12 refeições e 80 itens.',
    conflito: 'Este recordatório foi alterado em outra aba. Recarregue a página para continuar.',
    invalido: 'Não foi possível salvar estes dados. Recarregue a página.',
  },
  comparacao: {
    meta: (kcal: string, rotulo: string, desvio: string) => `Meta do plano: ${kcal} kcal · ${rotulo} (${desvio})`,
    get: (kcal: string, diferenca: string) => `Último gasto energético: ${kcal} kcal (${diferenca} kcal)`,
  },
  /** Rótulos de tela do editor (sem texto na spec além dos acima). */
  editor: {
    refeicao: 'Refeição',
    nomeDaRefeicao: 'Nome da refeição',
    horario: 'Horário',
    local: 'Local',
    descricaoSemCadastro: 'Descrição do item',
    preparo: 'Como foi preparado',
    removerItem: (alimento: string, refeicao: string) => `Remover ${alimento} de ${refeicao}`,
    removerRefeicao: (refeicao: string) => `Remover refeição ${refeicao}`,
    buscar: (refeicao: string) => `Adicionar alimento em ${refeicao}`,
  },
  inicio: { titulo: 'Recordatórios 24 h', rotulo: 'Recordatório' },
  /** O guia e o PDF. */
  pdf: { titulo: 'Recordatórios 24 h' },
} as const;

export type NomeDaRefeicao = (typeof REFEICOES_DO_DIARIO)[number];
