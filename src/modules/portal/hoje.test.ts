import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { and, count, eq, sql } from 'drizzle-orm';
import { consultaDireta } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { metaNoBanco, registroNoBanco } from '../../../test/metas';
import { envioNoBanco } from '../../../test/exames-enviados';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { accessEvents, auditLog, diaryEntries, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { mostrarNoApp } from '@/modules/exames/edicao';
import { criarExame } from '@/modules/pacientes/exames';
import { definirPesoOculto } from '@/modules/pacientes/peso-oculto';
import { somarDias } from '@/modules/pacientes/datas';
import { metasDeHoje } from '@/modules/metas/paciente';
import { questionariosAbertosDoPaciente } from '@/modules/questionarios/paciente';
import { envioDireto } from '../../../test/questionarios';
import { jaUsavaOApp } from './acesso';
import { temEnvioVisivel } from './exames-enviados';
import { faixaDeHoje } from './hoje';
import { miniJornadaDoPaciente } from './jornada';

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const tenantDe = async (id: string) => (await app.db.select().from(tenants).where(eq(tenants.id, id)))[0];
const leituras = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.select({ entidade: auditLog.entidade, n: count() }).from(auditLog).where(and(eq(auditLog.patientId, patientId), eq(auditLog.acao, 'ler'))).groupBy(auditLog.entidade), app.db).then((r) =>
    Object.fromEntries(r.map((x) => [x.entidade, x.n])),
  );

async function comDados() {
  const T = await novoTenant(app.db);
  const [p, outro] = [await novoPaciente(app.db, T.ctx), await novoPaciente(app.db, T.ctx)];
  await withTenant(
    T.ctx,
    async (tx) => {
      const [c] = (await tx.execute<{ id: string }>(sql`insert into consultations (tenant_id, patient_id, data) values (${T.tenantId}, ${p.id}, '2026-03-18') returning id`)).rows;
      await tx.execute(sql`insert into anthropometry (tenant_id, patient_id, consultation_id, data, peso_kg, altura_cm) values
        (${T.tenantId}, ${p.id}, ${c.id}, '2026-03-18', 81.37, 170), (${T.tenantId}, ${p.id}, null, '2026-09-22', 78.62, 170)`);
    },
    app.db,
  );
  return { T, p, outro, ctx: ctxPaciente(T.tenantId, p.id) };
}

describe('faixaDeHoje (P08-13, D2 do Plano 16: a faixa de Hoje numa transação)', () => {
  const agora = new Date('2026-10-08T14:05:00Z');
  const hoje = '2026-10-08';

  it('o mesmo que a mini-jornada, o jaUsavaOApp e o temEnvioVisivel separados; a leitura da antropometria auditada uma vez', async () => {
    const { T, p, outro, ctx } = await comDados();
    await consultaDireta(app.db, T.ctx, p.id, new Date('2026-10-09T17:00:00Z'), 60);
    // a do outro paciente não é a próxima (a RLS já garante; o filtro por patient_id em `futuras` é só de desempenho, P08-13)
    await consultaDireta(app.db, T.ctx, outro.id, new Date('2026-10-08T18:00:00Z'), 60);
    await withTenant(T.ctx, (tx) => tx.insert(accessEvents).values({ tenantId: T.tenantId, patientId: p.id, dia: somarDias(hoje, -1) }), app.db);
    await envioNoBanco(app.db, T.ctx, p.id, { status: 'recebido' });
    const tenant = await tenantDe(T.tenantId);
    const f = await faixaDeHoje(ctx, tenant, agora, hoje, app.db);
    expect(await leituras(T, p.id)).toEqual({ antropometria: 1 });
    expect(f).toEqual({ mini: await miniJornadaDoPaciente(ctx, tenant, agora, app.db), jaUsava: await jaUsavaOApp(ctx, hoje, app.db), exames: await temEnvioVisivel(ctx, app.db), questionarios: await questionariosAbertosDoPaciente(ctx, { db: app.db, agora }), metas: [], diasComRegistro: [] });
    // Plano 27 (§4.7): o card de questionário lê na mesma transação, sem auditRead (as leituras continuam só a da antropometria)
    expect(f).toMatchObject({ mini: { linha1: '−2,8 kg desde março' }, jaUsava: true, exames: true });
    expect(f.mini.linha2.semFuso).toMatch(/amanhã/);
  });

  it('Proposta B (RN-222): diasComRegistro = os dias, no fuso do consultório, com diário ou registro de meta — só do próprio paciente, só datas, com auditRead', async () => {
    const { T, p, outro, ctx } = await comDados();
    const tenant = await tenantDe(T.tenantId);
    const nova = (patientId: string, dataHora: string) =>
      withTenant(T.ctx, (tx) => tx.insert(diaryEntries).values({ tenantId: T.tenantId, patientId, dataHora: new Date(dataHora), refeicao: 'Almoço', texto: 'texto do paciente' }), app.db);
    // 01:30 UTC de 07/10 = 22:30 de 06/10 em São Paulo (o dia é o do consultório, não o do UTC)
    await nova(p.id, '2026-10-07T01:30:00Z');
    await nova(p.id, '2026-10-08T12:00:00Z');
    await nova(p.id, '2025-01-01T12:00:00Z'); // fora dos 120 dias
    await nova(outro.id, '2026-10-05T12:00:00Z'); // de outro paciente: nunca aparece
    const meta = await metaNoBanco(owner.db, T, p.id, { inicio: '2026-09-01' });
    await registroNoBanco(owner.db, T, p.id, meta, '2026-10-03', false); // "Não cumpri" também é registro
    await registroNoBanco(owner.db, T, p.id, meta, '2026-10-06', true); // o mesmo dia do diário: uma vez só
    const f = await faixaDeHoje(ctx, tenant, agora, hoje, app.db);
    expect(f.diasComRegistro).toEqual(['2026-10-03', '2026-10-06', '2026-10-08']);
    expect(JSON.stringify(f.diasComRegistro)).not.toContain('texto do paciente');
    expect(await leituras(T, p.id)).toMatchObject({ diario: 1, metas: 2 }); // metasDeHoje + a leitura das datas
  });

  it('só o próprio paciente: sem acesso anterior, sem envio e sem consulta dele; com o recebimento ligado, "Exames" aparece sem envio', async () => {
    const { T, outro } = await comDados();
    await withTenant(T.ctx, (tx) => tx.insert(accessEvents).values({ tenantId: T.tenantId, patientId: outro.id, dia: somarDias(hoje, -1) }), app.db);
    await envioNoBanco(app.db, T.ctx, outro.id, { status: 'recebido' });
    const novo = await novoPaciente(app.db, T.ctx);
    const ctx = ctxPaciente(T.tenantId, novo.id);
    expect(await faixaDeHoje(ctx, await tenantDe(T.tenantId), agora, hoje, app.db)).toMatchObject({ jaUsava: false, exames: false, mini: { pontos: [] } });
    expect(await leituras(T, novo.id)).toEqual({}); // sem peso, nada lido da antropometria
    await app.db.update(tenants).set({ examesPacienteAtivadoEm: new Date() }).where(eq(tenants.id, T.tenantId));
    expect((await faixaDeHoje(ctx, await tenantDe(T.tenantId), agora, hoje, app.db)).exames).toBe(true);
  });

  it('Plano 22 (RN-386, EP-D23): recebimento desligado, sem envio e com exame liberado → "Exames" aparece, na transação da faixa; o não liberado não conta', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const ctx = ctxPaciente(T.tenantId, p.id);
    const exameId = await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Rotina', data: '2026-09-01', valores: [], arquivo: null }, { db: app.db });
    expect((await faixaDeHoje(ctx, await tenantDe(T.tenantId), agora, hoje, app.db)).exames).toBe(false);
    await mostrarNoApp(T.ctx, p.id, exameId, { db: app.db });
    expect((await faixaDeHoje(ctx, await tenantDe(T.tenantId), agora, hoje, app.db)).exames).toBe(true);
    // a mesma consulta da moldura, dentro da transação da faixa (P08-13): nenhuma transação a mais
    expect(readFileSync(path.resolve('src/modules/portal/hoje.ts'), 'utf8')).toMatch(/examesVisiveis\(\s*tenant,\s*\(\) => temEnvioVisivelNaTransacao\(tx, patientId\),\s*\(\) => temExameLiberadoNaTransacao\(tx, patientId\),?\s*\)/);
  });

  it('peso oculto (RN-203): a faixa não lê a antropometria nem audita', async () => {
    const { T, p, ctx } = await comDados();
    await definirPesoOculto(T.ctx, p.id, true, { db: app.db });
    expect((await faixaDeHoje(ctx, await tenantDe(T.tenantId), agora, hoje, app.db)).mini).toMatchObject({ pontos: [] });
    expect(await leituras(T, p.id)).toEqual({});
  });

  it('Plano 27 (T8, RNF-521, P08-13): com 3 metas e 1 questionário aberto, a faixa continua numa transação só; as metas = metasDeHoje e um auditRead de `metas`', async () => {
    const { T, p, ctx } = await comDados();
    const hojeDb = String((await owner.db.execute<{ d: string }>(sql`select app_dia_no_fuso(now(), 'America/Sao_Paulo')::text as d`)).rows[0].d);
    for (let i = 0; i < 3; i++) await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hojeDb, -i), titulo: `Meta ${i}` });
    await envioDireto(app.db, T, p.id);
    const tenant = await tenantDe(T.tenantId);
    // conta as transações abertas no banco desta chamada (Hoje = o mural + esta, D2 do Plano 16)
    let transacoes = 0;
    const contado = new Proxy(app.db, {
      get(alvo, chave, receptor) {
        if (chave === 'transaction') return (...a: Parameters<typeof app.db.transaction>) => (transacoes++, alvo.transaction(...a));
        return Reflect.get(alvo, chave, receptor);
      },
    });
    const agoraReal = new Date();
    const f = await faixaDeHoje(ctx, tenant, agoraReal, hojeDb, contado);
    expect(transacoes).toBe(1);
    expect(f.metas.map((m) => m.titulo)).toEqual(['Meta 0', 'Meta 1', 'Meta 2']);
    expect(f.questionarios).toHaveLength(1);
    expect((await leituras(T, p.id)).metas).toBe(1);
    expect(f.metas).toEqual(await metasDeHoje(ctx, { db: app.db }));
  });

  it('Plano 27 (T8, RN-548): sem metas, nenhum auditRead de `metas` na faixa', async () => {
    const { T, p, ctx } = await comDados();
    await faixaDeHoje(ctx, await tenantDe(T.tenantId), agora, hoje, app.db);
    expect(await leituras(T, p.id)).not.toHaveProperty('metas');
  });

  it('só em sessão de paciente', async () => {
    const T = await novoTenant(app.db);
    await expect(faixaDeHoje(T.ctx, await tenantDe(T.tenantId), agora, hoje, app.db)).rejects.toThrow(/sessão de paciente/);
  });
});
