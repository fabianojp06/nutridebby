import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { botaoDoEnvio, CARGA_PROPRIA, desmarcar, ehEnvioDeAcao, ENVIANDO, marcar } from './logica';

// 26/12/2026: sem DOM (o repo não tem @testing-library); a ligação com o documento (eventos e MutationObserver) é do componente.
const form = (attrs: Record<string, string> = {}, method = '') => ({ method, getAttribute: (n: string) => attrs[n] ?? null });
const botao = (attrs: Record<string, string> = {}) => {
  const a = new Map(Object.entries(attrs));
  return { a, hasAttribute: (n: string) => a.has(n), setAttribute: (n: string, v: string) => void a.set(n, v), removeAttribute: (n: string) => void a.delete(n) };
};

describe('ehEnvioDeAcao: só ação de formulário do React/Next, nunca busca nem filtro por GET', () => {
  it('server action (method post) e função de cliente (action javascript:) valem', () => {
    expect(ehEnvioDeAcao(form({}, 'post'))).toBe(true);
    expect(ehEnvioDeAcao(form({}, 'POST'))).toBe(true);
    expect(ehEnvioDeAcao(form({ action: "javascript:throw new Error('React form unexpectedly submitted.')" }))).toBe(true);
  });
  it('GET (o padrão) e ação com endereço comum não valem', () => {
    expect(ehEnvioDeAcao(form({}, 'get'))).toBe(false);
    expect(ehEnvioDeAcao(form({}, ''))).toBe(false);
    expect(ehEnvioDeAcao(form({ action: '/painel/busca' }, 'get'))).toBe(false);
  });
});

describe('botaoDoEnvio: quem mostra o indicador', () => {
  it('o botão que disparou o envio; sem ele, o primeiro botão de enviar do formulário', () => {
    const a = botao();
    const b = botao();
    expect(botaoDoEnvio(a, b)).toBe(a);
    expect(botaoDoEnvio(null, b)).toBe(b);
    expect(botaoDoEnvio(null, null)).toBeNull();
  });
  it('um botão que já desenha o próprio indicador (data-carga-propria) fica de fora', () => {
    expect(botaoDoEnvio(botao({ [CARGA_PROPRIA]: '' }), botao())).toBeNull();
    expect(botaoDoEnvio(null, botao({ [CARGA_PROPRIA]: '' }))).toBeNull();
  });
});

describe('marcar e desmarcar', () => {
  it('marca com data-enviando e aria-busy, e desmarca tudo', () => {
    const b = botao();
    marcar(b);
    expect(b.a.get(ENVIANDO)).toBe('true');
    expect(b.a.get('aria-busy')).toBe('true');
    desmarcar(b);
    expect(b.a.size).toBe(0);
  });
});

describe('CSS e componente (garantias estáticas)', () => {
  const css = readFileSync('src/app/globals.css', 'utf8');
  it('o arco usa o atributo certo, a cor do texto e fica parado com "reduzir movimento"', () => {
    expect(css).toContain('button[data-enviando="true"]::before');
    expect(css).toMatch(/button\[data-enviando="true"\]::before \{[^}]*border: 0\.15em solid currentColor/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\/\*[^*]*\*\/\s*button\[data-enviando="true"\]::before \{\s*animation: none/);
  });
  it('o aviso do leitor de tela NÃO tem role="status" (o e2e das telas procura por esse papel e não pode achar um a mais)', () => {
    const c = readFileSync('src/components/indicador-de-envio/indicador-de-envio.tsx', 'utf8');
    expect(c).toContain('aria-live="polite"');
    expect(c).not.toMatch(/role="status"|role='status'/);
  });
  it('o layout raiz monta o indicador uma vez', () => {
    const l = readFileSync('src/app/layout.tsx', 'utf8');
    expect(l.match(/<IndicadorDeEnvio \/>/g)).toHaveLength(1);
  });
});
