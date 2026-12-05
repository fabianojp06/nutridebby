import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { findAuditViolations } from '@/db/audit-guard';
import {
  findConteudoAudienciaViolations,
  findPacienteEscritaViolations,
  findPublicoViolations,
  findRlsViolations,
  findStaffOnlyViolations,
  PACIENTE_ESCREVE,
  PUBLICO_LIBERADO,
  STAFF_ONLY,
} from '@/db/rls-guard';
import { user } from '@/db/schema';
import { withConta, withTenant, type TenantContext } from '@/db/tenant';
import { ENTIDADE_ROTULO, listAccessHistory, rotuloDaAcao } from '@/modules/plataforma/audit';

/**
 * Plano 28 (spec §9.1, §9.2, §9.4), T4a: o que o banco garante sozinho nas duas tabelas novas — RLS (`staff_only` do site,
 * `select` do `publico` só da linha publicada pela RESTRICTIVE `site_so_publicado_ao_publico`, `patient_rls` das opiniões,
 * RESTRICTIVE `paciente_opiniao_com_conta`), CHECKs, FKs, REVOKE TRUNCATE e o tipo `site_foto` de `stored_files`. SQL cru,
 * sem módulo. As linhas de `opinioes` são semeadas pelo dono (contexto vazio), como no isolamento (SP-D51): a escrita pelas
 * sessões passa pelo gatilho `opinioes_regras` (T4b), com testes próprios mais abaixo (`opinioes_regras`, `opinioes_eventos`,
 * `opinioes_sem_apagar`). As peças SECURITY DEFINER (T4c) ficam em src/db/migrate-owner.test.ts.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

type Row = Record<string, unknown>;
const em = async (ctx: TenantContext, q: SQL): Promise<Row[]> => (await withTenant(ctx, (tx) => tx.execute(q), app.db)).rows as Row[];
const contar = async (ctx: TenantContext, q: SQL): Promise<number> => (await withTenant(ctx, (tx) => tx.execute(q), app.db)).rowCount ?? 0;
const comoDono = async (q: SQL): Promise<Row[]> => (await owner.db.execute(q)).rows as Row[];
const publico = (T: TenantDeTeste): TenantContext => ({ tenantId: T.tenantId, role: 'publico' });
const semConta = (T: TenantDeTeste, patientId: string): TenantContext => ({ tenantId: T.tenantId, role: 'paciente', patientId, semConta: true });
const naConta = (q: SQL) => withConta(randomUUID(), (tx) => tx.execute(q), app.db);

const erro = (e: unknown) => {
  const x = e as { code?: string; constraint?: string; message?: string; cause?: { code?: string; constraint?: string; message?: string } };
  return { code: x.cause?.code ?? x.code, constraint: x.cause?.constraint ?? x.constraint, message: x.cause?.message ?? x.message ?? '' };
};
/** Recusa da RLS da própria tabela (WITH CHECK), nunca de outro motivo. */
const rlsDe = (tabela: string) => (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && /row-level security/.test(message) && message.includes(`for table "${tabela}"`);
};
/** 42501 de qualquer origem (RLS ou, a partir da T4b, o gatilho opinioes_regras). */
const negado = (e: unknown) => erro(e).code === '42501';
/** 42501 de um gatilho (mensagem própria), nunca da RLS nem de permissão. */
const doGatilho = (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && !/row-level security/.test(message) && !/permission denied/.test(message);
};
const permissaoNegada = (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && /permission denied/.test(message);
};
/** A restrição certa (CHECK 23514, UNIQUE 23505, FK 23503), pelo nome. */
const restricao = (codigo: string, nome: string) => (e: unknown) => {
  const x = erro(e);
  return x.code === codigo && x.constraint === nome;
};

const site = (tenantId: string, publicado: boolean) =>
  sql`insert into site_profissional (tenant_id, publicado_em, chamada) values (${tenantId}, ${publicado ? sql`now()` : sql`null`}, 'Nutrição sem complicação')`;
const opiniao = (tenantId: string, patientId: string, extra: SQL = sql``) =>
  sql`insert into opinioes (tenant_id, patient_id, nota, nome_no_site${extra}) values (${tenantId}, ${patientId}, 5, 'Ana S.')`;

describe('site_profissional (spec §9.1)', () => {
  it('a sessão nutri cria, lê e altera a linha do próprio consultório', async () => {
    const T = await novoTenant(app.db);
    await em(T.ctx, site(T.tenantId, false));
    expect(await em(T.ctx, sql`select tenant_id, estilo, indexavel, publicado_em, mostrar_locais, opinioes_ativas from site_profissional`)).toEqual([
      { tenant_id: T.tenantId, estilo: 'claro', indexavel: true, publicado_em: null, mostrar_locais: true, opinioes_ativas: false },
    ]);
    expect(await contar(T.ctx, sql`update site_profissional set estilo = 'verde', areas_atuacao = array['Nutrição esportiva']`)).toBe(1);
    expect(await em(T.ctx, sql`select estilo, areas_atuacao from site_profissional`)).toEqual([{ estilo: 'verde', areas_atuacao: ['Nutrição esportiva'] }]);
  });

  it('a sessão nutri de outro consultório não vê nem grava a linha', async () => {
    const [A, B] = [await novoTenant(app.db), await novoTenant(app.db)];
    await em(A.ctx, site(A.tenantId, true));
    expect(await em(B.ctx, sql`select 1 from site_profissional`)).toEqual([]);
    await expect(em(B.ctx, site(A.tenantId, true))).rejects.toSatisfy(rlsDe('site_profissional'));
  });

  it('staff_only: a sessão de paciente não lê nem grava, nem a linha publicada do próprio consultório', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await em(T.ctx, site(T.tenantId, true));
    const P = ctxPaciente(T.tenantId, p.id);
    expect(await em(P, sql`select 1 from site_profissional`)).toEqual([]);
    expect(await contar(P, sql`update site_profissional set chamada = 'x'`)).toBe(0);
    expect(await contar(P, sql`delete from site_profissional`)).toBe(0);
    const S = await novoTenant(app.db);
    const q = await novoPaciente(app.db, S.ctx);
    await expect(em(ctxPaciente(S.tenantId, q.id), site(S.tenantId, false))).rejects.toSatisfy(rlsDe('site_profissional'));
  });

  it('publico: lê só a linha publicada (RESTRICTIVE site_so_publicado_ao_publico), nada por SELECT … FOR UPDATE, e não grava', async () => {
    const [Pub, Rasc] = [await novoTenant(app.db), await novoTenant(app.db)];
    await em(Pub.ctx, site(Pub.tenantId, true));
    await em(Rasc.ctx, site(Rasc.tenantId, false));
    // as duas linhas existem: é a política que esconde a não publicada
    expect(await comoDono(sql`select count(*)::int as n from site_profissional where tenant_id in (${Pub.tenantId}, ${Rasc.tenantId})`)).toEqual([{ n: 2 }]);
    expect(await em(publico(Pub), sql`select tenant_id from site_profissional`)).toEqual([{ tenant_id: Pub.tenantId }]);
    expect(await em(publico(Rasc), sql`select tenant_id from site_profissional`)).toEqual([]);
    expect(await em(publico(Pub), sql`select tenant_id from site_profissional for update`)).toEqual([]);
    expect(await em(publico(Rasc), sql`select tenant_id from site_profissional for update`)).toEqual([]);
    expect(await contar(publico(Pub), sql`update site_profissional set chamada = 'x'`)).toBe(0);
    expect(await contar(publico(Pub), sql`delete from site_profissional`)).toBe(0);
    const Novo = await novoTenant(app.db);
    await expect(em(publico(Novo), site(Novo.tenantId, true))).rejects.toSatisfy(rlsDe('site_profissional'));
    // controle: tirar do ar esconde a linha do publico na hora
    await em(Pub.ctx, sql`update site_profissional set publicado_em = null`);
    expect(await em(publico(Pub), sql`select 1 from site_profissional`)).toEqual([]);
  });

  it('a política site_so_publicado_ao_publico existe, é RESTRICTIVE, FOR SELECT e olha publicado_em (nome fora do prefixo publico%, SP-D50)', async () => {
    const r = await comoDono(
      sql`select permissive, cmd, qual from pg_policies where schemaname = 'public' and tablename = 'site_profissional' and policyname = 'site_so_publicado_ao_publico'`,
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ permissive: 'RESTRICTIVE', cmd: 'SELECT' });
    expect(String(r[0].qual)).toMatch(/publicado_em IS NOT NULL/);
    expect(String(r[0].qual)).toMatch(/app_current_role\(\) IS DISTINCT FROM 'publico'/);
  });

  it('conta: não vê nem grava', async () => {
    const T = await novoTenant(app.db);
    await em(T.ctx, site(T.tenantId, true));
    expect((await naConta(sql`select 1 from site_profissional where tenant_id is not null`)).rows).toEqual([]);
    const Novo = await novoTenant(app.db);
    await expect(naConta(site(Novo.tenantId, true))).rejects.toSatisfy(rlsDe('site_profissional'));
  });

  it('CHECKs: estilo, link sem https://, 9 áreas, 9 formações, tamanhos, "Mostrar opiniões no site" sem "Li o aviso" e foto fora do prefixo → 23514', async () => {
    const T = await novoTenant(app.db);
    const casos: [SQL, string][] = [
      [sql`estilo = 'azul'`, 'site_profissional_estilo_valido'],
      [sql`link_instagram = 'http://instagram.com/debby'`, 'site_profissional_link_instagram_valido'],
      [sql`link_site = 'https://debby .com.br'`, 'site_profissional_link_site_valido'],
      [sql`link_youtube = 'https://youtube.com/' || repeat('a', 181)`, 'site_profissional_link_youtube_valido'],
      [sql`areas_atuacao = array['1','2','3','4','5','6','7','8','9']`, 'site_profissional_areas_limite'],
      [sql`formacao = array['1','2','3','4','5','6','7','8','9']`, 'site_profissional_formacao_limite'],
      [sql`chamada = repeat('a', 81)`, 'site_profissional_chamada_tamanho'],
      [sql`apresentacao = repeat('a', 1501)`, 'site_profissional_apresentacao_tamanho'],
      [sql`opinioes_no_site = true`, 'site_profissional_opinioes_aviso_lido'],
      [sql`foto_path = ${`${randomUUID()}/site_foto/x.jpg`}`, 'site_profissional_foto_do_tenant'],
      [sql`foto_path = ${`${T.tenantId}/logo/x.jpg`}`, 'site_profissional_foto_do_tenant'],
      // M1 (revisão da T4a): o prefixo é literal — `_` não é curinga (starts_with, não like)
      [sql`foto_path = ${`${T.tenantId}/siteXfoto/x.jpg`}`, 'site_profissional_foto_do_tenant'],
    ];
    await em(T.ctx, site(T.tenantId, false));
    for (const [set, nome] of casos) await expect(em(T.ctx, sql`update site_profissional set ${set}`), nome).rejects.toSatisfy(restricao('23514', nome));
    // controles: os limites passam
    await em(
      T.ctx,
      sql`update site_profissional set areas_atuacao = array['1','2','3','4','5','6','7','8'], chamada = repeat('a', 80),
            link_youtube = 'https://youtube.com/' || repeat('a', 180), opinioes_no_site = true, opinioes_aviso_lido_em = now()`,
    );
  });

  it('foto: FK para stored_files (caminho), única, e o ponteiro vai a nulo quando o arquivo sai (ON DELETE SET NULL)', async () => {
    const T = await novoTenant(app.db);
    const caminho = `${T.tenantId}/site_foto/${randomUUID()}.jpg`;
    await em(T.ctx, site(T.tenantId, false));
    await expect(em(T.ctx, sql`update site_profissional set foto_path = ${caminho}`)).rejects.toSatisfy(restricao('23503', 'site_profissional_foto_path_stored_files_caminho_fk'));
    await em(T.ctx, sql`insert into stored_files (tenant_id, tipo, caminho, bytes, mime) values (${T.tenantId}, 'site_foto', ${caminho}, 10, 'image/jpeg')`);
    await em(T.ctx, sql`update site_profissional set foto_path = ${caminho}`);
    await em(T.ctx, sql`delete from stored_files where caminho = ${caminho}`);
    expect(await em(T.ctx, sql`select foto_path from site_profissional`)).toEqual([{ foto_path: null }]);
  });

  it('stored_files aceita site_foto sem dono e recusa com dono (stored_files_dono, regra 9)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await em(T.ctx, sql`insert into stored_files (tenant_id, tipo, caminho, bytes, mime) values (${T.tenantId}, 'site_foto', ${`${T.tenantId}/site_foto/${randomUUID()}.jpg`}, 10, 'image/jpeg')`);
    await expect(
      em(
        T.ctx,
        sql`insert into stored_files (tenant_id, tipo, caminho, bytes, mime, patient_id) values (${T.tenantId}, 'site_foto', ${`${T.tenantId}/site_foto/${randomUUID()}.jpg`}, 10, 'image/jpeg', ${p.id})`,
      ),
    ).rejects.toSatisfy(restricao('23514', 'stored_files_dono'));
  });

  it('M4: a linha com foto não se apaga (site_profissional_sem_apagar_com_foto, 42501; regra 9) — a foto sai antes, por apagarArquivo', async () => {
    const T = await novoTenant(app.db);
    const caminho = `${T.tenantId}/site_foto/${randomUUID()}.jpg`;
    await em(T.ctx, sql`insert into stored_files (tenant_id, tipo, caminho, bytes, mime) values (${T.tenantId}, 'site_foto', ${caminho}, 10, 'image/jpeg')`);
    await em(T.ctx, site(T.tenantId, true));
    await em(T.ctx, sql`update site_profissional set foto_path = ${caminho}`);
    await expect(em(T.ctx, sql`delete from site_profissional`)).rejects.toSatisfy(doGatilho);
    await expect(em({ tenantId: T.tenantId, role: 'worker' }, sql`delete from site_profissional`)).rejects.toSatisfy(doGatilho);
    await expect(comoDono(sql`delete from site_profissional where tenant_id = ${T.tenantId}`)).rejects.toSatisfy(doGatilho);
    expect(await comoDono(sql`select foto_path from site_profissional where tenant_id = ${T.tenantId}`)).toEqual([{ foto_path: caminho }]);
    // a foto sai (o ponteiro vai a nulo pela FK) e então a linha se apaga
    await em(T.ctx, sql`delete from stored_files where caminho = ${caminho}`);
    expect(await contar(T.ctx, sql`delete from site_profissional`)).toBe(1);
  });

  it('TRUNCATE revogado do app → 42501', async () => {
    const T = await novoTenant(app.db);
    await expect(em(T.ctx, sql`truncate site_profissional`)).rejects.toSatisfy(permissaoNegada);
  });
});

describe('opinioes (spec §9.2)', () => {
  async function cenario() {
    const T = await novoTenant(app.db);
    const [p1, p2] = [(await novoPaciente(app.db, T.ctx)).id, (await novoPaciente(app.db, T.ctx)).id];
    await comoDono(opiniao(T.tenantId, p1));
    await comoDono(opiniao(T.tenantId, p2));
    return { T, p1, p2 };
  }

  it('a sessão de paciente com conta lê só a própria; P2 não lê nem altera a de P1', async () => {
    const { T, p1, p2 } = await cenario();
    expect(await em(ctxPaciente(T.tenantId, p2), sql`select patient_id from opinioes`)).toEqual([{ patient_id: p2 }]);
    expect(await em(ctxPaciente(T.tenantId, p1), sql`select patient_id from opinioes`)).toEqual([{ patient_id: p1 }]);
    expect(await contar(ctxPaciente(T.tenantId, p2), sql`delete from opinioes where patient_id = ${p1}`)).toBe(0);
    expect(await comoDono(sql`select count(*)::int as n from opinioes where tenant_id = ${T.tenantId}`)).toEqual([{ n: 2 }]);
  });

  it('a sessão nutri lê as do próprio consultório; a de outro consultório não', async () => {
    const { T } = await cenario();
    expect(await em(T.ctx, sql`select 1 from opinioes`)).toHaveLength(2);
    const B = await novoTenant(app.db);
    expect(await em(B.ctx, sql`select 1 from opinioes`)).toEqual([]);
  });

  it('publico e conta não leem nem gravam (o publico só pelas funções de projeção, §9.3)', async () => {
    const { T } = await cenario();
    expect(await em(publico(T), sql`select 1 from opinioes`)).toEqual([]);
    expect((await naConta(sql`select 1 from opinioes where tenant_id = ${T.tenantId}`)).rows).toEqual([]);
    const p3 = (await novoPaciente(app.db, T.ctx)).id;
    // o gatilho opinioes_regras devolve NEW sem conferir nada ao publico e à conta: a recusa é da RLS (SP-D51)
    await expect(em(publico(T), opiniao(T.tenantId, p3))).rejects.toSatisfy(rlsDe('opinioes'));
    await expect(naConta(opiniao(T.tenantId, p3))).rejects.toSatisfy(rlsDe('opinioes'));
    expect(await contar(publico(T), sql`update opinioes set comentario = 'x'`)).toBe(0);
    expect(await contar(publico(T), sql`delete from opinioes`)).toBe(0);
  });

  it('paciente_opiniao_com_conta: a sessão de paciente sem login não lê, não altera, não apaga e não cria, nem a própria', async () => {
    const { T, p1 } = await cenario();
    expect(await em(semConta(T, p1), sql`select 1 from opinioes`)).toEqual([]);
    expect(await contar(semConta(T, p1), sql`update opinioes set comentario = 'x'`)).toBe(0);
    expect(await contar(semConta(T, p1), sql`delete from opinioes`)).toBe(0);
    const p3 = (await novoPaciente(app.db, T.ctx)).id;
    await expect(em(semConta(T, p3), opiniao(T.tenantId, p3))).rejects.toSatisfy(negado);
    expect(await comoDono(sql`select count(*)::int as n from opinioes where tenant_id = ${T.tenantId}`)).toEqual([{ n: 2 }]);
  });

  it('a política paciente_opiniao_com_conta existe, é RESTRICTIVE, FOR ALL e exige a conta no USING e no WITH CHECK', async () => {
    const r = await comoDono(
      sql`select permissive, cmd, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'opinioes' and policyname = 'paciente_opiniao_com_conta'`,
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ permissive: 'RESTRICTIVE', cmd: 'ALL' });
    for (const e of [r[0].qual, r[0].with_check]) {
      expect(String(e)).toMatch(/app_current_role\(\) IS DISTINCT FROM 'paciente'/);
      expect(String(e)).toMatch(/app_current_user\(\) IS NOT NULL/);
    }
  });

  it('CHECKs da §9.2 → 23514', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    const com = (cols: SQL, vals: SQL) => sql`insert into opinioes (tenant_id, patient_id, nome_no_site, ${cols}) values (${T.tenantId}, ${p}, 'Ana S.', ${vals})`;
    const casos: [SQL, string][] = [
      [com(sql`nota`, sql`0`), 'opinioes_nota_faixa'],
      [com(sql`nota`, sql`6`), 'opinioes_nota_faixa'],
      [com(sql`nota, comentario`, sql`5, repeat('a', 601)`), 'opinioes_comentario_tamanho'],
      [com(sql`nota, situacao, moderada_em`, sql`5, 'publicada', now()`), 'opinioes_publicada_autorizada'],
      [com(sql`nota, autorizacao_versao`, sql`5, 'opiniao-publicar-1.0'`), 'opinioes_autorizacao_par'],
      [com(sql`nota, autorizou_publicar_em`, sql`5, now()`), 'opinioes_autorizacao_par'],
      [com(sql`nota, autorizou_publicar_em, autorizacao_versao`, sql`5, now(), 'v1'`), 'opinioes_autorizacao_versao_formato'],
      [com(sql`nota, mostrar_como`, sql`5, 'nome'`), 'opinioes_mostrar_como_valido'],
      [sql`insert into opinioes (tenant_id, patient_id, nota, nome_no_site) values (${T.tenantId}, ${p}, 5, repeat('a', 41))`, 'opinioes_nome_no_site_tamanho'],
      [com(sql`nota, situacao, moderada_em`, sql`5, 'apagada', now()`), 'opinioes_situacao_valida'],
      [com(sql`nota, situacao`, sql`5, 'nao_publicada'`), 'opinioes_moderada_em_situacao'],
      [com(sql`nota, moderada_em`, sql`5, now()`), 'opinioes_moderada_em_situacao'],
      [com(sql`nota, moderada_por`, sql`5, gen_random_uuid()`), 'opinioes_moderada_por_com_data'],
      [com(sql`nota, resposta, respondida_por, respondida_em`, sql`5, repeat('a', 601), gen_random_uuid(), now()`), 'opinioes_resposta_tamanho'],
      // os três da resposta: juntos ou nulos
      [com(sql`nota, resposta, respondida_em`, sql`5, 'Obrigada!', now()`), 'opinioes_resposta_completa'],
      [com(sql`nota, resposta, respondida_por`, sql`5, 'Obrigada!', gen_random_uuid()`), 'opinioes_resposta_completa'],
      [com(sql`nota, respondida_por, respondida_em`, sql`5, gen_random_uuid(), now()`), 'opinioes_resposta_completa'],
    ];
    for (const [q, nome] of casos) await expect(comoDono(q), nome).rejects.toSatisfy(restricao('23514', nome));
    // controle: a linha completa e válida passa
    await comoDono(
      com(
        sql`nota, comentario, autorizou_publicar_em, autorizacao_versao, mostrar_como, situacao, moderada_por, moderada_em, resposta, respondida_por, respondida_em`,
        sql`5, repeat('a', 600), now(), 'opiniao-publicar-1.0', 'anonimo', 'publicada', gen_random_uuid(), now(), 'Obrigada!', gen_random_uuid(), now()`,
      ),
    );
    // uma por paciente
    await expect(comoDono(opiniao(T.tenantId, p))).rejects.toSatisfy(restricao('23505', 'opinioes_tenant_paciente_unique'));
  });

  it('FK composta: paciente de outro consultório → 23503', async () => {
    const [A, B] = [await novoTenant(app.db), await novoTenant(app.db)];
    const deB = (await novoPaciente(app.db, B.ctx)).id;
    await expect(comoDono(opiniao(A.tenantId, deB))).rejects.toSatisfy(restricao('23503', 'opinioes_paciente_fk'));
  });

  it('TRUNCATE revogado do app → 42501', async () => {
    const T = await novoTenant(app.db);
    await expect(em(T.ctx, sql`truncate opinioes`)).rejects.toSatisfy(permissaoNegada);
  });
});

/**
 * T4b (spec §9.2, RN-574 a RN-581, SP-D41, SP-D63, SP-D66, SP-D68): os gatilhos opinioes_regras, opinioes_eventos e
 * opinioes_sem_apagar. Cenário elegível: pedido ligado (linha do site com `opinioes_ativas`), paciente ativo de 1991, com
 * um atendimento (`consultations`) e a sessão de paciente com conta (`ctxPaciente`, com ator).
 */
const VERSAO = 'opiniao-publicar-1.0';
type Elegivel = { T: TenantDeTeste; p: string; P: TenantContext; conta: string };

/**
 * Cenário elegível: pedido ligado e, por padrão, o site publicado mostrando opiniões (`no_site`, com CRN e nome profissional:
 * sem ele a autorização é recusada, N-M1), paciente ativo de 1991 com conta (`patients.user_id` = a conta da sessão) e um
 * atendimento (`consultations`).
 */
async function elegivel(
  extra: { ativas?: boolean; noSite?: boolean; atendimento?: 'consulta' | 'agenda' | 'nenhum'; paciente?: Parameters<typeof novoPaciente>[2] } = {},
): Promise<Elegivel> {
  const T = await novoTenant(app.db);
  const noSite = extra.noSite ?? true;
  if (noSite) await comoDono(sql`update tenants set crn = 'CRN-3 12345', nome_profissional = 'Debby Silva' where id = ${T.tenantId}`);
  await comoDono(
    sql`insert into site_profissional (tenant_id, opinioes_ativas, publicado_em, opinioes_no_site, opinioes_aviso_lido_em)
        values (${T.tenantId}, ${extra.ativas ?? true}, ${noSite ? sql`now()` : sql`null`}, ${noSite}, ${noSite ? sql`now()` : sql`null`})`,
  );
  const conta = randomUUID();
  await app.db.insert(user).values({ id: conta, name: 'Ana Souza', email: `op-${conta.slice(0, 8)}@teste.dev`, appRole: 'paciente' });
  const p = (await novoPaciente(app.db, T.ctx, { userId: conta, ...extra.paciente })).id;
  const atendimento = extra.atendimento ?? 'consulta';
  if (atendimento === 'consulta') await comoDono(sql`insert into consultations (tenant_id, patient_id, data) values (${T.tenantId}, ${p}, current_date - 3)`);
  if (atendimento === 'agenda') await realizada(T.tenantId, p);
  return { T, p, P: ctxPaciente(T.tenantId, p, conta), conta };
}
const consultaNaAgenda = (tenantId: string, p: string, status: string, diasAtras = 3) =>
  comoDono(sql`insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem, status)
                values (${tenantId}, ${p}, now() - make_interval(days => ${diasAtras}), now() - make_interval(days => ${diasAtras}) + interval '1 hour', 'presencial', 'nutri', ${status})`);
const realizada = (tenantId: string, p: string) => consultaNaAgenda(tenantId, p, 'realizada');

/** O INSERT do módulo (T7): nota, comentário, nome calculado e, com a caixa marcada, a versão do texto exibido. */
const dar = (E: Elegivel, extra: { autorizar?: boolean; comentario?: string; mostrarComo?: 'iniciais' | 'anonimo' } = {}) =>
  em(
    E.P,
    sql`insert into opinioes (tenant_id, patient_id, nota, comentario, nome_no_site, mostrar_como, autorizacao_versao)
        values (${E.T.tenantId}, ${E.p}, 4, ${extra.comentario ?? 'Atendimento atencioso.'}, 'Ana S.', ${extra.mostrarComo ?? 'iniciais'},
                ${extra.autorizar === false ? null : VERSAO})
        returning *`,
  );
const linha = async (E: Elegivel) => (await comoDono(sql`select * from opinioes where tenant_id = ${E.T.tenantId} and patient_id = ${E.p}`))[0];
const eventos = (E: Elegivel) =>
  comoDono(sql`select acao, entidade, entidade_id, patient_id, actor_user_id from audit_log
               where tenant_id = ${E.T.tenantId} and entidade like 'opiniao_%' order by criado_em, id`);
const worker = (E: Elegivel): TenantContext => ({ tenantId: E.T.tenantId, role: 'worker' });

describe('opinioes_regras — INSERT (spec §9.2, RN-574)', () => {
  it('o paciente com conta elegível dá a opinião: nasce nova, versão 1, sem moderação nem resposta, com as datas e a autorização do gatilho', async () => {
    const E = await elegivel();
    const [r] = await withTenant(
      E.P,
      async (tx) =>
        (
          await tx.execute(sql`insert into opinioes (tenant_id, patient_id, nota, comentario, nome_no_site, mostrar_como, autorizacao_versao,
                                 autorizou_publicar_em, situacao, versao, moderada_por, moderada_em, resposta, respondida_por, respondida_em, created_at, updated_at)
                               values (${E.T.tenantId}, ${E.p}, 5, 'Gostei.', 'Ana S.', 'anonimo', ${VERSAO},
                                 '2020-01-01', 'publicada', 7, gen_random_uuid(), now(), 'Obrigada!', gen_random_uuid(), now(), '2020-01-01', '2020-01-01')
                               returning *, now() as inicio_da_transacao`)
        ).rows as Row[],
      app.db,
    );
    expect(r).toMatchObject({ situacao: 'nova', versao: 1, moderada_por: null, moderada_em: null, resposta: null, respondida_por: null, respondida_em: null });
    expect(r.nome_no_site).toBe('Paciente'); // anonimo
    expect(r.autorizacao_versao).toBe(VERSAO);
    // clock_timestamp() do gatilho, não o que o módulo mandou
    const [criada, alterada, autorizou, inicio] = [r.created_at, r.updated_at, r.autorizou_publicar_em, r.inicio_da_transacao].map((x) => new Date(String(x)).getTime());
    expect(criada).toBeGreaterThanOrEqual(inicio);
    expect(alterada).toBe(criada);
    expect(autorizou).toBe(criada);
  });

  it('D2 (privacidade por padrão, LGPD art. 46, § 2º): sem "mostrar como", nasce anônima ("Paciente"), mesmo com o nome mandado; sem a caixa marcada, nenhuma autorização (a data mandada sem versão vai a nulo)', async () => {
    const E = await elegivel();
    await em(E.P, sql`insert into opinioes (tenant_id, patient_id, nota, nome_no_site, autorizou_publicar_em) values (${E.T.tenantId}, ${E.p}, 3, 'Ana S.', now())`);
    expect(await linha(E)).toMatchObject({ autorizou_publicar_em: null, autorizacao_versao: null, nome_no_site: 'Paciente', mostrar_como: 'anonimo' });
    // sem nome nenhum: o gatilho preenche "Paciente" (nunca 23502)
    const F = await elegivel();
    await em(F.P, sql`insert into opinioes (tenant_id, patient_id, nota) values (${F.T.tenantId}, ${F.p}, 4)`);
    expect(await linha(F)).toMatchObject({ nome_no_site: 'Paciente', mostrar_como: 'anonimo' });
  });

  it('"iniciais" só se o paciente escolher: mantém o nome calculado pelo módulo', async () => {
    const E = await elegivel();
    await em(E.P, sql`insert into opinioes (tenant_id, patient_id, nota, nome_no_site, mostrar_como) values (${E.T.tenantId}, ${E.p}, 3, 'Ana S.', 'iniciais')`);
    expect(await linha(E)).toMatchObject({ nome_no_site: 'Ana S.', mostrar_como: 'iniciais' });
  });

  it('N-M1 (RN-576): com o site sem mostrar opiniões (no_site falso), a autorização no INSERT é recusada (42501); sem ela, a opinião vai só para a nutricionista', async () => {
    for (const cenario of [
      () => elegivel({ noSite: false }),
      async () => {
        const E = await elegivel();
        await comoDono(sql`update site_profissional set opinioes_no_site = false where tenant_id = ${E.T.tenantId}`);
        return E;
      },
      async () => {
        const E = await elegivel();
        await comoDono(sql`update site_profissional set publicado_em = null where tenant_id = ${E.T.tenantId}`);
        return E;
      },
    ]) {
      const E = await cenario();
      await expect(dar(E)).rejects.toSatisfy(doGatilho);
      expect(await linha(E)).toBeUndefined();
      await dar(E, { autorizar: false });
      expect(await linha(E)).toMatchObject({ autorizacao_versao: null, autorizou_publicar_em: null });
    }
  });

  it('R-M2: nota, "mostrar como" e nome no site nulos vindos do paciente → 42501 do gatilho (nunca 23502 com a linha no log)', async () => {
    const E = await elegivel();
    const ins = (cols: SQL, vals: SQL) => em(E.P, sql`insert into opinioes (tenant_id, patient_id, ${cols}) values (${E.T.tenantId}, ${E.p}, ${vals})`);
    await expect(ins(sql`nota, nome_no_site`, sql`null, 'Ana S.'`), 'nota').rejects.toSatisfy(doGatilho);
    await expect(ins(sql`nota, mostrar_como, nome_no_site`, sql`4, null, 'Ana S.'`), 'mostrar_como').rejects.toSatisfy(doGatilho);
    await expect(ins(sql`nota, mostrar_como, nome_no_site`, sql`4, 'iniciais', null`), 'nome_no_site').rejects.toSatisfy(doGatilho);
    expect(await linha(E)).toBeUndefined();
  });

  it('o atendimento vale também pela consulta realizada da agenda', async () => {
    const E = await elegivel({ atendimento: 'agenda' });
    await dar(E);
    expect(await linha(E)).toMatchObject({ situacao: 'nova' });
  });

  it('recusas do gatilho (42501): pedido desligado, sem linha do site, consultório suspenso, sem data de nascimento, sem atendimento, titular arquivado ou bloqueado', async () => {
    const desligado = await elegivel({ ativas: false });
    await expect(dar(desligado), 'desligado').rejects.toSatisfy(doGatilho);

    const semSite = await elegivel();
    await comoDono(sql`delete from site_profissional where tenant_id = ${semSite.T.tenantId}`);
    await expect(dar(semSite), 'sem linha do site').rejects.toSatisfy(doGatilho);

    const suspenso = await elegivel();
    await comoDono(sql`update tenants set status = 'suspensa' where id = ${suspenso.T.tenantId}`);
    await expect(dar(suspenso), 'suspenso (SP-D76)').rejects.toSatisfy(doGatilho);

    const semData = await elegivel({ paciente: { dataNascimento: null, origem: 'agendamento_publico' } });
    await expect(dar(semData), 'sem data de nascimento').rejects.toSatisfy(doGatilho);

    const semAtendimento = await elegivel({ atendimento: 'nenhum' });
    for (const [i, status] of ['agendada', 'confirmada', 'faltou'].entries()) await consultaNaAgenda(semAtendimento.T.tenantId, semAtendimento.p, status, i + 1);
    await expect(dar(semAtendimento), 'sem consulta realizada nem atendimento').rejects.toSatisfy(doGatilho);

    for (const status of ['arquivado', 'bloqueado']) {
      const E = await elegivel();
      await comoDono(sql`update patients set status = ${status} where id = ${E.p}`);
      await expect(dar(E), status).rejects.toSatisfy(negado);
    }
    expect(await comoDono(sql`select count(*)::int as n from opinioes where tenant_id in (${desligado.T.tenantId}, ${semSite.T.tenantId}, ${suspenso.T.tenantId}, ${semData.T.tenantId}, ${semAtendimento.T.tenantId})`)).toEqual([{ n: 0 }]);
  });

  it('18 anos no dia, no fuso do consultório (servidor em UTC): na véspera do aniversário recusa; no dia, passa', async () => {
    // um fuso em que a data local difere da data UTC agora: Pago Pago (UTC-11) de 00h a 11h UTC, Kiritimati (UTC+14) depois
    const [{ hora }] = await comoDono(sql`select extract(hour from now() at time zone 'UTC')::int as hora`);
    const fuso = Number(hora) < 10 ? 'Pacific/Pago_Pago' : 'Pacific/Kiritimati';
    const datas = async () =>
      (await comoDono(sql`select (now() at time zone ${fuso})::date::text as local, (now() at time zone 'UTC')::date::text as utc`))[0] as { local: string; utc: string };
    const { local, utc } = await datas();
    expect(local).not.toBe(utc); // pré-condição do teste
    const menos18 = (d: string) => `${Number(d.slice(0, 4)) - 18}${d.slice(4)}`;

    // 18 anos completos pela data UTC, mas ainda 17 no fuso do consultório (Pago Pago) — ou o contrário (Kiritimati)
    const vespera = local < utc ? menos18(utc) : null;
    const noDia = menos18(local);
    const fusoDo = async (E: Elegivel) => comoDono(sql`update tenants set fuso = ${fuso} where id = ${E.T.tenantId}`);
    if (vespera) {
      const E = await elegivel({ paciente: { dataNascimento: vespera } });
      await fusoDo(E);
      await expect(dar(E), `véspera (${vespera}, hoje local ${local})`).rejects.toSatisfy(doGatilho);
    }
    const E = await elegivel({ paciente: { dataNascimento: noDia } });
    await fusoDo(E);
    await dar(E); // 18 anos hoje no fuso do consultório
    // 17 anos e 364 dias: recusa em qualquer fuso
    const [{ amanha }] = await comoDono(sql`select ((now() at time zone ${fuso})::date + 1 - interval '18 years')::date::text as amanha`);
    const F = await elegivel({ paciente: { dataNascimento: String(amanha) } });
    await fusoDo(F);
    await expect(dar(F), '17 anos').rejects.toSatisfy(doGatilho);
  });

  it('a equipe e o worker não criam opinião (42501 do gatilho); a sessão de paciente sem conta também não', async () => {
    const E = await elegivel();
    const ins = opiniao(E.T.tenantId, E.p);
    await expect(em(E.T.ctx, ins), 'nutri').rejects.toSatisfy(doGatilho);
    await expect(em(worker(E), ins), 'worker').rejects.toSatisfy(doGatilho);
    await expect(em(semConta(E.T, E.p), ins), 'semConta').rejects.toSatisfy(negado);
    expect(await linha(E)).toBeUndefined();
  });

  it('recusas da RLS ("row-level security"): nutri de outro consultório, publico, conta e P2 gravando para P1', async () => {
    const E = await elegivel();
    const B = await novoTenant(app.db);
    const ins = opiniao(E.T.tenantId, E.p);
    await expect(em(B.ctx, ins), 'nutri de B').rejects.toSatisfy(rlsDe('opinioes'));
    await expect(em(publico(E.T), ins), 'publico').rejects.toSatisfy(rlsDe('opinioes'));
    await expect(naConta(ins), 'conta').rejects.toSatisfy(rlsDe('opinioes'));
    const p2 = (await novoPaciente(app.db, E.T.ctx)).id;
    await expect(em(ctxPaciente(E.T.tenantId, p2), ins), 'P2 por P1').rejects.toSatisfy(rlsDe('opinioes'));
    expect(await linha(E)).toBeUndefined();
  });
});

describe('opinioes_regras — UPDATE do paciente (spec §9.2, RN-579, SP-D41, SP-D66, SP-D68)', () => {
  /** Opinião autorizada e publicada pela nutricionista (versão 1). */
  async function publicada() {
    const E = await elegivel();
    await dar(E);
    await em(E.T.ctx, sql`update opinioes set situacao = 'publicada'`);
    expect(await linha(E)).toMatchObject({ situacao: 'publicada', versao: 1, moderada_por: E.T.nutriId });
    return E;
  }

  it('mudar a nota: versão + 1, volta a nova e a moderação some; a resposta fica', async () => {
    const E = await publicada();
    await em(E.T.ctx, sql`update opinioes set resposta = 'Obrigada!'`);
    await em(E.P, sql`update opinioes set nota = 2`);
    expect(await linha(E)).toMatchObject({ nota: 2, versao: 2, situacao: 'nova', moderada_por: null, moderada_em: null, resposta: 'Obrigada!' });
  });

  it('mudar só o nome no site de uma opinião publicada também sobe a versão e volta a nova (SP-D66)', async () => {
    const E = await publicada();
    await em(E.P, sql`update opinioes set nome_no_site = 'Ana Souza S.'`);
    expect(await linha(E)).toMatchObject({ nome_no_site: 'Ana Souza S.', versao: 2, situacao: 'nova', moderada_por: null, moderada_em: null });
  });

  it('mudar o comentário ou "mostrar como" sobe a versão; "anonimo" força "Paciente"; updated_at do relógio do banco', async () => {
    const E = await publicada();
    const antes = await linha(E);
    await em(E.P, sql`update opinioes set comentario = 'Mudei de ideia.', updated_at = '2020-01-01'`);
    await em(E.P, sql`update opinioes set mostrar_como = 'anonimo'`);
    const depois = await linha(E);
    expect(depois).toMatchObject({ comentario: 'Mudei de ideia.', mostrar_como: 'anonimo', nome_no_site: 'Paciente', versao: 3, situacao: 'nova' });
    expect(new Date(String(depois.updated_at)).getTime()).toBeGreaterThan(new Date(String(antes.updated_at)).getTime());
    expect(depois.created_at).toEqual(antes.created_at);
  });

  it('retirar a autorização (versão nula): os dois campos vão a nulo juntos, nao_publicada com moderada_em e sem moderada_por (M5: nunca 23514)', async () => {
    for (const retirar of [sql`autorizou_publicar_em = null, autorizacao_versao = null`, sql`autorizacao_versao = null`]) {
      const E = await publicada();
      await em(E.P, sql`update opinioes set ${retirar}`);
      const r = await linha(E);
      expect(r).toMatchObject({ autorizou_publicar_em: null, autorizacao_versao: null, situacao: 'nao_publicada', moderada_por: null, versao: 1 });
      expect(r.moderada_em).not.toBeNull();
    }
  });

  it('retirar junto com mudar o texto: volta a nova (a regra do texto vale primeiro)', async () => {
    const E = await publicada();
    await em(E.P, sql`update opinioes set autorizacao_versao = null, autorizou_publicar_em = null, comentario = 'Outro texto.'`);
    expect(await linha(E)).toMatchObject({ autorizou_publicar_em: null, situacao: 'nova', moderada_em: null, moderada_por: null, versao: 2 });
  });

  it('reautorizar uma opinião que a nutricionista não publicou antes da retirada: volta a nova, sem moderação (SP-D68)', async () => {
    const E = await elegivel();
    await dar(E);
    await em(E.T.ctx, sql`update opinioes set situacao = 'nao_publicada'`);
    expect(await linha(E)).toMatchObject({ situacao: 'nao_publicada', moderada_por: E.T.nutriId });
    await em(E.P, sql`update opinioes set autorizacao_versao = null, autorizou_publicar_em = null`);
    expect(await linha(E)).toMatchObject({ situacao: 'nao_publicada', moderada_por: null });
    await em(E.P, sql`update opinioes set autorizacao_versao = ${VERSAO}, autorizou_publicar_em = '2020-01-01'`);
    const r = await linha(E);
    expect(r).toMatchObject({ situacao: 'nova', moderada_em: null, moderada_por: null, autorizacao_versao: VERSAO });
    expect(new Date(String(r.autorizou_publicar_em)).getFullYear()).toBeGreaterThan(2020); // do gatilho
  });

  it('R-M3: só a versão decide — a data nula mandada junto com outra mudança não retira a autorização nem grava opiniao_retirou', async () => {
    const E = await publicada();
    const antes = await linha(E);
    await em(E.P, sql`update opinioes set nota = 3, autorizou_publicar_em = null`);
    const r = await linha(E);
    expect(r).toMatchObject({ nota: 3, autorizacao_versao: VERSAO, situacao: 'nova', versao: 2 });
    expect(r.autorizou_publicar_em).toEqual(antes.autorizou_publicar_em);
    expect((await eventos(E)).map((e) => e.entidade)).not.toContain('opiniao_retirou');
    // só a data nula, sem mais nada: nada muda
    await em(E.P, sql`update opinioes set autorizou_publicar_em = null`);
    expect(await linha(E)).toMatchObject({ autorizacao_versao: VERSAO, versao: 2, situacao: 'nova' });
    expect((await linha(E)).autorizou_publicar_em).toEqual(antes.autorizou_publicar_em);
  });

  it('N-M1 (RN-576): religar a autorização (ou trocar a versão) com o site sem mostrar opiniões → 42501; retirar e alterar continuam valendo', async () => {
    const E = await elegivel();
    await dar(E, { autorizar: false });
    await comoDono(sql`update site_profissional set opinioes_no_site = false where tenant_id = ${E.T.tenantId}`);
    await expect(em(E.P, sql`update opinioes set autorizacao_versao = ${VERSAO}`), 'religar').rejects.toSatisfy(doGatilho);
    const F = await elegivel();
    await dar(F);
    await comoDono(sql`update site_profissional set opinioes_no_site = false where tenant_id = ${F.T.tenantId}`);
    await expect(em(F.P, sql`update opinioes set autorizacao_versao = 'opiniao-publicar-1.1'`), 'versão nova').rejects.toSatisfy(doGatilho);
    await em(F.P, sql`update opinioes set comentario = 'Alterei.'`); // mesma versão: mantém
    expect(await linha(F)).toMatchObject({ comentario: 'Alterei.', autorizacao_versao: VERSAO });
    await em(F.P, sql`update opinioes set autorizacao_versao = null`); // retirar vale sempre (SP-D41)
    expect(await linha(F)).toMatchObject({ autorizacao_versao: null, autorizou_publicar_em: null });
  });

  it('R-M2: nota, "mostrar como" e nome no site nulos no UPDATE do paciente → 42501 do gatilho', async () => {
    const E = await elegivel();
    await dar(E);
    for (const set of [sql`nota = null`, sql`mostrar_como = null`, sql`nome_no_site = null`]) {
      await expect(em(E.P, sql`update opinioes set ${set}`)).rejects.toSatisfy(doGatilho);
    }
    // "anonimo" sem nome: o gatilho preenche "Paciente"
    await em(E.P, sql`update opinioes set mostrar_como = 'anonimo', nome_no_site = null`);
    expect(await linha(E)).toMatchObject({ mostrar_como: 'anonimo', nome_no_site: 'Paciente' });
  });

  it('com a autorização ligada, a data não se reescreve pelo envio (o gatilho mantém a de antes)', async () => {
    const E = await elegivel();
    await dar(E);
    const antes = await linha(E);
    await em(E.P, sql`update opinioes set autorizou_publicar_em = '2020-01-01'`);
    expect((await linha(E)).autorizou_publicar_em).toEqual(antes.autorizou_publicar_em);
  });

  it('autorizacao_versao fora do formato opiniao-publicar-{n}.{n} → 23514', async () => {
    const E = await elegivel();
    await dar(E, { autorizar: false });
    await expect(em(E.P, sql`update opinioes set autorizacao_versao = 'v1'`)).rejects.toSatisfy(restricao('23514', 'opinioes_autorizacao_versao_formato'));
    await expect(
      em(E.P, sql`insert into opinioes (tenant_id, patient_id, nota, nome_no_site, autorizacao_versao) values (${E.T.tenantId}, ${E.p}, 3, 'Ana S.', 'opiniao-publicar-1')`),
    ).rejects.toSatisfy(restricao('23514', 'opinioes_autorizacao_versao_formato'));
  });

  it('o paciente não mexe em situação, resposta, moderação, versão nem nas colunas fixas (42501)', async () => {
    const E = await publicada();
    const casos: [SQL, (e: unknown) => boolean][] = [
      [sql`situacao = 'nova'`, doGatilho],
      [sql`resposta = 'Eu mesma respondo.', respondida_por = gen_random_uuid(), respondida_em = now()`, doGatilho],
      [sql`moderada_por = gen_random_uuid()`, doGatilho],
      [sql`moderada_em = now()`, doGatilho],
      [sql`versao = 9`, doGatilho],
      [sql`created_at = now() - interval '1 year'`, doGatilho],
      [sql`id = gen_random_uuid()`, doGatilho],
      // para outro paciente: o gatilho devolve NEW e a RLS recusa
      [sql`patient_id = ${(await novoPaciente(app.db, E.T.ctx)).id}`, negado],
    ];
    for (const [i, [set, recusa]] of casos.entries()) await expect(em(E.P, sql`update opinioes set ${set}`), `caso ${i}`).rejects.toSatisfy(recusa);
    expect(await linha(E)).toMatchObject({ situacao: 'publicada', versao: 1, resposta: null });
  });

  it('com o pedido desligado depois de opinar, alterar, retirar e apagar continuam valendo (SP-D41)', async () => {
    const E = await publicada();
    await comoDono(sql`update site_profissional set opinioes_ativas = false where tenant_id = ${E.T.tenantId}`);
    await em(E.P, sql`update opinioes set comentario = 'Alterei.'`);
    await em(E.P, sql`update opinioes set autorizacao_versao = null`);
    expect(await linha(E)).toMatchObject({ comentario: 'Alterei.', autorizacao_versao: null, situacao: 'nao_publicada' });
    expect(await contar(E.P, sql`delete from opinioes`)).toBe(1);
    expect(await linha(E)).toBeUndefined();
  });
});

describe('opinioes_regras — UPDATE da equipe e do worker (spec §9.2, RN-579, RN-581)', () => {
  it('a nutri publica (com autorização) e não publica, gravando quem e quando; sem autorização, 42501 do gatilho (R-M1: nunca 23514 com o comentário no log)', async () => {
    const E = await elegivel();
    await dar(E);
    await em(E.T.ctx, sql`update opinioes set situacao = 'publicada'`);
    const r = await linha(E);
    expect(r).toMatchObject({ situacao: 'publicada', moderada_por: E.T.nutriId, versao: 1 });
    expect(r.moderada_em).not.toBeNull();
    await em(E.T.ctx, sql`update opinioes set situacao = 'nao_publicada'`);
    expect(await linha(E)).toMatchObject({ situacao: 'nao_publicada', moderada_por: E.T.nutriId });

    const S = await elegivel();
    await dar(S, { autorizar: false });
    await expect(em(S.T.ctx, sql`update opinioes set situacao = 'publicada'`)).rejects.toSatisfy(doGatilho);

    // o paciente retira (a versão da opinião não sobe) e a tela da nutricionista, com a versão 1, publica
    const R = await elegivel();
    await dar(R);
    await em(R.P, sql`update opinioes set autorizacao_versao = null`);
    expect(await linha(R)).toMatchObject({ versao: 1, situacao: 'nao_publicada' });
    await expect(em(R.T.ctx, sql`update opinioes set situacao = 'publicada'`)).rejects.toSatisfy(doGatilho);
  });

  it('R-M2: a nutri mandando situação nula → 42501 do gatilho (nunca 23502)', async () => {
    const E = await elegivel();
    await dar(E);
    await expect(em(E.T.ctx, sql`update opinioes set situacao = null`)).rejects.toSatisfy(doGatilho);
  });

  it('R-M4: toda coluna de opinioes está decidida no gatilho (lista branca); coluna nova precisa entrar aqui e no opinioes_regras', async () => {
    // do paciente (lista branca do UPDATE dele); da nutri (lista branca do UPDATE dela); do gatilho (atribuídas por ele) e fixas
    const DO_PACIENTE = ['nota', 'comentario', 'mostrar_como', 'nome_no_site', 'autorizacao_versao', 'autorizou_publicar_em', 'updated_at'];
    const DA_NUTRI = ['situacao', 'resposta', 'updated_at'];
    const DO_GATILHO = ['versao', 'moderada_por', 'moderada_em', 'respondida_por', 'respondida_em'];
    const FIXAS = ['id', 'tenant_id', 'patient_id', 'created_at'];
    const decididas = new Set([...DO_PACIENTE, ...DA_NUTRI, ...DO_GATILHO, ...FIXAS]);
    const colunas = (await comoDono(sql`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'opinioes'`)).map(
      (r) => String(r.column_name),
    );
    expect(colunas.filter((c) => !decididas.has(c))).toEqual([]);
    expect([...decididas].filter((c) => !colunas.includes(c))).toEqual([]);
    // a lista branca do gatilho é a mesma deste teste
    const [{ def }] = await comoDono(sql`select pg_get_functiondef('app_opinioes_regras'::regproc) as def`);
    for (const c of DO_PACIENTE) expect(String(def), c).toMatch(new RegExp(`'${c}'`));
    for (const c of DA_NUTRI) expect(String(def), c).toMatch(new RegExp(`'${c}'`));
    // cada lista do teste é a constante do gatilho, inteira (uma coluna a mais no gatilho também quebra)
    const lista = (nome: string) => String(def).match(new RegExp(`${nome} CONSTANT text\\[\\] := ARRAY\\[([^\\]]*)\\]`))?.[1].match(/'(\w+)'/g)?.map((x) => x.slice(1, -1));
    expect(lista('c_do_paciente')).toEqual(DO_PACIENTE);
    expect(lista('c_da_nutri')).toEqual(DA_NUTRI);
  });

  it('a nutri não volta a opinião a nova nem mexe no que é do paciente (nota, comentário, versão, autorização, nome) — 42501 do gatilho', async () => {
    const E = await elegivel();
    await dar(E);
    await em(E.T.ctx, sql`update opinioes set situacao = 'publicada'`);
    for (const set of [
      sql`situacao = 'nova'`,
      sql`nota = 5`,
      sql`comentario = 'Ótimo!'`,
      sql`versao = 2`,
      sql`autorizacao_versao = null, autorizou_publicar_em = null`,
      sql`nome_no_site = 'Outro N.'`,
      sql`mostrar_como = 'anonimo'`,
      sql`moderada_por = gen_random_uuid()`,
    ]) {
      await expect(em(E.T.ctx, sql`update opinioes set ${set}`)).rejects.toSatisfy(doGatilho);
    }
  });

  it('a nutri não move a opinião para outro paciente do mesmo consultório nem muda id ou created_at (o caso que a RLS não barra) — 42501 do gatilho', async () => {
    const E = await elegivel();
    await dar(E);
    const outro = (await novoPaciente(app.db, E.T.ctx)).id;
    for (const set of [sql`patient_id = ${outro}`, sql`id = gen_random_uuid()`, sql`created_at = now() - interval '3 years'`]) {
      await expect(em(E.T.ctx, sql`update opinioes set ${set}`)).rejects.toSatisfy(doGatilho);
    }
    expect(await linha(E)).toMatchObject({ patient_id: E.p });
  });

  it('a resposta grava respondida_por e respondida_em; a ida a nulo limpa os três', async () => {
    const E = await elegivel();
    await dar(E);
    await em(E.T.ctx, sql`update opinioes set resposta = 'Obrigada pela confiança!'`);
    const r = await linha(E);
    expect(r).toMatchObject({ resposta: 'Obrigada pela confiança!', respondida_por: E.T.nutriId, situacao: 'nova' });
    expect(r.respondida_em).not.toBeNull();
    await em(E.T.ctx, sql`update opinioes set resposta = null`);
    expect(await linha(E)).toMatchObject({ resposta: null, respondida_por: null, respondida_em: null });
  });

  it('o UPDATE sem mudança passa para todos os papéis com acesso (set tenant_id = tenant_id, do teste de isolamento)', async () => {
    const E = await elegivel();
    await dar(E);
    expect(await contar(E.T.ctx, sql`update opinioes set tenant_id = tenant_id`)).toBe(1);
    expect(await contar(E.P, sql`update opinioes set patient_id = patient_id`)).toBe(1);
  });

  it('o worker não altera opinião (42501 do gatilho)', async () => {
    const E = await elegivel();
    await dar(E);
    await expect(em(worker(E), sql`update opinioes set comentario = 'x'`)).rejects.toSatisfy(doGatilho);
    await expect(em(worker(E), sql`update opinioes set situacao = 'nao_publicada'`)).rejects.toSatisfy(doGatilho);
  });

  it('escritas viram audit_log com a entidade opinioes (regra 8)', async () => {
    const E = await elegivel();
    const [r] = await dar(E);
    await em(E.T.ctx, sql`update opinioes set situacao = 'publicada'`);
    await em(E.P, sql`delete from opinioes`);
    expect(
      await comoDono(sql`select acao, actor_user_id, patient_id from audit_log where tenant_id = ${E.T.tenantId} and entidade = 'opinioes' and entidade_id = ${String(r.id)} order by criado_em`),
    ).toEqual([
      { acao: 'criar', actor_user_id: E.P.actorUserId, patient_id: E.p },
      { acao: 'alterar', actor_user_id: E.T.nutriId, patient_id: E.p },
      { acao: 'excluir', actor_user_id: E.P.actorUserId, patient_id: E.p },
    ]);
  });
});

describe('opinioes_eventos (spec §9.2, RN-576, SP-D63)', () => {
  it('autorizar, publicar, não publicar, retirar e reautorizar gravam um evento cada, com o ator, o titular e a versão — nada do conteúdo', async () => {
    const E = await elegivel();
    const comentario = 'Texto bem particular da paciente 8f3k.';
    const [r] = await dar(E, { comentario });
    const id = String(r.id);
    await em(E.T.ctx, sql`update opinioes set situacao = 'publicada'`);
    await em(E.T.ctx, sql`update opinioes set situacao = 'nao_publicada'`);
    await em(E.P, sql`update opinioes set autorizacao_versao = null, autorizou_publicar_em = null`); // retira: só opiniao_retirou
    await em(E.P, sql`update opinioes set autorizacao_versao = ${VERSAO}`); // reautoriza (volta a nova, versão 1)
    await em(E.P, sql`update opinioes set nota = 1`); // versão 2: só o alterar de sempre
    await em(E.T.ctx, sql`update opinioes set situacao = 'publicada'`);
    const pac = E.P.actorUserId;
    expect(await eventos(E)).toEqual([
      { acao: 'criar', entidade: 'opiniao_autorizou', entidade_id: `${id}|${VERSAO}`, patient_id: E.p, actor_user_id: pac },
      { acao: 'criar', entidade: 'opiniao_publicou', entidade_id: `${id}|v1`, patient_id: E.p, actor_user_id: E.T.nutriId },
      { acao: 'criar', entidade: 'opiniao_nao_publicou', entidade_id: `${id}|v1`, patient_id: E.p, actor_user_id: E.T.nutriId },
      { acao: 'criar', entidade: 'opiniao_retirou', entidade_id: `${id}|${VERSAO}`, patient_id: E.p, actor_user_id: pac },
      { acao: 'criar', entidade: 'opiniao_autorizou', entidade_id: `${id}|${VERSAO}`, patient_id: E.p, actor_user_id: pac },
      { acao: 'criar', entidade: 'opiniao_publicou', entidade_id: `${id}|v2`, patient_id: E.p, actor_user_id: E.T.nutriId },
    ]);
    const tudo = await comoDono(sql`select * from audit_log where tenant_id = ${E.T.tenantId}`);
    expect(JSON.stringify(tudo)).not.toContain('8f3k');
  });

  it('a retirada de uma opinião nova (sem decisão da nutri) grava só opiniao_retirou; o UPDATE sem mudança e o da resposta não gravam evento', async () => {
    const E = await elegivel();
    await dar(E);
    await em(E.P, sql`update opinioes set comentario = comentario`);
    await em(E.T.ctx, sql`update opinioes set resposta = 'Obrigada!'`);
    await em(E.P, sql`update opinioes set autorizacao_versao = null`);
    expect((await eventos(E)).map((e) => e.entidade)).toEqual(['opiniao_autorizou', 'opiniao_retirou']);
    expect(await linha(E)).toMatchObject({ situacao: 'nao_publicada', moderada_por: null });
  });

  it('opinião sem autorização não grava opiniao_autorizou', async () => {
    const E = await elegivel();
    await dar(E, { autorizar: false });
    expect(await eventos(E)).toEqual([]);
  });

  it('o Histórico de acessos do titular mostra os quatro com a ação própria e "Opiniões sobre o atendimento", e o alterar do mesmo UPDATE continua listado', async () => {
    const E = await elegivel();
    await dar(E);
    await em(E.T.ctx, sql`update opinioes set situacao = 'publicada'`);
    await em(E.T.ctx, sql`update opinioes set situacao = 'nao_publicada'`);
    await em(E.P, sql`update opinioes set autorizacao_versao = null`);
    const h = await listAccessHistory(E.T.ctx, E.p, 1, app.db);
    const daOpiniao = h.itens.filter((i) => ENTIDADE_ROTULO[i.entidade] === 'Opiniões sobre o atendimento');
    const rotulos = daOpiniao.map((i) => `${ENTIDADE_ROTULO[i.entidade]}: ${rotuloDaAcao(i)}`);
    for (const acao of ['Autorizou publicar', 'Publicou no site', 'Não publicou', 'Retirou a autorização']) {
      expect(rotulos, acao).toContain(`Opiniões sobre o atendimento: ${acao}`);
    }
    for (const i of daOpiniao.filter((x) => x.entidade.startsWith('opiniao_'))) expect(rotuloDaAcao(i)).not.toBe('Criou');
    expect(daOpiniao.filter((i) => i.entidade === 'opinioes').map((i) => rotuloDaAcao(i))).toEqual(['Alterou', 'Alterou', 'Alterou', 'Criou']);
    for (const ent of ['opinioes', 'opiniao_autorizou', 'opiniao_retirou', 'opiniao_publicou', 'opiniao_nao_publicou']) {
      expect(ENTIDADE_ROTULO[ent], ent).toBe('Opiniões sobre o atendimento');
    }
  });
});

describe('opinioes_sem_apagar (spec §9.2, RN-580, SP-D19, SP-D48)', () => {
  it('o paciente apaga a própria', async () => {
    const E = await elegivel();
    await dar(E);
    expect(await contar(E.P, sql`delete from opinioes`)).toBe(1);
  });

  it('DELETE direto da nutri: só com o titular bloqueado (exclusão atendida); ativo, arquivado ou sem conta, 42501', async () => {
    const E = await elegivel();
    await dar(E);
    await expect(em(E.T.ctx, sql`delete from opinioes`)).rejects.toSatisfy(doGatilho);
    await comoDono(sql`update patients set status = 'arquivado' where id = ${E.p}`);
    await expect(em(E.T.ctx, sql`delete from opinioes`), 'arquivado, sem a função').rejects.toSatisfy(doGatilho);
    await comoDono(sql`update patients set status = 'ativo', user_id = null where id = ${E.p}`);
    await expect(em(E.T.ctx, sql`delete from opinioes`), 'sem conta, sem a função').rejects.toSatisfy(doGatilho);
    // o marcador ligado à mão não vale para o titular com acesso ao portal
    await comoDono(sql`update patients set user_id = ${E.conta} where id = ${E.p}`);
    const [{ id }] = await comoDono(sql`select id::text from opinioes where tenant_id = ${E.T.tenantId}`);
    await expect(
      withTenant(E.T.ctx, async (tx) => {
        await tx.execute(sql`select set_config('app.opiniao_a_pedido', ${String(id)}, true)`);
        await tx.execute(sql`delete from opinioes`);
      }, app.db),
      'ativo com conta e o marcador',
    ).rejects.toSatisfy(doGatilho);
    await comoDono(sql`update patients set status = 'bloqueado' where id = ${E.p}`);
    expect(await contar(E.T.ctx, sql`delete from opinioes`)).toBe(1);
  });

  it('o worker só apaga com o titular bloqueado ou anonimizado; com ele ativo, 42501', async () => {
    const E = await elegivel();
    await dar(E);
    await expect(em(worker(E), sql`delete from opinioes`)).rejects.toSatisfy(doGatilho);
    await comoDono(sql`update patients set status = 'bloqueado' where id = ${E.p}`);
    expect(await contar(worker(E), sql`delete from opinioes`)).toBe(1);

    const F = await elegivel();
    await dar(F);
    await comoDono(sql`update patients set anonimizado_em = now() where id = ${F.p}`);
    expect(await contar(worker(F), sql`delete from opinioes`)).toBe(1);
  });

  it('o contexto vazio (migration, semente do teste) apaga', async () => {
    const E = await elegivel();
    await dar(E);
    await comoDono(sql`delete from opinioes where tenant_id = ${E.T.tenantId}`);
    expect(await linha(E)).toBeUndefined();
  });
});

/**
 * D1 (decisão do dono de 24/11/2026; LGPD art. 18, VI e § 3º): o titular sem acesso ao portal (critério da SP-D40: não
 * `ativo`, anonimizado ou sem conta) pede à nutricionista que apague a opinião. Só pela função
 * `app_opiniao_apagar_a_pedido(id, canal)`, que grava o evento `opiniao_apagada_a_pedido` e liga o marcador local
 * `app.opiniao_a_pedido` (molde `app_ia_nutri_revogar`, Plano 15).
 */
describe('app_opiniao_apagar_a_pedido (RN-580, SP-D19, D1 de 24/11/2026)', () => {
  const apagarAPedido = (ctx: TenantContext, id: string, canal: string) =>
    withTenant(ctx, async (tx) => (await tx.execute(sql`select app_opiniao_apagar_a_pedido(${id}::uuid, ${canal}) as ok`)).rows[0]?.ok, app.db);

  async function comOpiniao(estado: 'arquivado' | 'sem_conta' | 'ativo' | 'anonimizado') {
    const E = await elegivel();
    const [r] = await dar(E);
    if (estado === 'arquivado') await comoDono(sql`update patients set status = 'arquivado' where id = ${E.p}`);
    if (estado === 'sem_conta') await comoDono(sql`update patients set user_id = null where id = ${E.p}`);
    if (estado === 'anonimizado') await comoDono(sql`update patients set anonimizado_em = now() where id = ${E.p}`);
    return { E, id: String(r.id) };
  }

  it('titular arquivado: apaga e grava o evento com o canal, o ator e o titular; o excluir do gatilho de auditoria fica ao lado', async () => {
    const { E, id } = await comOpiniao('arquivado');
    expect(await apagarAPedido(E.T.ctx, id, 'whatsapp')).toBe(true);
    expect(await linha(E)).toBeUndefined();
    const ev = await comoDono(
      sql`select acao, entidade, entidade_id, patient_id, actor_user_id, ip from audit_log
          where tenant_id = ${E.T.tenantId} and entidade in ('opiniao_apagada_a_pedido', 'opinioes') and acao in ('criar', 'excluir')
            and actor_user_id = ${E.T.nutriId} order by criado_em, id`,
    );
    expect(ev).toEqual([
      { acao: 'criar', entidade: 'opiniao_apagada_a_pedido', entidade_id: `${id}|whatsapp`, patient_id: E.p, actor_user_id: E.T.nutriId, ip: '203.0.113.20' },
      { acao: 'excluir', entidade: 'opinioes', entidade_id: id, patient_id: E.p, actor_user_id: E.T.nutriId, ip: '203.0.113.20' },
    ]);
    // o marcador não sobra na transação
    const marcador = await withTenant(
      E.T.ctx,
      async (tx) => {
        await tx.execute(sql`select app_opiniao_apagar_a_pedido(gen_random_uuid(), 'email')`);
        return (await tx.execute(sql`select coalesce(current_setting('app.opiniao_a_pedido', true), '') as m`)).rows[0].m;
      },
      app.db,
    );
    expect(marcador).toBe('');
  });

  it('titular sem conta e titular anonimizado: apaga (os cinco canais da lista fechada valem)', async () => {
    for (const [estado, canal] of [['sem_conta', 'email'], ['anonimizado', 'telefone'], ['arquivado', 'presencial'], ['arquivado', 'outro']] as const) {
      const { E, id } = await comOpiniao(estado);
      expect(await apagarAPedido(E.T.ctx, id, canal), `${estado}/${canal}`).toBe(true);
      expect(await linha(E)).toBeUndefined();
    }
  });

  it('titular ativo com conta (entra no portal e apaga ele mesmo) → 42501, nada apagado nem gravado', async () => {
    const { E, id } = await comOpiniao('ativo');
    await expect(apagarAPedido(E.T.ctx, id, 'whatsapp')).rejects.toSatisfy(doGatilho);
    expect(await linha(E)).toBeDefined();
    expect((await eventos(E)).map((e) => e.entidade)).not.toContain('opiniao_apagada_a_pedido');
  });

  it('canal fora da lista fechada (nunca texto livre, regra 3) → 42501, nada apagado', async () => {
    const { E, id } = await comOpiniao('arquivado');
    for (const canal of ['', 'WhatsApp', 'paciente ligou e disse que tem diabetes', 'sms']) {
      await expect(apagarAPedido(E.T.ctx, id, canal), canal).rejects.toSatisfy(doGatilho);
    }
    await expect(withTenant(E.T.ctx, (tx) => tx.execute(sql`select app_opiniao_apagar_a_pedido(${id}::uuid, null)`), app.db)).rejects.toSatisfy(doGatilho);
    expect(await linha(E)).toBeDefined();
  });

  it('só a sessão nutri com usuária: paciente (com e sem conta), worker, publico, conta e nutri sem usuária → 42501; nutri de outro consultório → false, nada apagado', async () => {
    const { E, id } = await comOpiniao('arquivado');
    const ctxs: [string, TenantContext][] = [
      ['paciente', E.P],
      ['worker', worker(E)],
      ['publico', publico(E.T)],
      ['semConta', semConta(E.T, E.p)],
    ];
    for (const [nome, ctx] of ctxs) await expect(apagarAPedido(ctx, id, 'whatsapp'), nome).rejects.toSatisfy(doGatilho);
    await expect(
      withTenant(E.T.ctx, async (tx) => {
        await tx.execute(sql`select set_config('app.user_id', '', true)`);
        await tx.execute(sql`select app_opiniao_apagar_a_pedido(${id}::uuid, 'whatsapp')`);
      }, app.db),
      'nutri sem usuária na sessão',
    ).rejects.toSatisfy(doGatilho);
    await expect(withConta(E.conta, (tx) => tx.execute(sql`select app_opiniao_apagar_a_pedido(${id}::uuid, 'whatsapp')`), app.db), 'conta').rejects.toSatisfy(doGatilho);
    const B = await novoTenant(app.db);
    expect(await apagarAPedido(B.ctx, id, 'whatsapp'), 'nutri de B').toBe(false);
    expect(await linha(E)).toBeDefined();
    expect((await eventos(E)).map((e) => e.entidade)).not.toContain('opiniao_apagada_a_pedido');
  });

  it('o evento aparece no Histórico de acessos do titular, com a ação e o canal por extenso', async () => {
    const { E, id } = await comOpiniao('sem_conta');
    await apagarAPedido(E.T.ctx, id, 'whatsapp');
    const h = await listAccessHistory(E.T.ctx, E.p, 1, app.db);
    const item = h.itens.find((i) => i.entidade === 'opiniao_apagada_a_pedido');
    expect(item).toBeDefined();
    expect(ENTIDADE_ROTULO[item!.entidade]).toBe('Opiniões sobre o atendimento');
    expect(rotuloDaAcao(item!)).toBe('Apagou a opinião a pedido do paciente (WhatsApp)');
    expect(item!.ator?.nome).toBe('Debby Silva');
    const canais = { whatsapp: 'WhatsApp', email: 'e-mail', telefone: 'telefone', presencial: 'presencialmente', outro: 'outro canal' };
    for (const [c, extenso] of Object.entries(canais)) {
      expect(rotuloDaAcao({ acao: 'criar', entidade: 'opiniao_apagada_a_pedido', entidadeId: `${id}|${c}` })).toBe(`Apagou a opinião a pedido do paciente (${extenso})`);
    }
  });

  it('a função é SECURITY INVOKER (lê, trava e apaga pela RLS da nutri; revisão da T4b, M1) com search_path fixo e só o nutri_app_role a executa', async () => {
    const [f] = await comoDono(
      sql`select p.prosecdef, p.proconfig::text as cfg, has_function_privilege('public', p.oid, 'execute') as publico
          from pg_proc p where p.proname = 'app_opiniao_apagar_a_pedido'`,
    );
    expect(f).toMatchObject({ prosecdef: false, publico: false });
    expect(String(f.cfg)).toMatch(/search_path=public, pg_temp/);
  });
});

describe('guardas e listas (spec §9.6)', () => {
  it('as listas declaram as duas tabelas', () => {
    expect(STAFF_ONLY.site_profissional).toMatch(/Plano 28/);
    expect(PUBLICO_LIBERADO.site_profissional?.comandos).toEqual(['select']);
    expect(PACIENTE_ESCREVE.opinioes?.comandos).toEqual(['insert', 'update', 'delete']);
    expect(STAFF_ONLY.opinioes).toBeUndefined();
    expect(PUBLICO_LIBERADO.opinioes).toBeUndefined();
  });

  it('nenhuma guarda de RLS ou de auditoria acusa violação', async () => {
    expect(await findRlsViolations(owner.pool)).toEqual([]);
    expect(await findStaffOnlyViolations(owner.pool)).toEqual([]);
    expect(await findPublicoViolations(owner.pool)).toEqual([]);
    expect(await findPacienteEscritaViolations(owner.pool)).toEqual([]);
    expect(await findConteudoAudienciaViolations(owner.pool)).toEqual([]);
    expect(await findAuditViolations(owner.pool)).toEqual([]);
  });

  it('opinioes tem o gatilho de auditoria com a entidade opinioes (regra 8)', async () => {
    const r = await comoDono(
      sql`select pg_get_triggerdef(t.oid) as def from pg_trigger t where t.tgrelid = 'opinioes'::regclass and t.tgname = 'audit_row_change'`,
    );
    expect(r).toHaveLength(1);
    expect(String(r[0].def)).toMatch(/app_audit_row_change\('opinioes', 'patient_id'\)/);
  });
});
