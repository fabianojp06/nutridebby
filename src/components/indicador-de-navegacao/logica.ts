/**
 * Indicador de navegação (26/12/2026): uma barra fina no topo enquanto a próxima tela carrega, para quem toca num link e antes
 * ficava olhando a tela antiga parada. A lógica pura, sem DOM de verdade (testável com objetos de mentira). É só melhoria com
 * JavaScript: nada muda no servidor. Um `loading.tsx` NÃO serve para isso aqui: o Next passa a enviar a página antes de saber se
 * ela existe (um 404 vira 200, e os testes de segurança dependem do 404) e, sem JavaScript, o aviso "Carregando…" nunca é trocado
 * pelo conteúdo (o manual e a conversa precisam funcionar sem JS, RNF-443).
 */
export const NAVEGANDO = 'data-navegando';
/** Se nada avisar que a tela chegou, a barra some sozinha (um link que não navega, como um que só abre um menu). */
export const LIMITE_NAVEGACAO_MS = 10_000;

type Clique = { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };
type Ancora = { getAttribute(nome: string): string | null; target?: string; origin: string; pathname: string; search: string; hasAttribute(nome: string): boolean };
type Atual = { origin: string; pathname: string; search: string };

/** O toque que leva a OUTRA tela do sistema: botão principal sem teclas, mesmo endereço-base, rota de tela (não de API), e destino diferente do atual. */
export function ehNavegacaoInterna(c: Clique, a: Ancora, atual: Atual): boolean {
  if (c.button !== 0 || c.metaKey || c.ctrlKey || c.shiftKey || c.altKey) return false;
  const href = a.getAttribute('href');
  if (!href || href.startsWith('#')) return false;
  if (a.hasAttribute('download') || a.hasAttribute('data-sem-navegacao')) return false;
  if (a.target && a.target !== '_self') return false;
  if (a.origin !== atual.origin) return false;
  if (a.pathname.startsWith('/api/')) return false; // PDF e downloads: o endereço da tela não muda
  return a.pathname !== atual.pathname || a.search !== atual.search;
}

type Elemento = { setAttribute(nome: string, v: string): void; removeAttribute(nome: string): void };
export const comecar = (raiz: Elemento): void => raiz.setAttribute(NAVEGANDO, 'true');
export const terminar = (raiz: Elemento): void => raiz.removeAttribute(NAVEGANDO);
