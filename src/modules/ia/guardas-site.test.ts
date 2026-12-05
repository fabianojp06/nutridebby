import { describe, expect, it } from 'vitest';
import { caminhoAte, fontesDe, grafoDeImports } from '../../../test/grafo-de-imports';

/**
 * Plano 28 (RN-597, T9a): nada do site profissional nem das opiniões chega à IA. Nenhum código alcançável a partir de
 * `src/modules/ia/**` é de `src/modules/site/**` (comentário e resposta da opinião podem ter dado de saúde: nunca entram no
 * contexto de um provedor). Arquivo próprio para a guarda do site não disputar o `guardas.test.ts` com a da busca (PR 1).
 */
describe('RN-597 (Plano 28): o site e as opiniões ficam fora da IA', () => {
  it('nada alcançável a partir de src/modules/ia/** é de src/modules/site/**', () => {
    const daIa = fontesDe('src/modules/ia');
    expect(daIa.length).toBeGreaterThan(10);
    const g = grafoDeImports(daIa);
    const alcancados = [...g.arquivos.keys()].filter((a) => a.startsWith('src/modules/site/'));
    expect(alcancados.map((a) => caminhoAte(g, a).join(' → '))).toEqual([]);
  });

  it('o grafo anda: o módulo do site alcança o banco (a guarda não passa por não enxergar nada)', () => {
    const doSite = fontesDe('src/modules/site');
    expect(doSite.length).toBeGreaterThanOrEqual(5);
    expect(grafoDeImports(doSite).arquivos.has('src/db/tenant.ts')).toBe(true);
  });
});
