import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { especificadorDinamico, fontesDe, resolver } from '../../test/grafo-de-imports';

/**
 * Guarda da fronteira `'use client'` (Plano 28, revisão de interface da T5, C1). Um arquivo SEM `'use client'` (página,
 * layout, rota, módulo de servidor) que importa de um arquivo COM `'use client'` recebe, no build do Next, uma referência
 * de cliente no lugar de cada exportação: um componente funciona (vira a fronteira), mas uma constante, função ou objeto
 * chega como referência, não como o valor. Foi assim que `ID_DO_EDITOR` (`painel/site/editor-form.tsx`) deixou
 * "Publicar site" sem `form=` — e nos testes (Vitest, sem a transformação do Next) tudo passava.
 *
 * Regra: de um arquivo `'use client'`, quem não é cliente só importa componentes (PascalCase, e não TODO_MAIÚSCULO) e
 * tipos (`import type`, `{ type X }`); o import default só com nome local de componente. O mesmo vale para
 * `export { … } from`. `import('…')` e `require('…')` de um módulo cliente trazem o módulo inteiro como referência e são
 * acusados. Constante compartilhada vai para um módulo
 * puro (`ids.ts`, `comum.tsx`, `src/modules/<mod>/constantes.ts`).
 */

const tipoDoScript = (arquivo: string) => (/\.tsx$/.test(arquivo) ? ts.ScriptKind.TSX : /\.jsx$/.test(arquivo) ? ts.ScriptKind.JSX : /\.(js|mjs|cjs)$/.test(arquivo) ? ts.ScriptKind.JS : ts.ScriptKind.TS);

/** A diretiva `'use client'` no prólogo do arquivo (antes de qualquer outra instrução). */
function ehCliente(fonte: string, arquivo = 'x.tsx'): boolean {
  const sf = ts.createSourceFile(arquivo, fonte, ts.ScriptTarget.Latest, false, tipoDoScript(arquivo));
  for (const st of sf.statements) {
    if (!ts.isExpressionStatement(st) || !ts.isStringLiteral(st.expression)) return false;
    if (st.expression.text === 'use client') return true;
  }
  return false;
}

/** Nome de componente: PascalCase, e não TODO_MAIÚSCULO (`ID_DO_EDITOR`, `X` sozinho). */
const ehComponente = (nome: string) => /^[A-Z][a-z0-9]/.test(nome) && !/^[A-Z0-9_]+$/.test(nome);

/** Os nomes de valor (não tipo) que `fonte` importa ou reexporta de cada especificador. */
function nomesDeValor(fonte: string, arquivo: string): { spec: string; nomes: string[] }[] {
  const sf = ts.createSourceFile(arquivo, fonte, ts.ScriptTarget.Latest, false, tipoDoScript(arquivo));
  const out: { spec: string; nomes: string[] }[] = [];
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      const c = st.importClause;
      if (!c || c.isTypeOnly) continue;
      const nomes: string[] = [];
      // `import Editor from './cliente'`: o default passa só com nome de componente; senão, acusado como `default as x`
      if (c.name) nomes.push(ehComponente(c.name.text) ? c.name.text : `default as ${c.name.text}`);
      // `import * as M from './cliente'`: o módulo inteiro como referência
      if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) nomes.push(`* as ${c.namedBindings.name.text}`);
      if (c.namedBindings && ts.isNamedImports(c.namedBindings))
        for (const el of c.namedBindings.elements) if (!el.isTypeOnly) nomes.push((el.propertyName ?? el.name).text);
      out.push({ spec: st.moduleSpecifier.text, nomes });
    } else if (ts.isExportDeclaration(st) && st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier) && !st.isTypeOnly) {
      const nomes: string[] = [];
      if (!st.exportClause) nomes.push('*');
      else if (ts.isNamedExports(st.exportClause)) for (const el of st.exportClause.elements) if (!el.isTypeOnly) nomes.push((el.propertyName ?? el.name).text);
      out.push({ spec: st.moduleSpecifier.text, nomes });
    }
  }
  // `import('./cliente')` e `require('./cliente')`, em qualquer lugar do arquivo: o módulo inteiro como referência
  const visitar = (n: ts.Node): void => {
    const spec = especificadorDinamico(n);
    if (spec !== null) {
      const forma = (n as ts.CallExpression).expression.kind === ts.SyntaxKind.ImportKeyword ? 'import' : 'require';
      out.push({ spec, nomes: [`${forma}('${spec}')`] });
    }
    ts.forEachChild(n, visitar);
  };
  visitar(sf);
  return out;
}

/**
 * As violações em `fontes` (arquivo → texto): "arquivo ← alvo: nomes". `resolverSpec` dá o arquivo que o especificador
 * aponta (ou null para pacote); `ehClienteDe` diz se o alvo é `'use client'`.
 */
function violacoesDaFronteira(
  fontes: ReadonlyMap<string, string>,
  resolverSpec: (spec: string, de: string) => string | null,
  ehClienteDe: (arquivo: string) => boolean,
): string[] {
  const out: string[] = [];
  for (const [arquivo, fonte] of fontes) {
    if (ehCliente(fonte, arquivo)) continue;
    for (const { spec, nomes } of nomesDeValor(fonte, arquivo)) {
      const alvo = resolverSpec(spec, arquivo);
      if (!alvo || !ehClienteDe(alvo)) continue;
      const suspeitos = nomes.filter((n) => !ehComponente(n));
      if (suspeitos.length) out.push(`${arquivo} ← ${alvo}: ${suspeitos.join(', ')}`);
    }
  }
  return out;
}

describe("fronteira 'use client' (C1 da revisão da T5)", () => {
  it('controle positivo: a página que importa uma constante de um módulo cliente é acusada; componente e tipo passam', () => {
    const fontes = new Map([
      ['src/app/x/editor.tsx', `'use client';\nexport const ID_DO_EDITOR = 'x';\nexport const alvo = 1;\nexport function Editor() { return null; }\nexport type Props = {};`],
      ['src/app/x/comentado.tsx', `// cabeçalho\n/* bloco */\n"use client";\nexport const LIMITE = 3;`],
      ['src/app/x/puro.ts', `export const ID = 'y';`],
      [
        'src/app/x/page.tsx',
        [
          `import { Editor, ID_DO_EDITOR, alvo, type Props } from './editor';`,
          `import type { Props as P2 } from './editor';`,
          `import { LIMITE } from './comentado';`,
          `import { ID } from './puro';`,
          `export { alvo as outro } from './editor';`,
          `import configDoEditor from './padrao';`,
          `export async function carregar() { const m = await import('./editor'); return m; }`,
          `const legado = require('./comentado');`,
          `import('./puro');`,
        ].join('\n'),
      ],
      ['src/app/x/padrao.tsx', `'use client';\nexport default function Padrao() { return null; }`],
      ['src/app/x/ok.tsx', `import { Editor } from './editor';\nexport { Editor } from './editor';\nimport Padrao from './padrao';`],
      ['src/app/x/cliente.tsx', `'use client';\nimport { ID_DO_EDITOR } from './editor';`],
    ]);
    const resolverSpec = (spec: string, de: string) => {
      const base = path.posix.join(path.posix.dirname(de), spec);
      return [base + '.tsx', base + '.ts'].find((c) => fontes.has(c)) ?? null;
    };
    const v = violacoesDaFronteira(fontes, resolverSpec, (a) => ehCliente(fontes.get(a)!, a));
    expect(v).toEqual([
      'src/app/x/page.tsx ← src/app/x/editor.tsx: ID_DO_EDITOR, alvo',
      'src/app/x/page.tsx ← src/app/x/comentado.tsx: LIMITE',
      'src/app/x/page.tsx ← src/app/x/editor.tsx: alvo',
      'src/app/x/page.tsx ← src/app/x/padrao.tsx: default as configDoEditor',
      "src/app/x/page.tsx ← src/app/x/editor.tsx: import('./editor')",
      "src/app/x/page.tsx ← src/app/x/comentado.tsx: require('./comentado')",
    ]);
  });

  it("nenhum arquivo sem 'use client' em src/ importa de um módulo cliente algo que não seja componente ou tipo", () => {
    const fontes = new Map(fontesDe('src').map((f) => [path.relative(process.cwd(), f), readFileSync(f, 'utf8')] as const));
    const cache = new Map<string, boolean>();
    const ehClienteDe = (a: string) => {
      if (!cache.has(a)) cache.set(a, /\.(tsx?|jsx?|mjs|cjs)$/.test(a) && ehCliente(fontes.get(a) ?? readFileSync(a, 'utf8'), a));
      return cache.get(a)!;
    };
    const resolverSpec = (spec: string, de: string) => {
      const r = resolver(spec, path.resolve(de));
      return r ? path.relative(process.cwd(), r) : null;
    };
    expect(violacoesDaFronteira(fontes, resolverSpec, ehClienteDe)).toEqual([]);
  });
});
