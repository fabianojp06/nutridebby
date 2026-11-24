/**
 * Plano 29 (spec §6.2, RN-622 a RN-628): textos e constantes dos formulários para imprimir. Arquivo puro (sem import): a
 * tela, o módulo e o renderizador do worker leem daqui.
 */

/** Versão do desenho do PDF: entra na chave (RN-622). Mudou o layout do PDF → sobe um, e todo PDF pronto vira "Gerar PDF". */
export const LAYOUT_VERSAO = 1;

/** RN-622: pendente há menos disso não enfileira de novo. */
export const PEDIDO_RECENTE_MS = 2 * 60_000;
/** RN-623: pendente há mais disso vira `falhou` (job `expirar-formulario-pdf`). */
export const PENDENTE_MAX_MS = 30 * 60_000;
/** RN-627: a linha de modelo arquivado há mais disso sai, com o PDF. */
export const ARQUIVADO_MAX_MS = 30 * 24 * 3600_000;
/** RN-627: um `formulario_pdf` sem linha apontando há mais disso sai (sobra de uma troca interrompida). */
export const ORFAO_MAX_MS = 3600_000;

export const MSG_FORMULARIOS = {
  titulo: 'Formulários para imprimir',
  intro: 'Fichas em branco com a sua marca, para o paciente preencher à mão. Elas não levam nenhum dado de paciente.',
  secoes: { anamnese: 'Anamnese', avaliacaoFisica: 'Avaliação física', questionario: 'Questionário pré-consulta' },
  linha: {
    anamnese: (nome: string) => `Anamnese — ${nome}`,
    avaliacaoFisica: 'Folha de avaliação física',
    questionario: (nome: string) => `Questionário — ${nome}`,
  },
  acoes: { gerar: 'Gerar PDF', baixar: 'Baixar PDF', tentar: 'Tentar de novo', atualizar: 'Atualizar', imprimir: 'Imprimir em branco' },
  /** Nome acessível do botão repetido: "{ação}: {linha}" (ex. "Gerar PDF: Anamnese — Primeira consulta"). */
  nomeAcessivel: (acao: string, linha: string) => `${acao}: ${linha}`,
  estados: {
    pendente: 'Gerando o PDF…',
    pronto: 'PDF pronto.',
    falhou: 'Não foi possível gerar o PDF.',
    demora: 'Está demorando mais que o normal. Atualize a página em alguns minutos.',
    semJs: 'Gerando o PDF… Atualize a página em alguns segundos.',
  },
  semModelo: { texto: 'Nenhum modelo de anamnese ativo.', link: 'Criar modelo' },
  indisponivel: 'Este modelo não está disponível para impressão (arquivado ou sugestão da IA ainda não aprovada).',
  /** O mesmo texto de `MSG_COTA_ESGOTADA` (armazenamento.ts; teste em formularios.test.ts): status `sem_cota`, TN-D50. */
  cota: 'Espaço de armazenamento esgotado. Fale com o suporte.',
  cabecalho: {
    nutricionista: (nome: string) => `Nutricionista: ${nome}`,
    semCrn: 'CRN: ________',
  },
  pdfNome: {
    nome: 'Nome completo:',
    nascimento: 'Data de nascimento:',
    data: 'Data:',
    legenda: '* Resposta obrigatória',
    umaOpcao: 'Marque uma opção.',
    varias: 'Marque quantas quiser.',
    observacoes: 'Observações',
  },
  assinatura: 'Nutricionista responsável: ______ · CRN (nº e região): ______ · Assinatura e carimbo: ______ · Data: __/__/____',
  rodape: (n: number, total: number) => `Depois de preenchido, este formulário faz parte do prontuário e é sigiloso. · Página ${n} de ${total}`,
} as const;
