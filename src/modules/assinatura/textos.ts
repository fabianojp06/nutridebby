/** Textos fixos da assinatura (Entrega 2). Nenhuma trilha cria outro: `{x}` é substituído por quem usa. */
import { formatarData, hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { DIAS_DE_TOLERANCIA, DIAS_DO_TESTE, diaDoCiclo, diasRestantesDoTeste, FUSO_DA_COBRANCA, type TipoDeAviso } from './maquina';

export const FRASE_DA_GUARDA =
  'Lembre-se: a guarda do prontuário dos seus pacientes continua sendo dever seu. Guarde a exportação em lugar seguro.';

const FRASE_TESTE = 'O teste do consultório {consultorio} termina em {ate}. Para continuar, escolha um plano em Configurações › Plano e cobrança.';
const FRASE_ATRASO = 'O pagamento do consultório {consultorio} venceu. Tudo continua funcionando até {ate}; depois disso, o acesso fica limitado à exportação dos dados.';
const FRASE_EXPORTAR = 'O consultório {consultorio} pode baixar todos os dados até {ate}, em Exportação completa. Depois desse prazo, a conta é encerrada.';

export const AVISOS_DA_ASSINATURA: Record<TipoDeAviso, { assunto: string; frase: string; guarda: boolean }> = {
  teste_20: { assunto: 'Faltam 10 dias do seu teste do NutriDeby', frase: FRASE_TESTE, guarda: false },
  teste_27: { assunto: 'Faltam 3 dias do seu teste do NutriDeby', frase: FRASE_TESTE, guarda: false },
  teste_30: {
    assunto: 'Hoje é o último dia do seu teste do NutriDeby',
    frase: 'O teste do consultório {consultorio} termina hoje. A partir de amanhã, o acesso fica limitado à exportação dos dados até que um plano seja pago.',
    guarda: false,
  },
  atraso_1: { assunto: 'O pagamento do NutriDeby está em atraso', frase: FRASE_ATRASO, guarda: false },
  atraso_3: { assunto: 'O pagamento do NutriDeby está em atraso', frase: FRASE_ATRASO, guarda: false },
  atraso_6: { assunto: 'O pagamento do NutriDeby está em atraso', frase: FRASE_ATRASO, guarda: false },
  exportar_0: { assunto: 'O acesso ao NutriDeby está limitado à exportação', frase: FRASE_EXPORTAR, guarda: false },
  exportar_23: { assunto: 'Faltam 7 dias para baixar os dados do NutriDeby', frase: FRASE_EXPORTAR, guarda: false },
  exportar_29: { assunto: 'Amanhã termina o prazo para baixar os dados do NutriDeby', frase: FRASE_EXPORTAR, guarda: true },
  encerrada_0: {
    assunto: 'O prazo de exportação do NutriDeby terminou',
    frase: 'A conta do consultório {consultorio} foi encerrada. Nenhum dado é apagado sem a confirmação do NutriDeby.',
    guarda: true,
  },
};

export const MSG_ASSINATURA = {
  fraseDaGuarda: FRASE_DA_GUARDA,
  avisos: AVISOS_DA_ASSINATURA,
  // Faixa do painel (Task 4)
  faixaTeste: 'Faltam {n} dias do teste do NutriDeby. Veja o plano em Configurações › Plano e cobrança.',
  faixaTesteUmDia: 'Falta 1 dia do teste do NutriDeby. Veja o plano em Configurações › Plano e cobrança.',
  faixaTesteUltimoDia: 'Hoje é o último dia do teste do NutriDeby. Veja o plano em Configurações › Plano e cobrança.',
  faixaTesteTerminou: 'O teste do NutriDeby terminou. Fale com o suporte para escolher um plano.',
  faixaAtraso: 'O pagamento do NutriDeby está em atraso. Para não perder o acesso, regularize até {data}.',
  faixaAtrasoTerminou: 'O prazo para regularizar o pagamento do NutriDeby terminou em {data}. Fale com o suporte para regularizar.',
  // Tela Plano e cobrança (Task 4)
  planoTeste: 'Teste até {data}. Faltam {n} dias.',
  planoTesteUmDia: 'Teste até {data}. Falta 1 dia.',
  planoTesteUltimoDia: 'Hoje é o último dia do teste.',
  planoTesteTerminou: 'O teste terminou em {data}.',
  // Sessão e API no "só exportar" (Task 6)
  soExportarApi: 'O acesso a este consultório está limitado à exportação dos dados.',
  // Exportação completa (Task 7)
  exportacaoTitulo: 'Exportação completa do consultório',
  exportacaoTexto: 'Baixe de uma vez os dados de todos os pacientes, a agenda e o financeiro. Os arquivos ficam disponíveis por 7 dias.',
  exportacaoSoExportar: 'O acesso ao NutriDeby está limitado à exportação dos dados até {data}.',
  exportacaoBotao: 'Gerar a exportação completa',
  exportacaoPendente: 'Gerando a exportação. Avisamos por e-mail quando terminar.',
  exportacaoCartaoTitulo: 'Exportação completa',
  exportacaoCartaoDescricao: 'Todos os dados do consultório em arquivos.',
  // Conta encerrada (Task 8)
  eliminacaoPendenteAssunto: 'NutriDeby: o consultório {consultorio} foi encerrado',
  eliminacaoPendenteCorpo:
    'O prazo de exportação do consultório {consultorio} terminou e a conta foi encerrada. Nada foi apagado. O que seria eliminado: {pacientes} pacientes, {consultas} consultas, {arquivos} arquivos ({tamanho}), {lancamentos} lançamentos. A eliminação dos dados entra numa entrega própria do NutriDeby.',
  inventarioLinha: '{pacientes} pacientes, {consultas} consultas, {arquivos} arquivos ({tamanho}), {lancamentos} lançamentos',
  encerradaEm: 'Encerrada em {data}.',
  eliminacaoEntregaPropria: 'A eliminação dos dados entra numa entrega própria, antes da primeira conta encerrada de verdade.',
  // Cobrança, admin (Task 9)
  erroJaLigada: 'A cobrança já está ligada desde {data}.',
  erroPagamentoIndisponivel: 'A cobrança só pode ser ligada quando o pagamento pelo NutriDeby estiver disponível.',
  erroNenhumaIsenta: 'Marque antes como Isenta as contas que não serão cobradas.',
  erroEssencial: 'O consultório tem {n} pacientes ativos, e o plano Essencial permite 30. A nutricionista precisa arquivar {resto} antes da troca.',
  erroSemPausa: 'Esta pausa não guardou um ciclo para retomar.',
  cobrancaDesligada: 'A cobrança está desligada. Nenhuma conta é cobrada nem avisada.',
  cobrancaSemPagamento: 'A cobrança poderá ser ligada quando o pagamento pelo NutriDeby estiver disponível.',
  cobrancaLigarBotao: 'Ligar a cobrança',
  cobrancaLigarConfirma: '{n} consultórios entram hoje no teste de 30 dias. {m} isentos ficam de fora. Isso não pode ser desfeito por esta tela.',
  cobrancaLigada: 'Cobrança ligada em {data}. Bloqueio automático: desligado (o motor só avisa).',
  retomarBotao: 'Retomar o ciclo ({estado}, dia {n})',
  pacientesAtivos: 'Pacientes ativos: {n}',
} as const;

export type ChaveDeTexto = Exclude<keyof typeof MSG_ASSINATURA, 'avisos'>;

/** Troca `{chave}` pelos valores dados; chave sem valor fica como está. */
export function preencher(texto: string, valores: Record<string, string | number>): string {
  return texto.replace(/\{(\w+)\}/g, (m, k: string) => (k in valores ? String(valores[k]) : m));
}

export type FaixaDaAssinatura = { texto: string; tom: 'aviso' | 'alerta' };

/** Último dia do teste (dia 30), AAAA-MM-DD em Brasília. */
export function ultimoDiaDoTeste(estadoEm: Date): string {
  return somarDias(hojeNoFuso(FUSO_DA_COBRANCA, estadoEm), DIAS_DO_TESTE);
}

/**
 * A linha do teste na tela "Plano e cobrança" (E2-09, revisão): como a faixa, o singular no dia 29, o último dia no dia 30 e
 * "terminou" do dia 31 em diante (a conta segurada pelo modo só avisa). `hoje` = AAAA-MM-DD em Brasília.
 */
export function textoDoPlanoNoTeste(estadoEm: Date, hoje: string): string {
  const fim = ultimoDiaDoTeste(estadoEm);
  const data = formatarData(fim);
  const dia = diaDoCiclo({ estado: 'teste', estadoEm, periodoFim: null, cicloRef: null, renovacaoCancelada: false }, hoje);
  if (dia > DIAS_DO_TESTE) return preencher(MSG_ASSINATURA.planoTesteTerminou, { data });
  if (dia === DIAS_DO_TESTE) return MSG_ASSINATURA.planoTesteUltimoDia;
  const n = diasRestantesDoTeste(estadoEm, hoje);
  return n === 1 ? preencher(MSG_ASSINATURA.planoTesteUmDia, { data }) : preencher(MSG_ASSINATURA.planoTeste, { data, n });
}

/**
 * A faixa do painel da nutricionista (E2-03): no teste, do dia 20 em diante; em atraso, sempre (E2-09: depois do prazo, a
 * variante "terminou"); nos outros estados, nenhuma.
 * `hoje` = AAAA-MM-DD em Brasília.
 */
export function textoDaFaixa(
  t: { assinaturaEstado: string; assinaturaEstadoEm: Date; assinaturaPeriodoFim: string | null },
  hoje: string,
): FaixaDaAssinatura | null {
  if (t.assinaturaEstado === 'teste') {
    const dia = diaDoCiclo({ estado: 'teste', estadoEm: t.assinaturaEstadoEm, periodoFim: null, cicloRef: null, renovacaoCancelada: false }, hoje);
    if (dia < 20) return null;
    if (dia < DIAS_DO_TESTE) {
      const n = diasRestantesDoTeste(t.assinaturaEstadoEm, hoje);
      return { texto: n === 1 ? MSG_ASSINATURA.faixaTesteUmDia : preencher(MSG_ASSINATURA.faixaTeste, { n }), tom: 'aviso' };
    }
    if (dia === DIAS_DO_TESTE) return { texto: MSG_ASSINATURA.faixaTesteUltimoDia, tom: 'alerta' };
    return { texto: MSG_ASSINATURA.faixaTesteTerminou, tom: 'alerta' };
  }
  if (t.assinaturaEstado === 'em_atraso') {
    const venceu = t.assinaturaPeriodoFim ?? hojeNoFuso(FUSO_DA_COBRANCA, t.assinaturaEstadoEm);
    const prazo = somarDias(venceu, DIAS_DE_TOLERANCIA);
    // E2-09: depois do prazo (a conta segurada pelo modo só avisa), o prazo vencido não é mais pedido, como no teste
    const chave = hoje > prazo ? MSG_ASSINATURA.faixaAtrasoTerminou : MSG_ASSINATURA.faixaAtraso;
    return { texto: preencher(chave, { data: formatarData(prazo) }), tom: 'alerta' };
  }
  return null;
}
