import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { caminhoAte, fontesDe, grafoDeImports } from '../../../test/grafo-de-imports';

/**
 * RN-611 (Plano 29): tarefas e notas ficam fora da IA, do portal e do push. Guarda por grafo (também o caminho indireto:
 * ia → ficha → tarefas) e por texto (import do módulo ou do schema, SQL cru com a tabela `tarefas` ou `notas`). `ia_tarefas`
 * (Plano 11) e `iaTarefas` não casam: `_` e a letra minúscula antes de `tarefas` não são fronteira de palavra.
 * Revisão da T2: também as telas do portal (`src/app/p`) e os módulos dos jobs de lembretes, push e notificações — o
 * `worker` vê todas as tarefas do tenant (a RLS não o filtra por paciente), então um import ali levaria o título ao push.
 */
const PASTAS = ['src/modules/ia', 'src/modules/portal', 'src/app/p', 'src/modules/lembretes', 'src/modules/notificacoes'] as const;
const BARRIL = 'src/db/schema/index.ts';
const SCHEMA = 'src/db/schema/tarefas.ts';

/** Import do módulo (`@/modules/tarefas`, `../tarefas/...`) ou do schema (`@/db/schema/tarefas`). */
const importaTarefas = (fonte: string): boolean =>
  /['"](?:@\/modules\/tarefas|[^'"]*\/modules\/tarefas|\.\.\/tarefas)(?:\/[^'"]*)?['"]/.test(fonte) || /['"][^'"]*\bschema\/tarefas['"]/.test(fonte);
/** SQL cru com as tabelas, ou os objetos `tarefas`/`notas` tirados do barril do schema. */
const citaAsTabelas = (fonte: string): boolean =>
  /\b(?:from|join|into|update|table)\s+(?:public\.)?(?:tarefas|notas)\b/i.test(fonte) ||
  /import\s*\{[^}]*\b(?:tarefas|notas)\b[^}]*\}\s*from\s*['"]@\/db\/schema['"]/.test(fonte);

describe('RN-611: tarefas e notas fora da IA, do portal e dos jobs de push, lembretes e notificações', () => {
  for (const pasta of PASTAS) {
    const raizes = fontesDe(pasta);
    const g = grafoDeImports(raizes);

    it(`${pasta}: o grafo anda de verdade`, () => {
      expect(raizes.length).toBeGreaterThan(5);
      expect(g.arquivos.has('src/db/tenant.ts')).toBe(true);
    });

    it(`${pasta}: nenhum arquivo alcançável é do módulo de tarefas`, () => {
      const proibidos = [...g.arquivos.keys()].filter((a) => a.startsWith('src/modules/tarefas/'));
      expect(proibidos.map((p) => caminhoAte(g, p).join(' → '))).toEqual([]);
    });

    it(`${pasta}: o schema de tarefas só chega pelo barril; nenhum arquivo do grafo importa o módulo, o schema ou cita as tabelas`, () => {
      if (g.arquivos.has(SCHEMA)) expect(g.arquivos.get(SCHEMA)).toBe(BARRIL);
      const comTexto = [...g.arquivos.keys()]
        .filter((a) => a.startsWith(`${pasta}/`))
        .filter((a) => {
          const f = readFileSync(a, 'utf8');
          return importaTarefas(f) || citaAsTabelas(f);
        });
      expect(comTexto).toEqual([]);
    });
  }

  it('controle positivo: as regras acham o import e o SQL plantados, e não confundem com ia_tarefas', () => {
    expect(importaTarefas("import { listarTarefas } from '@/modules/tarefas/tarefas';")).toBe(true);
    expect(importaTarefas("import { MSG_TAREFAS } from '@/modules/tarefas';")).toBe(true);
    expect(importaTarefas("import { x } from '../../modules/tarefas/constantes';")).toBe(true);
    expect(importaTarefas("import { x } from '../tarefas/tarefas';")).toBe(true);
    expect(importaTarefas("import { tarefas } from '@/db/schema/tarefas';")).toBe(true);
    expect(importaTarefas("import { x } from './tarefas-da-ia';")).toBe(false);
    expect(citaAsTabelas('select * from tarefas where tenant_id = $1')).toBe(true);
    expect(citaAsTabelas('insert into public.notas (titulo) values ($1)')).toBe(true);
    expect(citaAsTabelas("import { patients, tarefas } from '@/db/schema';")).toBe(true);
    expect(citaAsTabelas('select * from ia_tarefas where id = $1')).toBe(false);
    expect(citaAsTabelas("import { iaTarefas } from '@/db/schema';")).toBe(false);
  });

  it('controle positivo do grafo: com uma raiz que importa o módulo (a tela de Tarefas), a regra acha o arquivo e o caminho', () => {
    const g = grafoDeImports(['src/app/painel/tarefas/page.tsx']);
    const achados = [...g.arquivos.keys()].filter((a) => a.startsWith('src/modules/tarefas/'));
    expect(achados).toContain('src/modules/tarefas/tarefas.ts');
    expect(caminhoAte(g, 'src/modules/tarefas/tarefas.ts')[0]).toBe('src/app/painel/tarefas/page.tsx');
  });
});
