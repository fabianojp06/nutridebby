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

// ---------------------------------------------------------------------------------------------------------------------
// PR 2 (T6): abrir, descartar e retomar

describe('abrirLeituraBia, descartarLeituraBia e relatorioPendente (RN-649, RN-659, RN-664)', async () => {
  const { and, eq } = await import('drizzle-orm');
  const { auditLog, iaTarefas } = await import('@/db/schema');
  const { cenaDeBia } = await import('../../../../test/bia');
  const { comLeituraBiaLiberada, comLeituraBiaDesligada } = await import('../../../../test/liberar-bia');
  const { pdfDeTeste } = await import('../../../../test/ia');
  const { abrirLeituraBia, descartarLeituraBia, relatorioPendente: pendente, urlDoRelatorioPendente } = await import('./conferencia');
  const { validarRespostaBia } = await import('./resposta');
  const { RESPOSTA_SANDBOX_BIA } = await import('../provedor-sandbox');
  const resultado = () => {
    const v = validarRespostaBia(JSON.parse(JSON.stringify(RESPOSTA_SANDBOX_BIA)), { hoje: '2026-12-06' });
    if (!v.ok) throw new Error('resposta do sandbox inválida');
    return v.resultado;
  };
  const leituras = (ctx: Parameters<typeof withTenant>[0], id: string) =>
    withTenant(ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.entidade, 'ia'), eq(auditLog.acao, 'ler'), eq(auditLog.entidadeId, id))), app.db);

  async function pronta(o: { vencida?: boolean; status?: 'pronta' | 'descartada' } = {}) {
    const C = await cenaDeBia(app.db);
    const status = o.status ?? 'pronta';
    const r = await relatorioPendente(app.db, C.T.ctx, C.p.id, {
      conteudo: await pdfDeTeste({ paginas: 1 }), status,
      extra: status === 'pronta' ? { resultado: resultado(), expiraEm: new Date(Date.now() + (o.vencida ? -1000 : 86_400_000)) } : undefined,
    });
    return { C, ...r };
  }

  it('abrir: devolve a sugestão e a URL assinada da imagem (PDF: null), com UM auditRead; só com a função liberada', async () => {
    const { C, tarefaId } = await pronta();
    expect(await comLeituraBiaDesligada(() => abrirLeituraBia(C.T.ctx, C.p.id, tarefaId, app.db))).toBeNull(); // função desligada
    expect(await leituras(C.T.ctx, tarefaId)).toHaveLength(0);
    const a = await comLeituraBiaLiberada(() => abrirLeituraBia(C.T.ctx, C.p.id, tarefaId, app.db));
    expect(a).toMatchObject({ tarefaId, formato: 'pdf', urlImagem: null });
    expect(a?.resultado.tipo).toBe('bioimpedancia');
    expect(await leituras(C.T.ctx, tarefaId)).toHaveLength(1);
  });
  it('abrir: vencida, descartada, de outro paciente ou id fora do formato → null, sem auditRead', async () => {
    const venc = await pronta({ vencida: true });
    const desc = await pronta({ status: 'descartada' });
    const ok = await pronta();
    const outro = await cenaDeBia(app.db);
    const abrir = (C: typeof ok.C, p: string, t: string) => comLeituraBiaLiberada(() => abrirLeituraBia(C.T.ctx, p, t, app.db));
    expect(await abrir(venc.C, venc.C.p.id, venc.tarefaId)).toBeNull();
    expect(await abrir(desc.C, desc.C.p.id, desc.tarefaId)).toBeNull();
    expect(await abrir(ok.C, outro.p.id, ok.tarefaId)).toBeNull();
    expect(await abrir(ok.C, ok.C.p.id, 'nao-e-id')).toBeNull();
    for (const x of [venc, desc, ok]) expect(await leituras(x.C.T.ctx, x.tarefaId)).toHaveLength(0);
  });
  it('sessão de paciente → erro, nunca vazio', async () => {
    const { C } = await pronta();
    const paciente = { tenantId: C.T.tenantId, role: 'paciente' as const, patientId: C.p.id, actorUserId: C.p.id };
    await expect(abrirLeituraBia(paciente, C.p.id, C.p.id, app.db)).rejects.toThrow(/só da sessão da nutricionista/);
    await expect(descartarLeituraBia(paciente, C.p.id, C.p.id, { db: app.db })).rejects.toThrow(/só da sessão da nutricionista/);
    await expect(pendente(paciente, C.p.id, app.db)).rejects.toThrow(/só da sessão da nutricionista/);
  });
  it('descartar: pronta → descartada, esvaziada, o relatório continua; a segunda vez → false', async () => {
    const { C, tarefaId, caminho } = await pronta();
    expect(await descartarLeituraBia(C.T.ctx, C.p.id, tarefaId, { db: app.db })).toBe(true);
    const [t] = await withTenant(C.T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, tarefaId)), app.db);
    expect(t).toMatchObject({ status: 'descartada', resultado: null, laudoPath: caminho, encerradoPor: C.T.nutriId });
    expect(await descartarLeituraBia(C.T.ctx, C.p.id, tarefaId, { db: app.db })).toBe(false);
  });
  it('retomar: devolve só id, data, situação e motivo, sem auditRead; sem relatório → null', async () => {
    const { C, tarefaId } = await pronta();
    expect(await pendente(C.T.ctx, C.p.id, app.db)).toMatchObject({ tarefaId, status: 'pronta', motivo: null });
    expect(await leituras(C.T.ctx, tarefaId)).toHaveLength(0);
    const sem = await cenaDeBia(app.db);
    expect(await pendente(sem.T.ctx, sem.p.id, app.db)).toBeNull();
  });
  it('a URL do relatório pendente: auditRead só quando devolve; outro paciente ou id inválido → null', async () => {
    const { C, tarefaId } = await pronta();
    const outro = await cenaDeBia(app.db);
    expect(await urlDoRelatorioPendente(C.T.ctx, outro.p.id, tarefaId, app.db)).toBeNull();
    expect(await leituras(C.T.ctx, tarefaId)).toHaveLength(0);
    const url = await urlDoRelatorioPendente(C.T.ctx, C.p.id, tarefaId, app.db);
    expect(url).toMatch(/^\/?.*|^http/);
    expect(url).not.toBeNull();
    expect(await leituras(C.T.ctx, tarefaId)).toHaveLength(1);
  });
});
