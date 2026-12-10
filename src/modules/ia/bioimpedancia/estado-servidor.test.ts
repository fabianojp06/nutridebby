import { afterAll, describe, expect, inject, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { cenaDeBia, relatorioPendente } from '../../../../test/bia';
import { IA_TESTE } from '../../../../test/ia';
import { comLeituraBiaDesligada, comLeituraBiaLiberada } from '../../../../test/liberar-bia';
import { patients, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import { MSG_IA } from '../constantes';
import { estadoDaLeituraBia } from './estado-servidor';

/** Plano 21B (T8, US-640): o `iaNaLeituraBia` montado no servidor, com o banco de verdade; função desligada = nada, sem consultar. */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());
const agora = new Date('2026-12-06T15:00:00Z');
type Cena = Awaited<ReturnType<typeof cenaDeBia>>;
const estado = (C: Cena, ia = IA_TESTE) => comLeituraBiaLiberada(() => estadoDaLeituraBia(C.T.ctx, C.tenant, C.p, ia, { agora, db: app.db }));

describe('estadoDaLeituraBia', () => {
  it('função desligada: nada (a tela é a de hoje, LB-D25), mesmo com tudo certo', async () => {
    const C = await cenaDeBia(app.db);
    expect(await comLeituraBiaDesligada(() => estadoDaLeituraBia(C.T.ctx, C.tenant, C.p, IA_TESTE, { agora, db: app.db }))).toEqual({ tipo: 'nada' });
  });
  it('tudo certo: o envio; com a autorização 1.1, retirada ou nunca: o aviso do paciente; aditivo 1.2: o link das Configurações', async () => {
    expect(await estado(await cenaDeBia(app.db))).toEqual({ tipo: 'envio', avisoDaCota: null });
    expect(await estado(await cenaDeBia(app.db, { autorizacao: '1.1' }))).toMatchObject({ tipo: 'aviso', texto: MSG_LEITURA_BIA.semUsoBia });
    expect(await estado(await cenaDeBia(app.db, { autorizacao: 'nenhuma' }))).toMatchObject({ tipo: 'aviso', texto: MSG_IA.semAutorizacao });
    expect(await estado(await cenaDeBia(app.db, { aditivo: '1.2' }))).toMatchObject({ tipo: 'aviso', texto: MSG_LEITURA_BIA.aditivoBia, linkConfiguracoes: true });
    expect(await estado(await cenaDeBia(app.db, { nascimento: '2015-05-05' }))).toMatchObject({ tipo: 'aviso', texto: MSG_LEITURA_BIA.menorDeIdade });
  });
  it('sem provedor ou consultório sem IA ativada: nada; paciente bloqueado: nada', async () => {
    const C = await cenaDeBia(app.db);
    expect(await estado(C, { ...IA_TESTE, modo: 'ausente' })).toEqual({ tipo: 'nada' });
    await app.db.update(tenants).set({ iaAtivadaEm: null }).where(eq(tenants.id, C.T.tenantId));
    const [semAtivar] = await app.db.select().from(tenants).where(eq(tenants.id, C.T.tenantId));
    expect(await comLeituraBiaLiberada(() => estadoDaLeituraBia(C.T.ctx, semAtivar, C.p, IA_TESTE, { agora, db: app.db }))).toEqual({ tipo: 'nada' });
    const D = await cenaDeBia(app.db);
    await withTenant(D.T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: agora, anonimizarApos: '2099-01-01' }).where(eq(patients.id, D.p.id)), app.db);
    const [bloqueado] = await withTenant(D.T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, D.p.id)), app.db);
    expect(await comLeituraBiaLiberada(() => estadoDaLeituraBia(D.T.ctx, D.tenant, bloqueado, IA_TESTE, { agora, db: app.db }))).toEqual({ tipo: 'nada' });
  });
  it('relatório pendente: a linha com a data no fuso do consultório e a situação', async () => {
    const C = await cenaDeBia(app.db);
    const r = await relatorioPendente(app.db, C.T.ctx, C.p.id, { status: 'falhou', extra: { erro: 'recusa' } });
    const e = await estado(C);
    expect(e).toMatchObject({ tipo: 'pendente', pendente: { tarefaId: r.tarefaId, status: 'falhou', motivo: 'recusa' } });
    expect(e.tipo === 'pendente' && e.pendente.criadoEm).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });
});
