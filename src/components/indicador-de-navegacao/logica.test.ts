import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { comecar, ehNavegacaoInterna, LIMITE_NAVEGACAO_MS, NAVEGANDO, terminar } from './logica';

const atual = { origin: 'https://nutri.exemplo', pathname: '/p/inicio', search: '' };
const toque = (extra: Partial<{ button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...extra });
const link = (href: string, extra: Record<string, unknown> = {}) => {
  const u = new URL(href, 'https://nutri.exemplo');
  const attrs = new Set(Object.keys(extra).filter((k) => extra[k] === true));
  return { getAttribute: (n: string) => (n === 'href' ? href : null), target: (extra.target as string | undefined) ?? '', origin: u.origin, pathname: u.pathname, search: u.search, hasAttribute: (n: string) => attrs.has(n) };
};

describe('ehNavegacaoInterna: só o toque que leva a OUTRA tela do sistema', () => {
  it('link para outra tela, ou para a mesma tela com outra busca, conta', () => {
    expect(ehNavegacaoInterna(toque(), link('/p/agenda'), atual)).toBe(true);
    expect(ehNavegacaoInterna(toque(), link('/p/inicio?semana=2'), atual)).toBe(true);
  });
  it('a mesma tela, o ancora da página, outro site, nova aba e download não contam', () => {
    expect(ehNavegacaoInterna(toque(), link('/p/inicio'), atual)).toBe(false);
    expect(ehNavegacaoInterna(toque(), link('#conteudo'), atual)).toBe(false);
    expect(ehNavegacaoInterna(toque(), link('https://outro.site/p/agenda'), atual)).toBe(false);
    expect(ehNavegacaoInterna(toque(), link('/p/agenda', { target: '_blank' }), atual)).toBe(false);
    expect(ehNavegacaoInterna(toque(), link('/p/agenda', { download: true }), atual)).toBe(false);
    expect(ehNavegacaoInterna(toque(), link('/p/agenda', { 'data-sem-navegacao': true }), atual)).toBe(false);
  });
  it('PDF e downloads (rotas de /api) não mudam a tela e não contam', () => {
    expect(ehNavegacaoInterna(toque(), link('/api/p/planos/1/pdf'), atual)).toBe(false);
  });
  it('botão do meio, com Ctrl, Cmd, Shift ou Alt (abrir em outra aba) não conta', () => {
    for (const t of [{ button: 1 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) expect(ehNavegacaoInterna(toque(t), link('/p/agenda'), atual)).toBe(false);
  });
});

describe('comecar e terminar', () => {
  it('marcam e desmarcam o <html>', () => {
    const a = new Map<string, string>();
    const raiz = { setAttribute: (n: string, v: string) => void a.set(n, v), removeAttribute: (n: string) => void a.delete(n) };
    comecar(raiz);
    expect(a.get(NAVEGANDO)).toBe('true');
    terminar(raiz);
    expect(a.size).toBe(0);
    expect(LIMITE_NAVEGACAO_MS).toBeGreaterThan(0);
  });
});

describe('garantias estáticas (por que não há loading.tsx)', () => {
  const arquivos = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? arquivos(path.join(dir, d.name)) : [path.join(dir, d.name)]));
  it('nenhum loading.tsx em src/app: ele troca o 404 por 200 (os testes de segurança dependem do 404) e, sem JavaScript, deixa a página presa em "Carregando…" (RNF-443)', () => {
    expect(arquivos('src/app').filter((f) => /(^|\/)loading\.(tsx|ts|jsx|js)$/.test(f))).toEqual([]);
  });
  it('o CSS usa o atributo certo, a cor do consultório e fica parado com "reduzir movimento"', () => {
    const css = readFileSync('src/app/globals.css', 'utf8');
    expect(css).toContain('html[data-navegando="true"]::before');
    expect(css).toMatch(/html\[data-navegando="true"\]::before \{[^}]*background: var\(--nd-marca-base/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{[\s\S]*?html\[data-navegando="true"\]::before \{\s*animation: none/);
  });
  it('o layout raiz monta o indicador uma vez', () => {
    expect(readFileSync('src/app/layout.tsx', 'utf8').match(/<IndicadorDeNavegacao \/>/g)).toHaveLength(1);
  });
});
