/**
 * D20: os itens do topo. O resto das configurações fica no hub "Configurações". Puro (o MenuPainel é cliente). Plano 20
 * (RN-327): "Financeiro" para toda nutricionista, entre "Conteúdos" e "Configurações", sem contador.
 */
export const ITENS_DO_MENU = [
  { href: '/painel', rotulo: 'Início' },
  { href: '/painel/pacientes', rotulo: 'Pacientes' },
  { href: '/painel/agenda', rotulo: 'Agenda' },
  { href: '/painel/diarios', rotulo: 'Diários' },
  { href: '/painel/conteudos', rotulo: 'Conteúdos' },
  { href: '/painel/financeiro', rotulo: 'Financeiro' },
  { href: '/painel/configuracoes', rotulo: 'Configurações' },
] as const;

/** Plano 12 (D11): "Exames recebidos" — 5º item, só com o recebimento ligado ou com envio aguardando (o layout decide). */
export const ITEM_EXAMES = { href: '/painel/exames-recebidos', rotulo: 'Exames recebidos' } as const;

/** Plano 15 (US-175): "Dúvidas dos pacientes" — com a IA Nutri ativada ou com dúvida aberta (o layout decide), antes de "Conteúdos". */
export const ITEM_DUVIDAS = { href: '/painel/duvidas', rotulo: 'Dúvidas dos pacientes' } as const;

/** Plano 29 (RN-606): "Tarefas" — logo depois de "Agenda", com o número das atrasadas e das de hoje (o layout decide). */
export const ITEM_TAREFAS = { href: '/painel/tarefas', rotulo: 'Tarefas' } as const;

type ItemDoMenu = { href: string; rotulo: string };

/**
 * Os itens do topo. TN-D55 (Plano 29): os itens opcionais entram por âncora de `href`, nunca por índice — com "Tarefas" no
 * índice 3, um `slice(0, 4)` poria "Exames recebidos" antes de "Diários" —, e a ordem vale com qualquer lista fixa (com ou
 * sem "Financeiro" do Plano 20, com "Relatórios" do Plano 26 no meio): "Tarefas" logo depois de `/painel/agenda`, "Exames
 * recebidos" logo depois de `/painel/diarios`, "Dúvidas" logo antes de `/painel/conteudos`. Sem a âncora na lista, o item
 * vai para o fim.
 */
export function itensDoMenu(o: { exames: boolean; duvidas?: boolean; tarefas?: boolean }, fixos: readonly ItemDoMenu[] = ITENS_DO_MENU): ItemDoMenu[] {
  const itens: ItemDoMenu[] = [...fixos];
  const inserir = (item: ItemDoMenu, ancora: string, depois: boolean) => {
    const i = itens.findIndex((x) => x.href === ancora);
    itens.splice(i < 0 ? itens.length : depois ? i + 1 : i, 0, item);
  };
  if (o.tarefas) inserir(ITEM_TAREFAS, '/painel/agenda', true);
  if (o.exames) inserir(ITEM_EXAMES, '/painel/diarios', true);
  if (o.duvidas) inserir(ITEM_DUVIDAS, '/painel/conteudos', false);
  return itens;
}

/** US-162: "Exames recebidos (3)"; US-175: "Dúvidas dos pacientes (2)"; Plano 29: "Tarefas (2)"; sem pendentes, só o nome. */
export const rotuloDoItem = (rotulo: string, contador: number): string => (contador > 0 ? `${rotulo} (${contador})` : rotulo);

/** Telas que moram no hub "Configurações" (o item fica marcado nelas). */
/** Plano 22 (EP-D51): `/painel/exames` (catálogo e modelos de solicitação) no fim; `/painel/exames-recebidos` não casa (`dentro`). */
const DO_HUB = ['/painel/configuracoes', '/painel/whatsapp', '/painel/alimentos', '/painel/planos/modelos', '/painel/anamnese/modelos', '/painel/exames'];
const dentro = (caminho: string, base: string) => caminho === base || caminho.startsWith(`${base}/`);

export function itemAtual(caminho: string): string | null {
  if (caminho === '/painel') return '/painel';
  if (DO_HUB.some((b) => dentro(caminho, b))) return '/painel/configuracoes';
  return [...ITENS_DO_MENU, ITEM_EXAMES, ITEM_DUVIDAS, ITEM_TAREFAS].find((i) => i.href !== '/painel' && dentro(caminho, i.href))?.href ?? null;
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
