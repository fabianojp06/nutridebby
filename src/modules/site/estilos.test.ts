import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contraste } from '@/lib/tema/contraste';
import { corNoEscuro } from '@/lib/tema/marca-tema';
import { PARES, TOKENS, type Token } from '@/lib/tema/tokens';
import { COR_PADRAO } from '@/modules/plataforma/marca-constantes';
import { ESTILOS_DO_SITE } from './constantes';
import { corDoLinkNoSite, TOKENS_DO_ESTILO } from './estilos';

/**
 * Plano 28 (RN-567, SP-D43): os três estilos do site, claro e escuro. Texto ≥ 4,5:1 e componentes (borda de campo, foco)
 * ≥ 3:1 sobre o fundo e o cartão de cada estilo; a cor do consultório nos links só quando passa contra o fundo do estilo
 * (senão, o token de link do estilo); o `globals.css` repete os valores no fim do arquivo, com a variante escura escolhida
 * na conta (`data-tema="escuro"`) e a do aparelho (`data-tema="sistema"`); os campos do formulário dentro do site usam o
 * cartão e o texto do estilo (revisão da T6a).
 */
const MODOS = [0, 1] as const;
const NOME_DO_MODO = ['claro', 'escuro'] as const;
/** Os pares do painel e os do site: o texto, os links, o erro, o aviso e o ok também ficam direto sobre o fundo do estilo. */
const PARES_DO_SITE: readonly { texto: Token; fundo: Token; minimo: number }[] = [
  ...PARES,
  { texto: 'link', fundo: 'fundo', minimo: 4.5 },
  { texto: 'erro', fundo: 'fundo', minimo: 4.5 },
  { texto: 'aviso', fundo: 'fundo', minimo: 4.5 },
  { texto: 'ok', fundo: 'fundo', minimo: 4.5 },
];

/** PRNG com semente (o mesmo de tema.test.ts): o teste de propriedade é reproduzível. */
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(2028);
/** Toda cor que o perfil aceita (≥ 4,5 com branco, `perfilSchema`). */
const CORES = [
  COR_PADRAO,
  ...Array.from({ length: 3000 }, () => `#${Math.floor(rnd() * 0xffffff).toString(16).padStart(6, '0')}`).filter((c) => contraste(c, '#ffffff') >= 4.5),
];

describe('estilos do site: contraste (RN-567)', () => {
  it('cada estilo define todos os tokens do visual V2', () => {
    for (const e of ESTILOS_DO_SITE) expect(Object.keys(TOKENS_DO_ESTILO[e]).sort(), e).toEqual(Object.keys(TOKENS).sort());
  });

  it.each(ESTILOS_DO_SITE.flatMap((e) => MODOS.flatMap((m) => PARES_DO_SITE.map((p) => [e, NOME_DO_MODO[m], p.texto, p.fundo, p.minimo, m] as const))))(
    '%s, %s: %s sobre %s ≥ %d',
    (e, _modo, texto, fundo, minimo, m) => {
      expect(contraste(TOKENS_DO_ESTILO[e][texto][m], TOKENS_DO_ESTILO[e][fundo][m])).toBeGreaterThanOrEqual(minimo);
    },
  );

  it('há cores suficientes no teste de propriedade', () => expect(CORES.length).toBeGreaterThan(500));

  it('links: a cor do consultório (ou o token do estilo, quando ela reprova) tem ≥ 4,5 sobre o fundo e o cartão, nos dois modos', () => {
    for (const e of ESTILOS_DO_SITE) {
      for (const c of CORES) {
        const l = corDoLinkNoSite(c, e);
        for (const m of MODOS) {
          const cor = m === 0 ? l.claro : l.escuro;
          expect(contraste(cor, TOKENS_DO_ESTILO[e].fundo[m]), `${e} ${NOME_DO_MODO[m]} ${c} → ${cor}`).toBeGreaterThanOrEqual(4.5);
          expect(contraste(cor, TOKENS_DO_ESTILO[e].cartao[m]), `${e} ${NOME_DO_MODO[m]} ${c} → ${cor}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('links: usa a cor do consultório quando ela passa e o token do estilo quando reprova', () => {
    // a cor padrão passa no claro de todos os estilos; no escuro do estilo "Claro" (o fundo do painel), a variante clara
    // dela (corNoEscuro); no verde e na areia escuros, corNoEscuro só fica se passar contra o fundo e o cartão do estilo,
    // senão vale o token de link do estilo — a asserção calcula o contraste e não fixa qual dos dois sai
    for (const e of ESTILOS_DO_SITE) expect(corDoLinkNoSite(COR_PADRAO, e).claro).toBe(COR_PADRAO);
    expect(corDoLinkNoSite(COR_PADRAO, 'claro').escuro).toBe(corNoEscuro(COR_PADRAO));
    for (const e of ['verde', 'areia'] as const) {
      const escuro = corNoEscuro(COR_PADRAO);
      const passa = contraste(escuro, TOKENS_DO_ESTILO[e].fundo[1]) >= 4.5 && contraste(escuro, TOKENS_DO_ESTILO[e].cartao[1]) >= 4.5;
      expect(corDoLinkNoSite(COR_PADRAO, e).escuro).toBe(passa ? escuro : TOKENS_DO_ESTILO[e].link[1]);
    }
    // #767676 tem 4,54 com o branco (o perfil aceita), mas reprova sobre o verde-claro e o bege: o token de link do estilo
    expect(contraste('#767676', TOKENS_DO_ESTILO.verde.fundo[0])).toBeLessThan(4.5);
    expect(corDoLinkNoSite('#767676', 'verde').claro).toBe(TOKENS_DO_ESTILO.verde.link[0]);
    expect(corDoLinkNoSite('#767676', 'areia').claro).toBe(TOKENS_DO_ESTILO.areia.link[0]);
  });

  it('foco (a cor do consultório; no escuro, corNoEscuro) e botões têm ≥ 3:1 contra o fundo e o cartão de cada estilo', () => {
    for (const e of ESTILOS_DO_SITE) {
      for (const c of CORES) {
        expect(contraste(c, TOKENS_DO_ESTILO[e].fundo[0]), `${e} claro ${c}`).toBeGreaterThanOrEqual(3);
        expect(contraste(c, TOKENS_DO_ESTILO[e].cartao[0]), `${e} claro ${c}`).toBeGreaterThanOrEqual(3);
        expect(contraste(corNoEscuro(c), TOKENS_DO_ESTILO[e].fundo[1]), `${e} escuro ${c}`).toBeGreaterThanOrEqual(3);
        expect(contraste(corNoEscuro(c), TOKENS_DO_ESTILO[e].cartao[1]), `${e} escuro ${c}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('estilos do site: globals.css (RN-567)', () => {
  const css = readFileSync('src/app/globals.css', 'utf8');
  const bloco = (inicio: string) => {
    const i = css.indexOf(inicio);
    expect(i, inicio).toBeGreaterThanOrEqual(0);
    return { i, corpo: css.slice(i, css.indexOf('}', i)) };
  };
  const valor = (e: (typeof ESTILOS_DO_SITE)[number], nome: Token, m: 0 | 1) => {
    const v = TOKENS_DO_ESTILO[e][nome][m];
    // o link lê a cor calculada pela página (corDoLinkNoSite) e cai no token do estilo sem ela
    return nome === 'link' ? `--nd-link: var(--nd-site-link-${NOME_DO_MODO[m]}, ${v});` : `--nd-${nome}: ${v};`;
  };
  // os blocos do site ficam no fim do arquivo, depois dos do painel (coordenação com os outros planos)
  const fimDoPainel = css.indexOf('@media (prefers-reduced-motion: reduce)');

  it.each(ESTILOS_DO_SITE)('%s: o bloco claro, o escuro da conta e o escuro do aparelho, com os valores de TOKENS_DO_ESTILO', (e) => {
    const claro = bloco(`[data-estilo-site='${e}'] {`);
    const escuro = bloco(`[data-tema='escuro'] [data-estilo-site='${e}'] {`);
    const aparelho = bloco(`[data-tema='sistema'] [data-estilo-site='${e}'] {`);
    for (const b of [claro, escuro, aparelho]) expect(b.i).toBeGreaterThan(fimDoPainel);
    for (const nome of Object.keys(TOKENS) as Token[]) {
      expect(claro.corpo, `${e} claro: ${nome}`).toContain(valor(e, nome, 0));
      expect(escuro.corpo, `${e} escuro: ${nome}`).toContain(valor(e, nome, 1));
      expect(aparelho.corpo, `${e} aparelho escuro: ${nome}`).toContain(valor(e, nome, 1));
    }
  });

  it('os escuros ficam só na tela (a impressão sai com os tokens claros do estilo) e o do aparelho só com o aparelho escuro', () => {
    const tela = css.indexOf('@media screen {', fimDoPainel);
    const aparelho = css.indexOf('@media screen and (prefers-color-scheme: dark) {', fimDoPainel);
    expect(tela).toBeGreaterThan(fimDoPainel);
    expect(aparelho).toBeGreaterThan(fimDoPainel);
    for (const e of ESTILOS_DO_SITE) {
      expect(css.indexOf(`[data-tema='escuro'] [data-estilo-site='${e}'] {`)).toBeGreaterThan(tela);
      expect(css.indexOf(`[data-tema='sistema'] [data-estilo-site='${e}'] {`)).toBeGreaterThan(aparelho);
    }
  });

  it('campos do formulário dentro do site: fundo do cartão e texto do estilo (não o padrão do navegador), na camada base', () => {
    const i = css.indexOf('[data-estilo-site] :where(', fimDoPainel);
    expect(i).toBeGreaterThan(fimDoPainel);
    const regra = css.slice(css.lastIndexOf('@layer base {', i), css.indexOf('}', i));
    expect(regra).toMatch(/^@layer base \{/);
    expect(regra).toMatch(/:where\([^)]*\binput\b[^{]*\bselect\b[^{]*\btextarea\b/);
    expect(regra).toContain('background-color: var(--nd-cartao);');
    expect(regra).toContain('color: var(--nd-texto);');
  });
});
