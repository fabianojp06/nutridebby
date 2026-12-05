import { contraste } from '@/lib/tema/contraste';
import { corNoEscuro } from '@/lib/tema/marca-tema';
import type { Token } from '@/lib/tema/tokens';
import type { EstiloDoSite } from './constantes';

/**
 * Plano 28 (RN-567, SP-D43): os tokens de cada "Estilo do site", [claro, escuro]. Fonte única: o `globals.css` repete os
 * valores nos blocos `[data-estilo-site=…]` do fim do arquivo (`estilos.test.ts` confere os valores e o contraste). Cada
 * estilo define todos os tokens do visual V2 (`TOKENS`), para nada do site cair no token do painel sobre um fundo que não
 * é o dele. Puro e sem import de servidor.
 */
export const TOKENS_DO_ESTILO: Readonly<Record<EstiloDoSite, Readonly<Record<Token, readonly [string, string]>>>> = {
  claro: {
    fundo: ['#ffffff', '#0f1613'],
    cartao: ['#f4f7f5', '#17211d'],
    texto: ['#14211d', '#e6eeea'],
    suave: ['#4b5c55', '#a3b5ad'],
    borda: ['#d5e0da', '#26332e'],
    campo: ['#6f817a', '#7a8c84'],
    linha: ['#edf2ef', '#22302b'],
    link: ['#0f4f42', '#7fd4b9'],
    erro: ['#8f2f22', '#ff9c8f'],
    'erro-fundo': ['#fbe9e6', '#3a1d19'],
    aviso: ['#8a5306', '#f0b867'],
    'aviso-fundo': ['#fdf3e1', '#33270f'],
    ok: ['#1f6b45', '#7fd4b9'],
    'ok-fundo': ['#e4f2ea', '#15302a'],
    botao: ['#14211d', '#e6eeea'],
    'botao-texto': ['#ffffff', '#0f1613'],
  },
  verde: {
    fundo: ['#e3f1e8', '#0c1a14'],
    cartao: ['#ffffff', '#13261e'],
    texto: ['#10241b', '#e3f0e9'],
    suave: ['#3f5a4e', '#a0bbae'],
    borda: ['#c3dccd', '#24392f'],
    campo: ['#5f7a6d', '#789387'],
    linha: ['#e9f3ed', '#1c3228'],
    link: ['#0d4a3c', '#84dcc0'],
    erro: ['#8f2f22', '#ff9c8f'],
    'erro-fundo': ['#fbe9e6', '#3a1d19'],
    aviso: ['#7d4b05', '#f0b867'],
    'aviso-fundo': ['#fdf3e1', '#33270f'],
    ok: ['#1b5f3d', '#84dcc0'],
    'ok-fundo': ['#dff0e6', '#15302a'],
    botao: ['#10241b', '#e3f0e9'],
    'botao-texto': ['#ffffff', '#0c1a14'],
  },
  areia: {
    fundo: ['#f6efe3', '#17140f'],
    cartao: ['#fffdf9', '#221d16'],
    texto: ['#2a2118', '#efe7da'],
    suave: ['#5c4e3d', '#bcae99'],
    borda: ['#e3d6c2', '#382f24'],
    campo: ['#7d6d58', '#8a7c68'],
    linha: ['#f3ebde', '#2b241b'],
    link: ['#0f4f42', '#7fd4b9'],
    erro: ['#8f2f22', '#ff9c8f'],
    'erro-fundo': ['#fbe9e6', '#3a1d19'],
    aviso: ['#7d4b05', '#f0b867'],
    'aviso-fundo': ['#fbefd9', '#33270f'],
    ok: ['#1f6b45', '#7fd4b9'],
    'ok-fundo': ['#e6f1e6', '#15302a'],
    botao: ['#2a2118', '#efe7da'],
    'botao-texto': ['#ffffff', '#17140f'],
  },
};

const passa = (cor: string, estilo: EstiloDoSite, m: 0 | 1) =>
  contraste(cor, TOKENS_DO_ESTILO[estilo].fundo[m]) >= 4.5 && contraste(cor, TOKENS_DO_ESTILO[estilo].cartao[m]) >= 4.5;

/**
 * RN-567: a cor dos links do site. A cor do consultório (no escuro, `corNoEscuro`) quando passa de 4,5:1 contra o fundo e o
 * cartão do estilo; senão, o token de link do estilo. Vai no contêiner do estilo (`--nd-site-link-claro`/`-escuro`), que o
 * `globals.css` lê no `--nd-link` de cada bloco.
 */
export function corDoLinkNoSite(cor: string, estilo: EstiloDoSite): { claro: string; escuro: string } {
  const escuro = corNoEscuro(cor);
  return {
    claro: passa(cor, estilo, 0) ? cor : TOKENS_DO_ESTILO[estilo].link[0],
    escuro: passa(escuro, estilo, 1) ? escuro : TOKENS_DO_ESTILO[estilo].link[1],
  };
}
