import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoTenant } from '../../../test/pacientes';
import { withTenant } from '@/db/tenant';
import { BUSCA_LIMITE, buscarAlimentos } from './busca';
import { buscarPorNutriente, equivalentes } from './busca-avancada';
import { idTaco } from './taco';
import { idUsda } from './usda';

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

/** CS-231 (RNF-230): as medições valem no volume real, com o seed da USDA carregado (Tarefa 12). */
async function exigirSeedDaUsda() {
  const r = await owner.pool.query(`select count(*)::int as n from foods where fonte = 'usda'`);
  expect(r.rows[0].n).toBeGreaterThan(5000);
}

const p95 = (tempos: number[]) => [...tempos].sort((a, b) => a - b)[Math.ceil(0.95 * tempos.length) - 1];

// Teste de tempo: no CI roda à parte, depois da suíte e sozinho (pnpm test:tempo, test/arquivos-de-tempo.ts)
describe('busca de alimentos (US-020, D6) — tempo', () => {
  it(`no máximo ${BUSCA_LIMITE} resultados e p95 ≤ 300 ms com TACO + USDA + 3000 alimentos próprios no tenant (RNF-01, CS-231)`, async () => {
    await exigirSeedDaUsda();
    const T = await novoTenant(app.db);
    await withTenant(
      T.ctx,
      (tx) =>
        tx.execute(sql`insert into foods (tenant_id, nome, grupo, kcal, proteina_g, carboidrato_g, lipidio_g, fibra_g)
                       select ${T.tenantId}, 'Produto ' || g || ' integral', 'Cereais e derivados', 100, 1, 1, 1, 1
                       from generate_series(1, 3000) g`),
      app.db,
    );
    // termos que casam no nome traduzido, no nome em inglês (nome_original) e nos próprios
    const termos = ['integral', 'feijao carioca', 'chicken breast', 'frango', 'beef raw', 'queijo'];
    const tempos: number[] = [];
    for (let i = 0; i < 24; i++) {
      const t0 = performance.now();
      const r = await buscarAlimentos(T.ctx, termos[i % termos.length], app.db);
      tempos.push(performance.now() - t0);
      expect(r.length).toBeLessThanOrEqual(BUSCA_LIMITE);
    }
    tempos.sort((a, b) => a - b);
    expect(tempos[Math.ceil(0.95 * tempos.length) - 1]).toBeLessThanOrEqual(300);
  });

  // RN-241/RN-242 no volume real: TACO + USDA (seed da Tarefa 12), com chave só da USDA e equivalentes de alimento da USDA
  it(`busca por nutriente e equivalentes: no máximo ${BUSCA_LIMITE} resultados e p95 ≤ 500 ms com TACO + USDA (RNF-01, CS-231)`, async () => {
    await exigirSeedDaUsda();
    const T = await novoTenant(app.db);
    const chaves = ['ferro_mg', 'proteinaG', 'vitamina_d_mcg', 'fibraG'] as const;
    const tempos: number[] = [];
    for (let i = 0; i < 24; i++) {
      const t0 = performance.now();
      const r =
        i % 2
          ? await buscarPorNutriente(T.ctx, { chave: chaves[(i >> 1) % chaves.length], direcao: i % 3 ? 'rico' : 'pobre' }, app.db)
          : (await equivalentes(
              T.ctx,
              { foodId: i % 4 ? idTaco(3) : idUsda(168917), quantidadeG: 120, igualarPor: i % 3 ? 'kcal' : 'carboidratoG' },
              app.db,
            ))!;
      tempos.push(performance.now() - t0);
      expect(r.resultados.length).toBeLessThanOrEqual(BUSCA_LIMITE);
    }
    expect(p95(tempos)).toBeLessThanOrEqual(500);
  });
});
