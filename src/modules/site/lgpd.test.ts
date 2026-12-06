import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { closeDb } from '@/db/client';
import { user } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getBoss, stopBoss } from '@/jobs/boss';
import { atenderPedidoExclusao, anonimizarVencidos } from '@/modules/pacientes/lgpd';
import { montarDados } from '@/modules/pacientes/exportacao-job';
import { listarTenantsParaVarredura } from '@/modules/plataforma/tenant-status';
import { AUTORIZACAO_OPINIAO_VERSAO } from './constantes';
import { enviarOpiniao, estatisticasDasOpinioes, listarOpinioes, publicarOpiniao, responderOpiniao } from './opinioes';

vi.mock('@/modules/plataforma/tenant-status', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/tenant-status')>();
  return { ...real, listarTenantsParaVarredura: vi.fn(real.listarTenantsParaVarredura) };
});

/**
 * Plano 28 (US-574, RN-580, T9a): as opiniões e os direitos do titular. A exclusão atendida apaga a opinião na mesma transação
 * (depois do bloqueio) e o evento `excluir` fica no `audit_log` com o `patient_id`; a anonimização apaga o que restar; a rede de
 * segurança (`anonimizarVencidos`) apaga a opinião sobrevivente de titular bloqueado ou anonimizado (a imagem antiga, simulada
 * pelo dono) e não toca a de titular ativo; a exportação leva a seção `opinioes`.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-site-lgpd-'));
const now = new Date('2026-12-01T15:00:00Z');
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});
const deps = { db: app.db };
type Row = Record<string, unknown>;
const comoDono = async (q: SQL) => (await owner.db.execute(q)).rows as Row[];

async function consultorio(): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  await comoDono(sql`update tenants set crn = 'CRN-3 12345', nome_profissional = 'Debby Silva' where id = ${T.tenantId}`);
  await comoDono(
    sql`insert into site_profissional (tenant_id, opinioes_ativas, publicado_em, opinioes_no_site, opinioes_aviso_lido_em) values (${T.tenantId}, true, now(), true, now())`,
  );
  return T;
}
type Titular = { id: string; nome: string; P: TenantContext };
/** Um titular com conta, uma consulta e a opinião enviada por ele mesmo (autorizada, com as iniciais). */
async function titular(T: TenantDeTeste, nome: string, comOpiniao = true): Promise<Titular> {
  const conta = randomUUID();
  await app.db.insert(user).values({ id: conta, name: nome, email: `lgpd-${conta.slice(0, 8)}@teste.dev`, appRole: 'paciente' });
  const p = await novoPaciente(app.db, T.ctx, { userId: conta, nome });
  await comoDono(sql`insert into consultations (tenant_id, patient_id, data) values (${T.tenantId}, ${p.id}, current_date - 3)`);
  const P: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: p.id, actorUserId: conta, ip: '203.0.113.40' };
  if (comOpiniao)
    await enviarOpiniao(P, { nota: '5', comentario: `Opinião de ${nome.split(' ')[0]}.`, autorizar: 'on', mostrarComo: 'iniciais', versao: AUTORIZACAO_OPINIAO_VERSAO }, deps);
  return { id: p.id, nome, P };
}
const doTitular = (t: Titular) => comoDono(sql`select id from opinioes where patient_id = ${t.id}`);
const semeadaPeloDono = (T: TenantDeTeste, t: Titular) =>
  comoDono(sql`insert into opinioes (tenant_id, patient_id, nota, nome_no_site) values (${T.tenantId}, ${t.id}, 4, 'Paciente')`);
const varrer = (...ts: TenantDeTeste[]) => {
  vi.mocked(listarTenantsParaVarredura).mockResolvedValueOnce(ts.map((t) => ({ id: t.tenantId, fuso: t.tenant.fuso })));
  return anonimizarVencidos(app.db, now, { dataDir });
};

describe('exclusão atendida (RN-580, US-574)', () => {
  it('apaga a opinião e a resposta na mesma transação, depois do bloqueio; o evento `excluir` fica no Histórico com o `patient_id`; sai da lista e da média na hora; a de outro titular fica', async () => {
    const T = await consultorio();
    const ana = await titular(T, 'Ana Souza');
    const bia = await titular(T, 'Bia Lima');
    const o = (await doTitular(ana))[0];
    const lida = (await comoDono(sql`select versao from opinioes where id = ${o.id as string}`))[0];
    expect(await publicarOpiniao(T.ctx, o.id as string, Number(lida.versao), deps)).toMatchObject({ ok: true });
    expect(await responderOpiniao(T.ctx, o.id as string, Number(lida.versao), 'Obrigada!', deps)).toMatchObject({ ok: true });
    expect((await estatisticasDasOpinioes(T.ctx, deps)).totalGeral).toBe(2);

    await atenderPedidoExclusao(T.ctx, T.tenant, ana.id, ana.nome, { db: app.db, boss: await getBoss(), now });

    expect(await doTitular(ana)).toEqual([]);
    expect(await doTitular(bia)).toHaveLength(1);
    const eventos = await comoDono(sql`select acao, entidade, patient_id from audit_log where tenant_id = ${T.tenantId} and entidade = 'opinioes' and acao = 'excluir'`);
    expect(eventos).toEqual([{ acao: 'excluir', entidade: 'opinioes', patient_id: ana.id }]);
    const { itens } = await listarOpinioes(T.ctx, 'todas', {}, deps);
    expect(itens.map((i) => i.nomePaciente)).toEqual(['Bia Lima']);
    expect((await estatisticasDasOpinioes(T.ctx, deps)).totalGeral).toBe(1);
    // o log da aplicação não leva o comentário (regra 3) — o `audit_log` não copia conteúdo
    expect(JSON.stringify(await comoDono(sql`select * from audit_log where tenant_id = ${T.tenantId} and patient_id = ${ana.id}`))).not.toContain('Opinião de Ana');
  });
});

describe('anonimização e rede de segurança (RN-580)', () => {
  it('a rede apaga a opinião sobrevivente de titular bloqueado (imagem antiga, simulada pelo dono) mesmo antes do prazo, e não toca a de titular ativo', async () => {
    const T = await consultorio();
    const ana = await titular(T, 'Ana Souza', false);
    const bia = await titular(T, 'Bia Lima');
    await atenderPedidoExclusao(T.ctx, T.tenant, ana.id, ana.nome, { db: app.db, boss: await getBoss(), now });
    await semeadaPeloDono(T, ana); // a imagem anterior ao Plano 28 não apagava
    expect(await doTitular(ana)).toHaveLength(1);

    await varrer(T); // `now` (1º/12) ainda está antes do prazo de anonimização: só a rede age
    expect(await doTitular(ana)).toEqual([]);
    expect(await doTitular(bia)).toHaveLength(1);
  });

  it('a anonimização (titular vencido) apaga a opinião que restar (a rede, do mesmo passo, cobre o anonimizado pela imagem antiga)', async () => {
    const T = await consultorio();
    const caio = await titular(T, 'Caio Rocha', false);
    await atenderPedidoExclusao(T.ctx, T.tenant, caio.id, caio.nome, { db: app.db, boss: await getBoss(), now });
    await semeadaPeloDono(T, caio);
    // app_anonimizar_avaliacoes (Plano 21) confere o prazo pelo `now()` do banco, que o `depois` simulado não move: o prazo vai
    // para o passado de verdade, e o vencimento no JS (`depois`) continua valendo
    await comoDono(sql`update patients set anonimizar_apos = '2020-01-01' where id = ${caio.id}`);
    const depois = new Date(now.getTime() + 21 * 366 * 86400000); // a guarda do prontuário é de 20 anos (Res. CFN 594/2017)
    vi.mocked(listarTenantsParaVarredura).mockResolvedValueOnce([{ id: T.tenantId, fuso: T.tenant.fuso }]);
    expect((await anonimizarVencidos(app.db, depois, { dataDir })).anonimizados).toBe(1);
    expect(await doTitular(caio)).toEqual([]);
  });
});

describe('exportação (US-574)', () => {
  it('dados.json: a seção `opinioes` leva nota, comentário, autorização (data e versão), "mostrar como", situação, resposta e datas — só as do titular, sem quem moderou nem quem respondeu', async () => {
    const T = await consultorio();
    const ana = await titular(T, 'Ana Souza');
    await titular(T, 'Bia Lima');
    const o = (await comoDono(sql`select id, versao from opinioes where patient_id = ${ana.id}`))[0];
    await publicarOpiniao(T.ctx, o.id as string, Number(o.versao), deps);
    await responderOpiniao(T.ctx, o.id as string, Number(o.versao), 'Obrigada!', deps);
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, ana.id, now, T.tenant.fuso, escopo), app.db);
      expect(dados.opinioes, escopo).toHaveLength(1);
      expect(Object.keys(dados.opinioes[0]).sort()).toEqual(
        ['atualizadaEm', 'autorizacaoVersao', 'autorizouPublicarEm', 'comentario', 'criadaEm', 'mostrarComo', 'nomeNoSite', 'nota', 'resposta', 'respondidaEm', 'situacao'].sort(),
      );
      expect(dados.opinioes[0]).toMatchObject({ nota: 5, comentario: 'Opinião de Ana.', autorizacaoVersao: AUTORIZACAO_OPINIAO_VERSAO, mostrarComo: 'iniciais', nomeNoSite: 'Ana S.', situacao: 'publicada', resposta: 'Obrigada!' });
      expect(JSON.stringify(dados.opinioes)).not.toContain('Bia');
    }
    const sem = await titular(T, 'Davi Sem', false);
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, sem.id, now, T.tenant.fuso, 'equipe'), app.db);
    expect(dados.opinioes).toEqual([]);
  });
});
