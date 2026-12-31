/**
 * D20: os itens do topo. O resto das configurações fica no hub "Configurações". Puro (o MenuPainel é cliente). Plano 20
 * (RN-327): "Financeiro" para toda nutricionista, entre "Conteúdos" e "Configurações", sem contador. Plano 26 (§4.1):
 * "Relatórios" entre "Financeiro" e "Configurações".
 */
export const ITENS_DO_MENU = [
  { href: '/painel', rotulo: 'Início' },
  { href: '/painel/pacientes', rotulo: 'Pacientes' },
  { href: '/painel/agenda', rotulo: 'Agenda' },
  { href: '/painel/diarios', rotulo: 'Diários' },
  { href: '/painel/conteudos', rotulo: 'Conteúdos' },
  { href: '/painel/financeiro', rotulo: 'Financeiro' },
  // Plano 26 (§4.1): "Relatórios" entre "Financeiro" e "Configurações"; marca também a página de impressão
  { href: '/painel/relatorios', rotulo: 'Relatórios' },
  { href: '/painel/configuracoes', rotulo: 'Configurações' },
] as const;

/** Plano 12 (D11): "Exames recebidos" — 5º item, só com o recebimento ligado ou com envio aguardando (o layout decide). */
export const ITEM_EXAMES = { href: '/painel/exames-recebidos', rotulo: 'Exames recebidos' } as const;

/**
 * Plano 25 (§4.1, CH-D14): "Mensagens" — sempre na sessão `nutri`, no lugar de "Dúvidas dos pacientes" (Plano 15) e na
 * mesma posição, antes de "Conteúdos". A fila das dúvidas virou a aba "Dúvidas da IA Nutri" de Mensagens (a rota
 * /painel/duvidas fica e marca "Mensagens").
 */
export const ITEM_MENSAGENS = { href: '/painel/mensagens', rotulo: 'Mensagens' } as const;

/** Plano 29 (RN-606): "Tarefas" — logo depois de "Agenda", com o número das atrasadas e das de hoje (o layout decide). */
export const ITEM_TAREFAS = { href: '/painel/tarefas', rotulo: 'Tarefas' } as const;

type ItemDoMenu = { href: string; rotulo: string };

/**
 * Plano 26 (RN-514, §4.1): o menu da recepção — Início, Pacientes, Agenda, Financeiro (só com a permissão) e Relatórios, na
 * ordem do menu da nutricionista. Nunca Diários, Exames recebidos, Mensagens, Tarefas, Conteúdos e Configurações; os
 * contadores clínicos nem são lidos para ela (layout.tsx). Item novo de outro plano fica fora do menu dela por padrão.
 */
export const ITENS_DA_RECEPCAO: readonly string[] = ['/painel', '/painel/pacientes', '/painel/agenda', '/painel/financeiro', '/painel/relatorios'];

/**
 * Os itens do topo. TN-D55 (Plano 29): os itens opcionais entram por âncora de `href`, nunca por índice — com "Tarefas" no
 * índice 3, um `slice(0, 4)` poria "Exames recebidos" antes de "Diários" —, e a ordem vale com qualquer lista fixa (com ou
 * sem "Financeiro" do Plano 20, com "Relatórios" do Plano 26 no meio): "Tarefas" logo depois de `/painel/agenda`, "Exames
 * recebidos" logo depois de `/painel/diarios`, "Mensagens" (Plano 25) logo antes de `/painel/conteudos`. Sem a âncora na
 * lista, o item vai para o fim. `papel` e `financeiro` (Plano 26): sem o papel, o menu da nutricionista, como antes; na
 * recepção, `exames`, `mensagens` e `tarefas` são ignorados.
 */
export function itensDoMenu(
  o: { exames: boolean; mensagens?: boolean; tarefas?: boolean; papel?: 'nutri' | 'recepcao'; financeiro?: boolean },
  fixos: readonly ItemDoMenu[] = ITENS_DO_MENU,
): ItemDoMenu[] {
  if (o.papel === 'recepcao') return fixos.filter((i) => ITENS_DA_RECEPCAO.includes(i.href) && (i.href !== '/painel/financeiro' || o.financeiro === true));
  const itens: ItemDoMenu[] = [...fixos];
  const inserir = (item: ItemDoMenu, ancora: string, depois: boolean) => {
    const i = itens.findIndex((x) => x.href === ancora);
    itens.splice(i < 0 ? itens.length : depois ? i + 1 : i, 0, item);
  };
  if (o.tarefas) inserir(ITEM_TAREFAS, '/painel/agenda', true);
  if (o.exames) inserir(ITEM_EXAMES, '/painel/diarios', true);
  if (o.mensagens) inserir(ITEM_MENSAGENS, '/painel/conteudos', false);
  return itens;
}

/** US-162: "Exames recebidos (3)"; Plano 25 (RN-459): "Mensagens (2)"; Plano 29: "Tarefas (2)"; sem pendentes, só o nome. */
export const rotuloDoItem = (rotulo: string, contador: number): string => (contador > 0 ? `${rotulo} (${contador})` : rotulo);

/** Telas que moram no hub "Configurações" (o item fica marcado nelas). Plano 27: os questionários pré-consulta e os modelos de metas. */
/** Plano 22 (EP-D51): `/painel/exames` (catálogo e modelos de solicitação) no fim; `/painel/exames-recebidos` não casa (`dentro`). */
/** Plano 22 (T10b, EP-D51): `/painel/prescricao` (itens salvos e modelos de prescrição) no fim; Plano 27: `/painel/questionarios` (modelos de questionário pré-consulta); Plano 28 (§4.1): `/painel/site` no fim (o editor, as opiniões e a prévia marcam "Configurações"). */
const DO_HUB = ['/painel/configuracoes', '/painel/whatsapp', '/painel/alimentos', '/painel/planos/modelos', '/painel/planos/biblioteca', '/painel/anamnese/modelos', '/painel/exames', '/painel/prescricao', '/painel/questionarios', '/painel/metas', '/painel/site'];
const dentro = (caminho: string, base: string) => caminho === base || caminho.startsWith(`${base}/`);

export function itemAtual(caminho: string): string | null {
  if (caminho === '/painel') return '/painel';
  // Plano 26 (§4.1): o cadastro do paciente pela recepção (/painel/cadastro/{id}) é da lista de pacientes
  if (caminho.startsWith('/painel/cadastro/')) return '/painel/pacientes';
  if (DO_HUB.some((b) => dentro(caminho, b))) return '/painel/configuracoes';
  // Plano 25 (CH-D14): a fila "Dúvidas da IA Nutri" é uma aba de Mensagens
  if (dentro(caminho, '/painel/duvidas')) return ITEM_MENSAGENS.href;
  return [...ITENS_DO_MENU, ITEM_EXAMES, ITEM_MENSAGENS, ITEM_TAREFAS].find((i) => i.href !== '/painel' && dentro(caminho, i.href))?.href ?? null;
}

/**
 * Classes do item do menu. O ativo é pílula na cor do consultório E sublinhado em negrito: no escuro, a pílula (sempre a
 * cor original da marca) fica entre 1,3 e 2,6:1 contra o cartão, então a forma do texto é o sinal que não é cor
 * (WCAG 1.4.1/1.4.11), como nas abas do prontuário e na barra do portal.
 */
export function classeDoItem(ativo: boolean): string {
  const base = 'inline-flex min-h-11 items-center rounded-full px-3';
  return ativo
    ? `${base} bg-destaque font-semibold text-white underline decoration-2 underline-offset-4`
    : `${base} font-medium text-suave hover:bg-linha hover:text-texto`;
}

/** Avatar da conta (MenuConta) e círculo da marca sem logo (CabecalhoPainel): as duas primeiras palavras do nome. */
export function iniciais(nome: string): string {
  return nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}
