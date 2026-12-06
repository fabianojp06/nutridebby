import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { closeDb } from '@/db/client';
import { user } from '@/db/schema';
import { type TenantContext } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { AUTORIZACAO_OPINIAO_VERSAO } from './constantes';
import { alterarOpiniao, enviarOpiniao, naoPublicarOpiniao, publicarOpiniao, responderOpiniao } from './opinioes';

/**
 * Plano 28 (T8, RN-579, SP-D47, Review Focus 4): a corrida da moderação, com duas sessões de verdade (o `FOR UPDATE` da linha
 * e a `versao`). A tela da nutricionista leu a versão 1; o paciente altera ("Perdi 8 kg", versão 2); publicar, não publicar e
 * responder com a versão 1 dão `mudou`, sem gravar e sem evento. E publicar e alterar ao mesmo tempo: uma espera a outra, sem
 * 40P01 e sem publicar uma versão que a nutricionista não leu.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});
const deps = { db: app.db };
const comoDono = async (q: SQL) => (await owner.db.execute(q)).rows as Record<string, unknown>[];

async function cenario() {
  const T = await novoTenant(app.db);
  await comoDono(sql`update tenants set crn = 'CRN-3 12345', nome_profissional = 'Debby Silva' where id = ${T.tenantId}`);
  await comoDono(
    sql`insert into site_profissional (tenant_id, opinioes_ativas, publicado_em, opinioes_no_site, opinioes_aviso_lido_em) values (${T.tenantId}, true, now(), true, now())`,
  );
  const conta = randomUUID();
  await app.db.insert(user).values({ id: conta, name: 'Ana Souza', email: `corrida-${conta.slice(0, 8)}@teste.dev`, appRole: 'paciente' });
  const p = (await novoPaciente(app.db, T.ctx, { userId: conta })).id;
  await comoDono(sql`insert into consultations (tenant_id, patient_id, data) values (${T.tenantId}, ${p}, current_date - 3)`);
  const P: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: p, actorUserId: conta, ip: '203.0.113.31' };
  await enviarOpiniao(P, { nota: '5', comentario: 'Gostei.', autorizar: 'on', mostrarComo: 'iniciais', versao: AUTORIZACAO_OPINIAO_VERSAO }, deps);
  const linha = async () => (await comoDono(sql`select * from opinioes where patient_id = ${p}`))[0];
  const eventos = async (entidade: string) => (await comoDono(sql`select 1 from audit_log where tenant_id = ${T.tenantId} and entidade = ${entidade}`)).length;
  const alterar = (comentario: string) =>
    alterarOpiniao(P, { nota: '5', comentario, autorizar: 'on', mostrarComo: 'iniciais', versao: AUTORIZACAO_OPINIAO_VERSAO, manter: 'on' }, deps);
  return { T, P, linha, eventos, alterar };
}

describe('moderação × alteração do paciente (RN-579, SP-D47)', () => {
  it('a tela leu a versão 1; o paciente altera para "Perdi 8 kg" (versão 2): publicar, não publicar e responder com a 1 → mudou, nada gravado, nenhum evento', async () => {
    const { T, linha, eventos, alterar } = await cenario();
    const lida = await linha();
    expect(lida.versao).toBe(1);
    await alterar('Perdi 8 kg');
    expect((await linha()).versao).toBe(2);
    expect(await publicarOpiniao(T.ctx, String(lida.id), 1, deps)).toEqual({ ok: false, erro: 'mudou' });
    expect(await naoPublicarOpiniao(T.ctx, String(lida.id), 1, deps)).toEqual({ ok: false, erro: 'mudou' });
    expect(await responderOpiniao(T.ctx, String(lida.id), 1, 'Obrigada!', deps)).toEqual({ ok: false, erro: 'mudou' });
    expect(await linha()).toMatchObject({ situacao: 'nova', resposta: null, comentario: 'Perdi 8 kg' });
    expect(await eventos('opiniao_publicou')).toBe(0);
    expect(await eventos('opiniao_nao_publicou')).toBe(0);
  });

  it('publicar e o paciente alterar ao mesmo tempo (10 rodadas): um espera o outro, sem 40P01, e nunca fica publicada uma versão que a nutricionista não leu', async () => {
    for (let i = 0; i < 10; i++) {
      const { T, linha, alterar } = await cenario();
      const lida = await linha();
      const [pub, alt] = await Promise.allSettled([publicarOpiniao(T.ctx, String(lida.id), 1, deps), alterar(`Texto novo ${i}`)]);
      expect(pub.status, `publicar #${i}`).toBe('fulfilled');
      expect(alt.status, `alterar #${i}`).toBe('fulfilled');
      const fim = await linha();
      // a publicação só vale para a versão 1; se o paciente alterou depois, a linha voltou a `nova` com a versão 2
      if (fim.versao === 2) expect(fim.situacao).toBe('nova');
      else expect(fim.situacao).toBe('publicada');
    }
  });
});
