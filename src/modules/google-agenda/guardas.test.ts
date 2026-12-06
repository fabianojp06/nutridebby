import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Plano 29 (RN-638, RN-637, RN-639): guardas de fonte do Google Agenda — a coluna do token só em `token.ts` e no schema, e a IA
 * nunca importa o módulo.
 */
const arquivos = (raiz: string): string[] =>
  readdirSync(path.resolve(raiz), { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && /\.(ts|tsx)$/.test(d.name))
    .map((d) => path.join(d.parentPath, d.name));
const rel = (f: string) => path.relative(process.cwd(), f).split(path.sep).join('/');
const sem = (fs: string[]) => fs.filter((f) => !/\.test\.tsx?$/.test(f));

describe('Plano 29 — guardas do Google Agenda', () => {
  it('refresh_token_selado/refreshTokenSelado só em token.ts e no schema (controle positivo: acha os dois)', () => {
    const achados = [...arquivos('src'), ...arquivos('scripts')]
      .filter((f) => /refresh_token_selado|refreshTokenSelado/.test(readFileSync(f, 'utf8')))
      .map(rel)
      .filter((f) => !f.endsWith('.test.ts') && !f.endsWith('.test.tsx'))
      .sort();
    expect(achados).toEqual(['src/db/schema/google-agenda.ts', 'src/modules/google-agenda/token.ts']);
  });

  it('src/modules/ia e src/modules/portal não importam o Google Agenda nem os formulários (RN-637, RN-611)', () => {
    const ruins = [...sem(arquivos('src/modules/ia')), ...sem(arquivos('src/modules/portal'))].filter((f) => /@\/modules\/(google-agenda|formularios)/.test(readFileSync(f, 'utf8')));
    expect(ruins.map(rel)).toEqual([]);
  });

  it('nenhum arquivo do módulo escreve token, código ou e-mail em log', () => {
    const ruins = sem(arquivos('src/modules/google-agenda'))
      .filter((f) => /logger\.\w+\([^)]*(token|code|state|email|refresh|access)/i.test(readFileSync(f, 'utf8')))
      .map(rel);
    expect(ruins).toEqual([]);
  });

  it('o worker só agenda a varredura com as credenciais e, sem elas, tira o agendamento (RN-629, TN-D79)', () => {
    const w = readFileSync('src/worker/index.ts', 'utf8');
    expect(w).toMatch(/if \(google\) await boss\.schedule\('google-agenda-varredura', '\*\/2 \* \* \* \*', \{\}, \{ tz: 'America\/Sao_Paulo' \}\);\s*else await boss\.unschedule\('google-agenda-varredura'\)/);
    expect(w).toMatch(/work\('google-agenda-varredura'[\s\S]*?if \(!google\) return;/);
    expect(w).toMatch(/work\('google-agenda',[\s\S]*?if \(!google\) return;/);
  });
});
