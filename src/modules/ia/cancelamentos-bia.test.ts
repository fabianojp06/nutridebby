import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoTenant } from '../../../test/pacientes';
import { autorizacaoNoBanco, iaPronta, pacienteAutorizado } from '../../../test/ia';
import { relatorioPendente, tarefaDe } from '../../../test/bia';
import { closeDb } from '@/db/client';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { desativarIa } from './ativacao';
import { registrarRetiradaPelaNutri } from './autorizacao';
import { cancelarTarefas } from './cancelar';
import { AUTORIZACAO_IA_USOS_1_2 } from './textos-legais';
import { expirarTarefasDoTenant } from './leitura-job';

/**
 * Plano 21B (RN-655, I-3, T3): a retirada, o "Desativar a IA", o "Não usar IA" (cancelarTarefas) e o ramo `semAutorizacao` da
 * varredura cancelam e esvaziam a tarefa `leitura_bioimpedancia` `na_fila` e `pronta`. O ponteiro FICA (o CHECK
 * `ia_tarefas_bia_com_laudo` aceita `cancelada` com ponteiro; quem solta é a varredura de 7 dias), sem 23514.
 */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});
const agora = new Date();

async function cena(usos?: string[]) {
  const T = await novoTenant(app.db);
  await iaPronta(app.db, T.tenantId);
  const p = await pacienteAutorizado(app.db, T.ctx);
  if (usos) await autorizacaoNoBanco(app.db, T.tenantId, p.id, { usos, versao: '1.2' });
  const pronta = await relatorioPendente(app.db, T.ctx, p.id, { status: 'pronta', extra: { resultado: {} as never } });
  return { T, p, pronta };
}
const verificar = async (c: Awaited<ReturnType<typeof cena>>) => {
  const t = await tarefaDe(app.db, c.T.ctx, c.pronta.tarefaId);
  expect(t).toMatchObject({ status: 'cancelada', resultado: null, parametros: null, laudoPath: c.pronta.caminho });
};

describe('cancelamentos da leitura do relatório da balança (RN-655)', () => {
  it('a retirada registrada pela nutricionista cancela e esvazia, e o ponteiro fica', async () => {
    const c = await cena();
    expect(await registrarRetiradaPelaNutri(c.T.ctx, c.p.id, { db: app.db, agora })).toBe(true);
    await verificar(c);
  });

  it('desativar a IA cancela a tarefa na fila e a pronta, sem 23514', async () => {
    const c = await cena();
    const naFila = await relatorioPendente(app.db, c.T.ctx, (await pacienteAutorizado(app.db, c.T.ctx)).id, {});
    await desativarIa(c.T.ctx, { db: app.db, agora });
    await verificar(c);
    expect((await tarefaDe(app.db, c.T.ctx, naFila.tarefaId)).status).toBe('cancelada');
  });

  it('"Não usar IA" (cancelarTarefas do paciente) cancela', async () => {
    const c = await cena();
    await withTenant(c.T.ctx, (tx) => cancelarTarefas(tx, { tenantId: c.T.tenantId, patientId: c.p.id, agora, por: c.T.nutriId }), app.db);
    await verificar(c);
  });

  it('a varredura: sem autorização para o uso (a 1.1 não tem o uso novo) → cancelada; com a 1.2 vigente → segue pronta', async () => {
    const sem = await cena();
    await withTenant({ tenantId: sem.T.tenantId, role: 'worker' }, (tx) => expirarTarefasDoTenant(tx, agora, 'teste'), app.db);
    await verificar(sem);
    const com = await cena([...AUTORIZACAO_IA_USOS_1_2]);
    await withTenant({ tenantId: com.T.tenantId, role: 'worker' }, (tx) => expirarTarefasDoTenant(tx, agora, 'teste'), app.db);
    expect((await tarefaDe(app.db, com.T.ctx, com.pronta.tarefaId)).status).toBe('pronta');
  });
});
