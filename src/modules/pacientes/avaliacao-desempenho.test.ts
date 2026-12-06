import { drizzle } from 'drizzle-orm/node-postgres';
import sharp from 'sharp';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import * as schema from '@/db/schema';
import { anthropometry } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { avaliacaoDetalhada, avaliacoesComArquivos } from './antropometria';
import { incluirArquivoDaAvaliacao } from './avaliacao-arquivos';
import { evolucaoDoPaciente } from './evolucao';
import { medidasRecentes } from './gasto-energetico';

/**
 * Plano 21 (RNF-331, AF-D75): a lista (com a coluna "Fotos"), o detalhe, a Evolução e as medidas do gasto fazem o MESMO
 * número de consultas com 2 e com 200 avaliações do mesmo paciente (sem N+1), cada tela numa transação. Molde D04-1 de
 * `exportacao.test.ts`: um `drizzle` com `logger` conta as consultas. O p95 ≤ 800 ms fica para a pilha de carga (backlog).
 */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

async function pacienteCom(n: number) {
  const T = await novoTenant(app.db);
  const p = await novoPaciente(app.db, T.ctx);
  const ids = await withTenant(
    T.ctx,
    async (tx) =>
      (
        await tx
          .insert(anthropometry)
          .values(
            Array.from({ length: n }, (_, i) => ({
              tenantId: T.tenantId,
              patientId: p.id,
              data: new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString().slice(0, 10),
              pesoKg: 70 + (i % 10),
              alturaCm: 170,
              metodoComposicao: i % 3 === 0 ? 'bioimpedancia' : 'nenhum',
              percGordura: i % 3 === 0 ? 30 : null,
              fase: i % 7 === 0 ? 'gestante' : 'adulto',
              idadeGestacionalDias: i % 7 === 0 ? 140 : null,
              pesoPreGestacionalKg: i % 7 === 0 ? 60 : null,
              circunferencias: { cintura: 80 + (i % 5), braco_relaxado_d: 30 },
            })),
          )
          .returning({ id: anthropometry.id })
      ).map((r) => r.id),
    app.db,
  );
  // algumas com foto (a primeira e a última)
  const jpeg = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#778899' } }).jpeg().toBuffer();
  for (const id of [ids[0], ids[ids.length - 1]]) await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'foto', posicao: 'frente', concordou: 'on', conteudo: jpeg }, { db: app.db });
  return { T, p, id: ids[ids.length - 1] };
}

async function contar(fn: (db: ReturnType<typeof drizzle<typeof schema>>) => Promise<unknown>) {
  const consultas: string[] = [];
  const db = drizzle({ client: app.pool, schema, logger: { logQuery: (q) => void consultas.push(q) } });
  await fn(db);
  return { total: consultas.length, transacoes: consultas.filter((q) => /^begin\b/i.test(q.trim())).length };
}

describe('RNF-331 / AF-D75: sem N+1 nas telas da avaliação', () => {
  it('lista, detalhe, Evolução e medidasRecentes: o mesmo número de consultas com 2 e 200 avaliações; cada tela numa transação', async () => {
    const poucas = await pacienteCom(2);
    const muitas = await pacienteCom(200);
    const telas = {
      lista: (x: typeof poucas) => (db: never) => avaliacoesComArquivos(x.T.ctx, x.p.id, db),
      detalhe: (x: typeof poucas) => (db: never) => avaliacaoDetalhada(x.T.ctx, x.p.id, x.id, db),
      evolucao: (x: typeof poucas) => (db: never) => evolucaoDoPaciente(x.T.ctx, x.p.id, db),
      medidasRecentes: (x: typeof poucas) => (db: never) => medidasRecentes(x.T.ctx, x.p.id, db),
    };
    for (const [nome, tela] of Object.entries(telas)) {
      const a = await contar(tela(poucas) as never);
      const b = await contar(tela(muitas) as never);
      expect(b.total, nome).toBe(a.total);
      expect(a.transacoes, nome).toBe(1);
      expect(b.transacoes, nome).toBe(1);
    }
    // a Evolução com 200 avaliações ainda traz as séries certas (e a foto)
    const e = await evolucaoDoPaciente(muitas.T.ctx, muitas.p.id, app.db);
    expect(e.avaliacoes).toBe(200);
    expect(e.temFoto).toBe(true);
    expect(e.series.find((s) => s.id === 'perc_gordura_bioimpedancia')?.pontos).toHaveLength(67);
  });
});
