import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant } from '../../../../test/pacientes';
import { relatorioPendente, tarefaDe } from '../../../../test/bia';
import { withTenant } from '@/db/tenant';
import { encerrarImportacao, travarImportacao } from './conferencia';

/**
 * Plano 21B (T3, RN-644, RN-655, RN-664): `encerrarImportacao` em cada situação da tarefa — sempre num UPDATE só, com
 * `laudo_path` nulo, sem 23514 (o CHECK ia_tarefas_bia_com_laudo recusa pendente sem ponteiro) e com a reserva tratada.
 */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());
const agora = new Date();

async function cena(status: NonNullable<NonNullable<Parameters<typeof relatorioPendente>[3]>['status']>, enviadoEm?: Date) {
  const T = await novoTenant(app.db);
  const p = await novoPaciente(app.db, T.ctx);
  const r = await relatorioPendente(app.db, T.ctx, p.id, { status, enviadoEm, extra: status === 'falhou' ? { erro: 'interrompida' } : status === 'pronta' ? { resultado: {} as never } : undefined });
  return { T, p, ...r };
}

const encerrar = (c: Awaited<ReturnType<typeof cena>>, o: { aplicadas?: number } = {}) =>
  withTenant(
    c.T.ctx,
    async (tx) => {
      await tx.execute(sql`select 1 from patients where id = ${c.p.id} for update`);
      const t = await travarImportacao(tx, { tenantId: c.T.tenantId, patientId: c.p.id, tarefaId: c.tarefaId });
      expect(t, 'a tarefa com relatório é achada').not.toBeNull();
      return encerrarImportacao(tx, t!, { agora, por: c.T.nutriId, ...o });
    },
    app.db,
  );

describe('encerrarImportacao (RN-644, RN-655)', () => {
  it('na fila → cancelada, com estorno, sem ponteiro', async () => {
    const c = await cena('na_fila');
    const r = await encerrar(c);
    expect(r).toMatchObject({ status: 'cancelada', estornou: true, incerta: false });
    const t = await tarefaDe(app.db, c.T.ctx, c.tarefaId);
    expect(t).toMatchObject({ status: 'cancelada', laudoPath: null, resultado: null, parametros: null });
    expect(t.encerradoPor).toBe(c.T.nutriId);
  });

  it('processando sem enviado_em → cancelada com estorno; com enviado_em → cancelada com a reserva incerta', async () => {
    const sem = await cena('processando');
    expect(await encerrar(sem)).toMatchObject({ status: 'cancelada', estornou: true, incerta: false });
    expect((await tarefaDe(app.db, sem.T.ctx, sem.tarefaId)).laudoPath).toBeNull();
    const com = await cena('processando', new Date(agora.getTime() - 1000));
    expect(await encerrar(com)).toMatchObject({ status: 'cancelada', estornou: false, incerta: true });
    expect((await tarefaDe(app.db, com.T.ctx, com.tarefaId)).laudoPath).toBeNull();
  });

  it('pronta → descartada e esvaziada; com aplicadas > 0 → aplicada com linhas_aplicadas', async () => {
    const d = await cena('pronta');
    expect(await encerrar(d)).toMatchObject({ status: 'descartada' });
    expect(await tarefaDe(app.db, d.T.ctx, d.tarefaId)).toMatchObject({ status: 'descartada', laudoPath: null, resultado: null });
    const a = await cena('pronta');
    expect(await encerrar(a, { aplicadas: 3 })).toMatchObject({ status: 'aplicada' });
    expect(await tarefaDe(app.db, a.T.ctx, a.tarefaId)).toMatchObject({ status: 'aplicada', laudoPath: null, linhasAplicadas: 3, resultado: null });
  });

  it.each(['falhou', 'descartada', 'cancelada', 'expirada'] as const)('final (%s): o estado fica e só o ponteiro vai a nulo', async (status) => {
    const c = await cena(status);
    expect(await encerrar(c)).toMatchObject({ status, estornou: false, incerta: false });
    expect(await tarefaDe(app.db, c.T.ctx, c.tarefaId)).toMatchObject({ status, laudoPath: null });
  });

  it('travarImportacao: tarefa de outro paciente, de outro tipo ou sem ponteiro → null', async () => {
    const c = await cena('na_fila');
    const outro = await novoPaciente(app.db, c.T.ctx);
    const r = await withTenant(c.T.ctx, (tx) => travarImportacao(tx, { tenantId: c.T.tenantId, patientId: outro.id, tarefaId: c.tarefaId }), app.db);
    expect(r).toBeNull();
    await encerrar(c);
    const depois = await withTenant(c.T.ctx, (tx) => travarImportacao(tx, { tenantId: c.T.tenantId, patientId: c.p.id, tarefaId: c.tarefaId }), app.db);
    expect(depois, 'sem ponteiro depois de encerrar').toBeNull();
  });
});
