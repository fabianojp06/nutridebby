import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEITURA_BIOIMPEDANCIA } from '@/modules/pacientes/antropometria-constantes';
import { comLeituraBiaDesligada } from '../../../../test/liberar-bia';
import { leituraBiaLiberada } from './liberacao';

/** Plano 21B (T8, LB-D39, RN-663): a única porta de leitura da liberação, só no servidor, com o `E2E_LIBERAR_BIA` recusado em produção. */
afterEach(() => vi.unstubAllEnvs());

describe('leituraBiaLiberada (o ramo do E2E_LIBERAR_BIA só vale com a constante false: é o que a recusa em produção protege)', () => {
  it('PR 4: a constante é true e a função está ligada, sem variável nenhuma', () => {
    expect(LEITURA_BIOIMPEDANCIA.liberada).toBe(true);
    expect(leituraBiaLiberada()).toBe(true);
  });
  it('volta atrás (constante false): sem a variável, desligada', async () => {
    await comLeituraBiaDesligada(() => expect(leituraBiaLiberada()).toBe(false));
  });
  it('E2E_LIBERAR_BIA=1 liga fora de produção (e em localhost); qualquer outro valor não', async () => {
    await comLeituraBiaDesligada(() => {
      vi.stubEnv('NODE_ENV', 'test');
      vi.stubEnv('APP_URL', 'http://localhost:3101');
      vi.stubEnv('E2E_LIBERAR_BIA', '1');
      expect(leituraBiaLiberada()).toBe(true);
      for (const v of ['0', 'true', '', 'sim']) {
        vi.stubEnv('E2E_LIBERAR_BIA', v);
        expect(leituraBiaLiberada(), v).toBe(false);
      }
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('APP_URL', 'http://localhost:3101');
      vi.stubEnv('E2E_LIBERAR_BIA', '1');
      expect(leituraBiaLiberada()).toBe(true); // o E2E roda `next start` como produção em localhost
    });
  });
  it('APP_URL vazio, ausente ou inválido conta como produção: a variável é ignorada', async () => {
    await comLeituraBiaDesligada(() => {
      vi.stubEnv('NODE_ENV', 'test');
      vi.stubEnv('E2E_LIBERAR_BIA', '1');
      for (const v of ['', 'não é url']) {
        vi.stubEnv('APP_URL', v);
        expect(leituraBiaLiberada(), v).toBe(false);
      }
      vi.stubEnv('APP_URL', undefined as never);
      expect(leituraBiaLiberada()).toBe(false);
    });
  });
  it('em produção de verdade (fora de localhost), a variável é ignorada', async () => {
    await comLeituraBiaDesligada(() => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('APP_URL', 'https://nutri.exemplo.com');
      vi.stubEnv('E2E_LIBERAR_BIA', '1');
      expect(leituraBiaLiberada()).toBe(false);
    });
  });
});

describe('guarda de grafo: nenhum arquivo "use client" lê a liberação (o valor iria fixo no bundle)', () => {
  const raiz = join(process.cwd(), 'src');
  const arquivos = (readdirSync(raiz, { recursive: true, encoding: 'utf8' }) as string[]).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)).map((f) => join('src', f));
  const ler = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');
  const resolver = (de: string, esp: string): string | null => {
    const base = esp.startsWith('@/') ? join('src', esp.slice(2)) : esp.startsWith('.') ? join(de, '..', esp) : null;
    if (!base) return null;
    return [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx'), base].find((c) => arquivos.includes(c)) ?? null;
  };
  // só import de valor: `import type` e `{ type X }` sai no build e não leva o módulo para o bundle
  const importados = (f: string) =>
    [...ler(f).matchAll(/import\s+(?!type\b)(?:([^'";]*?)\s+from\s+)?['"]([^'"]+)['"]/g)]
      .filter((m) => !m[1] || /\b(?:default|[A-Za-z_$][\w$]*)\b/.test(m[1].replace(/\btype\s+\w+,?/g, '').replace(/[{}\s,]/g, '')))
      .map((m) => resolver(f, m[2]))
      .filter((x): x is string => !!x);
  const cliente = arquivos.filter((f) => /^\s*['"]use client['"]/.test(ler(f)));
  it('nenhum importa `LEITURA_BIOIMPEDANCIA` nem alcança `liberacao.ts` pelo grafo de imports', () => {
    expect(cliente.length).toBeGreaterThan(5);
    const ofensores: string[] = [];
    for (const c of cliente) {
      const visto = new Set<string>();
      const fila = [c];
      while (fila.length) {
        const f = fila.pop()!;
        if (visto.has(f)) continue;
        visto.add(f);
        if (f.endsWith('bioimpedancia/liberacao.ts')) ofensores.push(`${c} → liberacao.ts`);
        if (/import\s*\{[^}]*\bLEITURA_BIOIMPEDANCIA\b[^}]*\}/.test(ler(f))) ofensores.push(`${c} → ${f}`);
        if (!ler(f).startsWith("'use server'")) fila.push(...importados(f));
      }
    }
    expect(ofensores).toEqual([]);
  });
});
