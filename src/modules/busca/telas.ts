import type { ItemDaBusca } from './busca';

/**
 * Plano 28 (RN-590, SP-D35, SP-D71): o catálogo das telas do painel que a busca acha, em código (rótulos e sinônimos em
 * pt-BR não saem da árvore de rotas). Puro. `telas.test.ts` garante que todo `href` existe como `page.tsx` e que todo
 * destino do menu, do `DO_HUB` e dos `CARTOES` de Configurações está aqui ou em `FORA_DA_BUSCA`, com motivo.
 *
 * Ponto de extensão: o plano que criar tela nova no menu, no hub ou numa aba principal acrescenta a linha dela no fim do
 * grupo (só acrescentar). A recepção (Plano 26, T10b, RN-596) acha só as telas de `TELAS_DA_RECEPCAO`, todas em
 * `ROTAS_DA_RECEPCAO` (guarda em `telas.test.ts`); tela nova nasce só da nutricionista.
 */
export type PapelDaBusca = 'nutri' | 'recepcao';
/** As condições do menu (`itensDoMenu`): a tela só aparece com o recurso ligado. */
export type CondicaoDaTela = 'exames' | 'duvidas' | 'biblioteca';
export type TelasLigadas = Readonly<Record<CondicaoDaTela, boolean>>;

export type TelaDoPainel = {
  rotulo: string;
  href: string;
  /** O que aparece no detalhe ("Configurações › Perfil e marca"). */
  caminho: string;
  sinonimos: readonly string[];
  papeis: readonly PapelDaBusca[];
  condicao?: CondicaoDaTela;
  /** A recepção só acha com a permissão do Financeiro (como o item do menu, `itensDoMenu`). */
  exigeFinanceiro?: true;
};

const NUTRI: readonly PapelDaBusca[] = ['nutri'];
const tela = (rotulo: string, href: string, caminho: string, sinonimos: readonly string[], condicao?: CondicaoDaTela): TelaDoPainel => ({
  rotulo,
  href,
  caminho,
  sinonimos,
  papeis: NUTRI,
  ...(condicao ? { condicao } : {}),
});
const HUB = 'Configurações';

const TELAS_BASE: readonly TelaDoPainel[] = [
  // menu do painel (ITENS_DO_MENU, ITEM_EXAMES, ITEM_DUVIDAS) e as telas de ação mais procuradas
  tela('Início', '/painel', 'Início', ['página inicial', 'painel', 'seu dia', 'hoje']),
  tela('Pacientes', '/painel/pacientes', 'Pacientes', ['lista de pacientes', 'prontuário', 'prontuários', 'ficha', 'clientes']),
  tela('Novo paciente', '/painel/pacientes/novo', 'Pacientes › Novo paciente', ['cadastrar paciente', 'adicionar paciente', 'convidar paciente']),
  tela('Agenda', '/painel/agenda', 'Agenda', ['consultas', 'calendário', 'agendamentos']),
  tela('Nova consulta', '/painel/agenda/nova', 'Agenda › Nova consulta', ['marcar consulta', 'agendar', 'agendar consulta', 'retorno']),
  tela('Consultas sem registro de presença', '/painel/agenda/pendencias', 'Agenda › Consultas sem registro de presença', ['presença', 'falta', 'faltas', 'compareceu', 'pendências da agenda']),
  tela('Diários', '/painel/diarios', 'Diários', ['diário alimentar', 'diário', 'refeições dos pacientes', 'fotos das refeições']),
  tela('Exames recebidos', '/painel/exames-recebidos', 'Exames recebidos', ['exames enviados', 'exames dos pacientes', 'laudos recebidos'], 'exames'),
  tela('Dúvidas dos pacientes', '/painel/duvidas', 'Dúvidas dos pacientes', ['IA Nutri', 'perguntas dos pacientes', 'dúvidas'], 'duvidas'),
  tela('Conteúdos', '/painel/conteudos', 'Conteúdos', ['vídeos', 'receitas', 'orientações', 'biblioteca', 'materiais']),
  // Plano 20 PR 2 (já na main): o Financeiro e as seções dele (desvio registrado: o plano deixava para a T10d)
  tela('Financeiro', '/painel/financeiro', 'Financeiro', ['resumo financeiro', 'caixa', 'saldo', 'dinheiro', 'faturamento']),
  tela('Lançamentos', '/painel/financeiro/lancamentos', 'Financeiro › Lançamentos', ['entradas', 'saídas', 'despesas', 'recebimentos', 'novo lançamento']),
  tela('Pagamentos pendentes', '/painel/financeiro/pendencias', 'Financeiro › Pagamentos pendentes', ['a receber', 'cobrança', 'cobranças', 'inadimplência', 'pendências financeiras']),
  tela('Relatórios do Financeiro', '/painel/financeiro/relatorios', 'Financeiro › Relatórios', ['relatório financeiro', 'fluxo de caixa', 'CSV', 'exportar lançamentos']),
  tela('Configurações do Financeiro', '/painel/financeiro/configuracoes', 'Financeiro › Configurações', ['valor da consulta', 'saldo inicial', 'categorias', 'formas de pagamento']),
  // hub "Configurações" (CARTOES) e as abas das telas dele
  tela('Configurações', '/painel/configuracoes', HUB, ['ajustes', 'preferências', 'tema', 'modo escuro', 'aparência']),
  tela('Perfil e marca', '/painel/configuracoes/perfil', `${HUB} › Perfil e marca`, ['logo', 'logotipo', 'cor', 'CRN', 'fuso', 'fuso horário', 'nome profissional', 'marca', 'dados para documentos', 'regras da agenda', 'endereço do consultório']),
  tela('Horários de atendimento', '/painel/agenda/horarios', `${HUB} › Horários de atendimento`, ['bloqueio', 'bloqueios', 'férias', 'folga', 'expediente', 'dias de atendimento']),
  tela('WhatsApp', '/painel/whatsapp', `${HUB} › WhatsApp`, ['zap', 'número do consultório', 'conectar WhatsApp', 'QR code']),
  tela('Alimentos', '/painel/alimentos', `${HUB} › Alimentos`, ['TACO', 'tabela de alimentos', 'tabela nutricional', 'meus alimentos']),
  tela('Modelos de plano', '/painel/planos/modelos', `${HUB} › Modelos de plano`, ['plano alimentar', 'modelo de dieta', 'dieta', 'cardápio']),
  tela('Biblioteca NutriDeby', '/painel/planos/biblioteca', `${HUB} › Modelos de plano › Biblioteca NutriDeby`, ['planos prontos', 'biblioteca de planos', 'plano pronto', 'dieta pronta'], 'biblioteca'),
  tela('Modelos de anamnese', '/painel/anamnese/modelos', `${HUB} › Modelos de anamnese`, ['anamnese', 'primeira consulta', 'perguntas da primeira consulta']),
  tela('Segurança', '/conta/seguranca', `${HUB} › Segurança`, ['senha', 'trocar senha', 'verificação em duas etapas', '2FA', 'autenticação']),
  // Plano 22 PR 1 e PR 2 (já na main): cartão "Exames" e as duas seções dele
  tela('Catálogo de exames', '/painel/exames/catalogo', `${HUB} › Exames › Catálogo`, ['exames', 'faixas de referência', 'valores de referência', 'laboratório', 'hemograma']),
  tela('Modelos de solicitação', '/painel/exames/modelos', `${HUB} › Exames › Modelos de solicitação`, ['solicitação de exames', 'pedido de exames', 'pedir exames']),
  // Plano 29, 25, 26, 23, 22 e 27 (já na main quando o PR 1 do 28 entrou): as telas novas do menu e do hub (T10d antecipada: a
  // guarda inversa de `telas.test.ts` exige uma decisão por destino)
  tela('Tarefas', '/painel/tarefas', 'Tarefas', ['afazeres', 'lembretes', 'pendências', 'o que fazer hoje', 'tarefa']),
  tela('Nova tarefa', '/painel/tarefas/nova', 'Tarefas › Nova tarefa', ['criar tarefa', 'adicionar tarefa', 'lembrar de']),
  tela('Notas do consultório', '/painel/tarefas/notas', 'Tarefas › Notas', ['anotações', 'notas', 'bloco de notas', 'recados internos']),
  tela('Mensagens', '/painel/mensagens', 'Mensagens', ['chat', 'conversas', 'conversa com paciente', 'mensagens dos pacientes', 'WhatsApp do app']),
  tela('Recados', '/painel/mensagens/recados', 'Mensagens › Recados', ['aviso aos pacientes', 'comunicado', 'histórico de recados']),
  tela('Novo recado', '/painel/mensagens/recados/novo', 'Mensagens › Novo recado', ['enviar recado', 'aviso para todos', 'comunicado aos pacientes']),
  tela('Relatórios', '/painel/relatorios', 'Relatórios', ['indicadores', 'números do consultório', 'estatísticas', 'resultados', 'ranking']),
  tela('Solicitações de consulta', '/painel/agenda/solicitacoes', 'Agenda › Solicitações', ['pedidos de consulta', 'aceitar pedido', 'recusar pedido', 'pedidos de agendamento']),
  tela('Aniversariantes', '/painel/agenda/aniversariantes', 'Agenda › Aniversariantes', ['aniversário', 'parabéns', 'mensagem de aniversário']),
  tela('Atendimento por mensagens', '/painel/configuracoes/mensagens', `${HUB} › Atendimento por mensagens`, ['horário do chat', 'liberar conversa', 'aviso por e-mail das mensagens', 'telenutrição']),
  tela('Locais de atendimento', '/painel/agenda/locais', `${HUB} › Locais de atendimento`, ['consultório', 'sala', 'videoconferência', 'onde atendo', 'endereço']),
  // Plano 26 (PR 4): a Equipe, ligada com `EQUIPE_LIGADA` (RE-D52); só da nutricionista
  tela('Equipe', '/painel/configuracoes/equipe', `${HUB} › Equipe`, ['recepção', 'recepcionista', 'convidar recepcionista', 'equipe do consultório', 'acesso da recepção', 'permissão do Financeiro']),
  tela('Itens salvos de prescrição', '/painel/prescricao/itens', `${HUB} › Prescrição`, ['suplementos', 'fitoterápicos', 'manipulados', 'prescrição', 'receita']),
  tela('Modelos de prescrição', '/painel/prescricao/modelos', `${HUB} › Prescrição › Modelos`, ['modelo de receita', 'receita pronta', 'fórmula']),
  tela('Questionários pré-consulta', '/painel/questionarios', `${HUB} › Questionários pré-consulta`, ['questionário', 'formulário antes da consulta', 'envio automático do questionário', 'pré-consulta']),
  tela('Modelos de metas', '/painel/metas', `${HUB} › Modelos de metas`, ['metas', 'metas do paciente', 'hábitos', 'objetivos do paciente']),
  tela('Formulários para imprimir', '/painel/configuracoes/formularios', `${HUB} › Formulários para imprimir`, ['formulário em branco', 'ficha em branco', 'anamnese para imprimir', 'folha de avaliação', 'questionário em branco', 'pdf em branco']),
  tela('Site profissional', '/painel/site', `${HUB} › Site profissional`, ['meu site', 'página pública', 'apresentação', 'foto do site', 'publicar site']),
  tela('Opiniões dos pacientes', '/painel/site/opinioes', `${HUB} › Site profissional › Opiniões`, ['avaliações', 'depoimentos', 'responder opinião', 'moderar opiniões', 'nota dos pacientes']),
  // T10d: telas e abas que entraram depois do PR 1 (Planos 23, 25, 26 e 28), conferidas contra as `page.tsx` de src/app/painel
  tela('Imprimir agenda', '/painel/agenda/imprimir', 'Agenda › Imprimir', ['agenda em papel', 'imprimir o dia', 'agenda do dia para imprimir', 'pdf da agenda']),
  tela('Nova conversa', '/painel/mensagens/nova', 'Mensagens › Nova conversa', ['começar conversa', 'escolher paciente para conversar', 'iniciar conversa']),
  tela('Prévia do site', '/painel/site/previa', `${HUB} › Site profissional › Prévia`, ['ver como o site fica', 'pré-visualizar site', 'visualizar site']),
  tela('Relatório de atendimentos', '/painel/relatorios/atendimentos', 'Relatórios › Atendimentos', ['consultas realizadas', 'atendimentos do mês', 'atendimentos por período']),
  tela('Relatório de planos alimentares', '/painel/relatorios/planos', 'Relatórios › Planos alimentares', ['planos criados', 'planos por período', 'relatório de dietas']),
  tela('Relatório da agenda', '/painel/relatorios/agenda', 'Relatórios › Agenda', ['taxa de faltas', 'faltas e cancelamentos', 'ocupação da agenda', 'consultas por período']),
  tela('Relatório de receitas', '/painel/relatorios/financeiro', 'Relatórios › Financeiro', ['receita por período', 'faturamento por mês', 'recebimentos no período']),
  tela('Ranking de pacientes', '/painel/relatorios/ranking', 'Relatórios › Ranking', ['mais consultas', 'maior receita', 'pacientes que mais consultam']),
  // PD-135 (RN-NPS-11): a pesquisa de satisfação, só da nutricionista (fora de TELAS_DA_RECEPCAO)
  tela('Satisfação dos pacientes (NPS)', '/painel/relatorios/nps', 'Relatórios › Satisfação (NPS)', ['NPS', 'pesquisa de satisfação', 'satisfação dos pacientes', 'nota de recomendação', 'promotores e detratores']),
  // Plano 19 (§4.6, US-232, US-237, US-238): a biblioteca do plano alimentar, cartões do hub Configurações (só a nutricionista)
  tela('Perfis de referência', '/painel/planos/referencias', `${HUB} › Perfis de referência`, ['metas de nutrientes', 'valores de referência', 'DRI', 'ingestão recomendada', 'micronutrientes']),
  tela('Minhas refeições', '/painel/planos/refeicoes', `${HUB} › Minhas refeições`, ['refeições prontas', 'refeição salva', 'carregar refeição', 'modelo de refeição']),
  tela('Listas de substituição', '/painel/planos/listas', `${HUB} › Listas de substituição`, ['trocas', 'equivalentes', 'substituições', 'grupos de alimentos', 'lista de trocas']),
  // Plano 29 (T8b, TN-D75): o Google Agenda (só a nutricionista; a recepção não vê a integração)
  tela('Google Agenda', '/painel/configuracoes/google-agenda', `${HUB} › Google Agenda`, ['agenda do Google', 'sincronizar agenda', 'conectar Google', 'horários no Google', 'Google Calendar']),
  // Planos e Cobrança (E1-06): só a nutricionista
  tela('Plano e cobrança', '/painel/configuracoes/plano', `${HUB} › Plano e cobrança`, ['plano', 'assinatura', 'cobrança', 'mensalidade', 'limite de pacientes', 'Essencial', 'Consultório Completo']),
  // PD-136: as lâminas com a marca (galeria dos modelos; a edição de cada modelo se alcança por ela), só a nutricionista
  tela('Lâminas com a marca', '/painel/conteudos/laminas', 'Conteúdos › Lâminas com a marca', ['lâmina', 'folheto', 'material educativo', 'material impresso', 'infográfico', 'orientação em PDF']),
  // menu da conta
  tela('Manual do NutriDeby', '/painel/ajuda', 'Menu da conta › Manual', ['ajuda', 'manual', 'tutorial', 'como usar', 'guia']),
  // Planos e Cobrança (E2-06): a exportação completa do consultório, cartão do hub (só a nutricionista; fora do painel)
  tela('Exportação completa', '/conta/exportacao-completa', `${HUB} › Exportação completa`, ['exportar tudo', 'baixar todos os dados', 'backup', 'cópia dos dados', 'exportação do consultório']),
];

/**
 * RN-596 (T10b): as telas que a recepção acha, por `href` — o menu dela (Início, Pacientes, Agenda, Financeiro, Relatórios),
 * as telas de ação do cadastro e da agenda e o manual. Todas estão em `ROTAS_DA_RECEPCAO` (a guarda de `telas.test.ts` confere
 * nos dois sentidos). Só acrescentar quando a rota entrar lá. Telas do Financeiro: só com a permissão (`exigeFinanceiro`).
 */
export const TELAS_DA_RECEPCAO: readonly string[] = [
  '/painel',
  '/painel/pacientes',
  '/painel/pacientes/novo',
  '/painel/agenda',
  '/painel/agenda/nova',
  '/painel/agenda/pendencias',
  '/painel/agenda/solicitacoes',
  '/painel/agenda/imprimir',
  '/painel/relatorios/agenda',
  '/painel/financeiro',
  '/painel/financeiro/lancamentos',
  '/painel/financeiro/pendencias',
  '/painel/financeiro/relatorios',
  '/painel/relatorios/financeiro',
  '/painel/relatorios',
  '/painel/ajuda',
];
const COM_FINANCEIRO: readonly string[] = ['/painel/financeiro', '/painel/financeiro/lancamentos', '/painel/financeiro/pendencias', '/painel/financeiro/relatorios', '/painel/relatorios/financeiro'];

/**
 * Sinônimos que só a nutricionista usa (revisão da Fase B do Plano 28, PM-R15): a recepção não tem prontuário, convite do app,
 * Cobrança da consulta (RE-D61) nem Ranking (RE-D36); procurar por essas palavras não pode levá-la a uma tela com outro nome.
 */
const SINONIMOS_SO_DA_NUTRI: Readonly<Record<string, readonly string[]>> = {
  '/painel/pacientes': ['prontuário', 'prontuários', 'ficha'],
  '/painel/pacientes/novo': ['convidar paciente'],
  '/painel/financeiro/pendencias': ['cobrança', 'cobranças'],
  '/painel/relatorios': ['ranking'],
};
const sinonimosPara = (t: TelaDoPainel, papel: PapelDaBusca): readonly string[] =>
  papel === 'recepcao' ? t.sinonimos.filter((x) => !(SINONIMOS_SO_DA_NUTRI[t.href] ?? []).includes(x)) : t.sinonimos;

/** O catálogo: as telas da nutricionista, com `recepcao` em `papeis` só nas de `TELAS_DA_RECEPCAO`. */
export const TELAS_DO_PAINEL: readonly TelaDoPainel[] = TELAS_BASE.map((t) =>
  TELAS_DA_RECEPCAO.includes(t.href) ? { ...t, papeis: ['nutri', 'recepcao'], ...(COM_FINANCEIRO.includes(t.href) ? { exigeFinanceiro: true as const } : {}) } : t,
);

/**
 * SP-D71: destinos do menu, do `DO_HUB` ou dos `CARTOES` que ficam fora do catálogo, com o motivo (a guarda inversa de
 * `telas.test.ts` exige motivo).
 */
export const FORA_DA_BUSCA: Readonly<Record<string, string>> = {
  '/painel/prescricao': 'Prefixo do DO_HUB (marca "Configurações" nas telas de prescrição), não é página: as telas são "Itens salvos de prescrição" e "Modelos de prescrição".',
  '/painel/exames':
    'Prefixo do DO_HUB (marca "Configurações" nas telas de exames), não é página: as telas são "Catálogo de exames" (/painel/exames/catalogo) e "Modelos de solicitação" (/painel/exames/modelos), que estão no catálogo.',
  // T10d: páginas de `src/app/painel` que não são destino de busca (a guarda de página de `telas.test.ts` exige uma decisão por página estática)
  '/painel/busca': 'A própria página de resultados da busca.',
  '/painel/dpa': 'Aceite do contrato (DPA): a nutricionista cai nela sozinha quando falta; não é tela para procurar.',
  '/painel/contrato-pendente': 'Aviso da recepção quando o contrato do consultório está pendente; não é tela para procurar.',
  '/painel/sem-permissao': 'Aviso de recusa de acesso; não é tela para procurar.',
  '/painel/relatorios/imprimir': 'Versão para impressão de uma seção dos Relatórios (precisa de ?secao e do período); o destino é a seção, que está no catálogo.',
};

/** Sem acento e sem diferença de maiúsculas, como o `unaccent(…) ilike` do banco (aqui, para o catálogo em código). */
export const semAcento = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Um espaço antes de cada palavra: `' ' + termo` dentro dele = alguma palavra começa com o termo. */
const palavras = (s: string) => ` ${s.replace(/[^\p{L}\p{N}]+/gu, ' ')}`;

/**
 * 0: rótulo igual; 1: rótulo começa com o termo; 2: uma palavra do rótulo começa com ele; 3: uma palavra de um sinônimo
 * começa com ele; 4 e 5: o termo no meio de uma palavra do rótulo ou de um sinônimo ("logo" em "Catálogo" fica depois do
 * sinônimo "logo" de "Perfil e marca"); null: não acha.
 */
function pontos(t: TelaDoPainel, termo: string, papel: PapelDaBusca): number | null {
  const r = semAcento(t.rotulo);
  const s = sinonimosPara(t, papel).map(semAcento);
  const inicio = ` ${termo}`;
  if (r === termo) return 0;
  if (r.startsWith(termo)) return 1;
  if (palavras(r).includes(inicio)) return 2;
  if (s.some((x) => palavras(x).includes(inicio))) return 3;
  if (r.includes(termo)) return 4;
  return s.some((x) => x.includes(termo)) ? 5 : null;
}

/** As telas que casam com o termo (já normalizado), para o papel e com os recursos ligados; na ordem dos pontos e do catálogo. */
export function telasDaBusca(termo: string, o: { papel: PapelDaBusca; ligadas: TelasLigadas; limite: number; financeiro?: boolean }): ItemDaBusca[] {
  // `financeiro` só vale para a recepção (a nutricionista sempre tem); ausente = sem a permissão (falha fechada)
  const t = semAcento(termo);
  if (!t) return [];
  return TELAS_DO_PAINEL.flatMap((tela, i) => {
    if (!tela.papeis.includes(o.papel) || (tela.condicao && !o.ligadas[tela.condicao]) || (tela.exigeFinanceiro && o.papel === 'recepcao' && o.financeiro !== true)) return [];
    const p = pontos(tela, t, o.papel);
    return p === null ? [] : [{ p, i, tela }];
  })
    .sort((a, b) => a.p - b.p || a.i - b.i)
    .slice(0, o.limite)
    .map(({ tela }) => ({ rotulo: tela.rotulo, detalhe: tela.caminho, href: tela.href }));
}

/** SP-D71: os destinos que não estão no catálogo nem em `FORA_DA_BUSCA` (sem repetição). */
export function hrefsSemDecisao(hrefs: Iterable<string>): string[] {
  const decididos = new Set([...TELAS_DO_PAINEL.map((t) => t.href), ...Object.keys(FORA_DA_BUSCA)]);
  return [...new Set(hrefs)].filter((h) => !decididos.has(h));
}
