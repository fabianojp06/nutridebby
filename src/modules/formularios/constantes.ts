/**
 * Plano 29 (spec §6.2, RN-622 a RN-628): textos e constantes dos formulários para imprimir. Arquivo puro (sem import): a
 * tela, o módulo e o renderizador do worker leem daqui.
 */

/** Versão do desenho do PDF: entra na chave (RN-622). Mudou o layout do PDF → sobe um, e todo PDF pronto vira "Gerar PDF". */
export const LAYOUT_VERSAO = 2; // 2: nome social, data e horário do atendimento, "Paciente:" em toda página e "Nutricionista: ________" sem o nome profissional (revisão de normas da T6)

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
  // PROVISÓRIO (aprovação da Debby; revisão de normas da T6): "na consulta", não "o paciente" (quem preenche é o profissional ou o paciente na consulta)
  intro: 'Fichas em branco com a sua marca, para preencher à mão na consulta. Elas não levam nenhum dado de paciente.',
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
    /** PROVISÓRIO (aprovação da Debby): sem o nome profissional, em branco — nunca o nome do consultório nesse rótulo (Res. CFN 594/2017, art. 8º, I; 599/2018, art. 21). */
    semNome: 'Nutricionista: ________',
    semCrn: 'CRN: ________',
    /** PROVISÓRIO (aprovação da Debby): no topo de toda página, para a folha solta não perder o dono. */
    paciente: 'Paciente: ______________________',
  },
  pdfNome: {
    nome: 'Nome completo:',
    /** PROVISÓRIO (aprovação da Debby): Res. CFN 594/2017, art. 4º, § 1º, I. */
    nomeSocial: 'Nome social (se houver):',
    nascimento: 'Data de nascimento:',
    /** PROVISÓRIO (aprovação da Debby): data e horário do atendimento (Res. CFN 594/2017, art. 5º, I) — não a data de geração do PDF, que serve a muitas consultas. */
    data: 'Data: ___/___/______  Horário: ___:___',
    legenda: '* Resposta obrigatória',
    umaOpcao: 'Marque uma opção.',
    varias: 'Marque quantas quiser.',
    observacoes: 'Observações',
  },
  // PROVISÓRIO (aprovação da Debby): a data e o horário do atendimento no fim, como na identificação
  assinatura: 'Nutricionista responsável: ______ · CRN (nº e região): ______ · Assinatura e carimbo: ______ · Data: ___/___/______  Horário: ___:___',
  rodape: (n: number, total: number) => `Depois de preenchido, este formulário faz parte do prontuário e é sigiloso. · Página ${n} de ${total}`,
} as const;
