/**
 * Plano 21 (AF-D68, spec §6.2, RN-369): os textos do gasto energético, sem nenhum import, para o formulário `'use client'`
 * e para `formulas-gasto.ts` (puro) importarem sem puxar `gasto-energetico.ts` (pg, env, auditoria) para o navegador.
 * `gasto-energetico.ts` reexporta este objeto para os importadores de hoje.
 *
 * Os três textos de antes do Plano 21 (`fator`, `formula`, `menor`) ficam como estão, sem ponto final; os novos seguem a
 * §6.2, com ponto final onde a spec põe. ESTIMATIVA NÃO É CONDUTA (C-333, RN-339): nenhum texto tem "diagnóstico", "ideal",
 * "recomendado", "meta", imperativo de conduta ("use") ou piso de 1.200/1.500 kcal (teste em `textos-gasto.test.ts`).
 */
export const MSG_GASTO = {
  // de hoje (sem ponto final)
  fator: 'Fator de atividade deve estar entre 1,00 e 2,50',
  formula: 'Escolha a fórmula',
  menor: 'O sistema atende apenas pacientes a partir de 18 anos',
  /** RN-357, "dados do cadastro": a mensagem de hoje (`MSG_CADASTRO_INCOMPLETO`, `base.ts`), aqui sem import de servidor. */
  cadastroIncompleto: 'Complete a data de nascimento e o sexo do paciente no cadastro.',
  // Indisponível
  formulaIndisponivel: 'Fórmula indisponível.',
  // Gasto: filtro e tabela
  filtroLegenda: 'Mostrar fórmulas para',
  abas: { adulto: 'Adulto', atleta: 'Atleta' },
  formulaEscondida: 'A fórmula marcada não é desta lista e foi desmarcada.',
  tabelaCaption: 'Comparação das fórmulas',
  colunas: { formula: 'Fórmula', tmb: 'TMB', get: 'GET', referencia: 'Referência', usar: 'Usar' },
  salvarCalculo: 'Salvar cálculo',
  calculosSalvos: 'Cálculos salvos',
  // Gasto: não se aplica (RN-357)
  precisaComposicao: 'Precisa de uma avaliação com composição corporal.',
  soNaAbaAtleta: 'Só na aba Atleta.',
  // Forma factual (revisão da T9; AF-D47, Lei 8.234/1991, art. 3º, VIII): a §6.2 dizia "Na gestação, use o EER/IOM (2005).";
  // a spec recebe a emenda no fechamento do plano
  gestacaoNaoCalcula: 'Na gestação, o sistema não calcula esta fórmula.',
  precisa19Anos: 'Precisa de 19 anos ou mais.',
  semEquacaoParaIdade: 'Sem equação para esta faixa etária.',
  // EER (RN-358, RN-362)
  nivelLegenda: 'Nível de atividade',
  niveis: { sedentario: 'Sedentário', pouco_ativo: 'Pouco ativo', ativo: 'Ativo', muito_ativo: 'Muito ativo' },
  eerTotal: 'O EER já é o gasto total: o fator de atividade, as atividades e o fator de injúria não se aplicam.',
  eerImc25: 'IMC de 25 ou mais: o app calcula o EER com a mesma equação das demais faixas.',
  escolhaNivel: 'Escolha o nível de atividade.',
  acrescimoGestacao: (n: number | string, x: number | string) => `Acréscimo do ${n}º trimestre: ${x} kcal (IOM, 2005)`,
  // MLG (RN-359)
  origemMlg: (x: string, data: string, metodo: string, protocolo: string) => `Massa livre de gordura: ${x} kg, da avaliação de ${data} (${metodo} — ${protocolo})`,
  mlgInvalida: 'Escolha uma avaliação deste paciente com composição corporal.',
  registrarAvaliacao: 'Registrar avaliação',
  // Estimados no gasto (RN-340)
  pesoEstimado: (x: string) => `Peso: ${x} kg (estimado)`,
  alturaEstimada: (x: string) => `Altura: ${x} cm (estimado)`,
  // Atividades (RN-360)
  atividadesTitulo: 'Atividades físicas',
  incluirAtividade: 'Incluir atividade',
  atividade: 'Atividade',
  minutosPorDia: 'Minutos por dia',
  diasPorSemana: 'Dias por semana',
  remover: 'Remover',
  parcelaAtividades: (n: number | string) => `Parcela das atividades: ${n} kcal por dia`,
  // Forma factual (revisão da T9); a §6.2 dizia "Ao somar atividades, use o fator de atividade sem o exercício (até {teto})."
  semExercicioNoFator: (teto: string) => `Ao somar atividades, o fator de atividade vai até ${teto} e não inclui o exercício.`,
  fatorAcimaDoTeto: (teto: string) => `Com atividades somadas, o fator de atividade vai até ${teto}.`,
  atividadeIndisponivel: 'Atividade indisponível.',
  minutosFaixa: 'Minutos por dia deve estar entre 5 e 600',
  diasFaixa: 'Dias por semana deve estar entre 1 e 7',
  ateDezAtividades: 'Até 10 atividades.',
  // Injúria (RN-361)
  incluirInjuria: 'Incluir fator de injúria',
  motivo: 'Motivo',
  fatorInjuria: 'Fator',
  injuriaAjuda: (fonte: string) => `Uso clínico. Escolha o valor dentro da faixa da referência (${fonte}).`,
  injuriaFaixa: (motivo: string, a: string, b: string) => `O fator para ${motivo} vai de ${a} a ${b}.`,
  // sem texto na §6.2 até a emenda (revisão da T10, T10-M2): motivo fora da lista validada
  motivoIndisponivel: 'Motivo indisponível.',
  // Objetivo (RN-363): estimativa, nunca conduta
  objetivoTitulo: 'Energia para o objetivo',
  pesoDesejado: 'Peso desejado (kg)',
  prazo: 'Prazo (dias)',
  objetivo: (p: string, n: number | string, kcal: number | string) => `Energia para chegar a ${p} kg em ${n} dias: ${kcal} kcal/dia (estimativa)`,
  premissa: 'Conta com 7.700 kcal por kg de peso (Wishnofsky, 1958). Essa conta superestima a perda ao longo do tempo (Hall, 2008 e 2011).',
  abaixoDaTmb: (n: number | string) => `O valor ficou abaixo da TMB estimada (${n} kcal).`,
  pesoDesejadoFaixa: 'Peso desejado deve estar entre 30 e 300 kg',
  prazoFaixa: 'Prazo deve estar entre 7 e 730 dias',
  objetivoJuntos: 'Informe o peso desejado e o prazo juntos.',
  // Regra de bolso (RN-365)
  regraTitulo: 'Regra de bolso',
  regraFaixa: (faixa: string, a: string, b: string, x: number | string, y: number | string) => `${faixa}: de ${a} a ${b} kcal por kg (${x} a ${y} kcal/dia)`,
  fonte: (referencia: string) => `Fonte: ${referencia}`,
  // Meta do plano (`meta.ts`, RN-364): a nutricionista escolhe; o texto só descreve a opção
  opcaoObjetivo: (formula: string, data: string, n: number | string) => `Energia para o objetivo (estimativa) · ${formula} · ${data} · ${n} kcal`,
  opcaoGet: (formula: string, data: string, n: number | string) => `${formula} · ${data} · ${n} kcal`,
} as const;

/**
 * RASCUNHO FORA DA SPEC (T11): textos da tela do gasto que a §6.2 não traz (estado vazio, rótulos de opção, linhas de
 * apoio). Ficam fora de `MSG_GASTO`, cujas chaves o teste de texto trava contra a spec; entram na spec no fechamento do
 * plano, depois da revisão do `revisor-interface` e da Debby (AF-P5). Mesmas regras de `MSG_GASTO`: nenhuma conduta.
 */
export const MSG_GASTO_TELA = {
  semAvaliacao: 'Este paciente ainda não tem avaliação física. Informe peso e altura à mão ou registre uma avaliação.',
  origemMlgSemProtocolo: (x: string, data: string, metodo: string) => `Massa livre de gordura: ${x} kg, da avaliação de ${data} (${metodo})`,
  pesoDeAvaliacao: (data: string) => `Peso e altura da avaliação de ${data}; você pode editar.`,
  idadeUsada: (n: number | string) => `Idade usada: ${n} anos.`,
  fatorFaixa: (min: string, max: string) => `Fator de ${min} a ${max}.`,
  nivelVazio: 'Escolha o nível',
  injuriaMotivoVazio: 'Escolha o motivo',
  atividadeVazia: 'Escolha a atividade',
} as const;
