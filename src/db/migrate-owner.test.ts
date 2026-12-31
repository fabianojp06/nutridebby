import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Pool, type PoolClient } from 'pg';
import { runMigrations } from './migrate';
import { novoPostgres, uriDoPostgres, urlDoBanco } from '../../test/postgres-teste';

// Tarefa 13 (Ruling R49): em produção o migrator é um role dono do banco SEM superusuário.
// Cluster próprio, montado como no runbook, para provar que as migrations rodam assim.
let container: StartedPostgreSqlContainer;
let ownerUrl: string;
let appUrl: string;
let owner: Pool;
let app: Pool;

beforeAll(async () => {
  container = await novoPostgres().start();
  const su = new Pool({ connectionString: uriDoPostgres(container), max: 1 });
  // mesmos comandos do runbook (Tarefa 13, Step 1b), rodados uma vez como postgres
  await su.query(`CREATE ROLE nutri_owner LOGIN NOSUPERUSER CREATEROLE NOCREATEDB NOBYPASSRLS PASSWORD 'owner-pw'`);
  await su.query('CREATE DATABASE nutri OWNER nutri_owner');
  await su.end();
  const url = (user: string, password: string) => {
    const u = new URL(uriDoPostgres(container));
    u.username = user;
    u.password = password;
    u.pathname = '/nutri';
    return u.toString();
  };
  ownerUrl = url('nutri_owner', 'owner-pw');
  appUrl = url('nutri_app', 'app-pw');
  await runMigrations({ migratorUrl: ownerUrl, appUrl });
  owner = new Pool({ connectionString: ownerUrl, max: 1 });
  app = new Pool({ connectionString: appUrl, max: 1 });
});

afterAll(async () => {
  await owner?.end();
  await app?.end();
  await container?.stop();
});

describe('migrations com migrator sem superusuário (runbook da Tarefa 13)', () => {
  it('o migrator não é superusuário e é dono do banco', async () => {
    const { rows } = await owner.query(
      `select r.rolsuper, pg_get_userbyid(d.datdba) as dono from pg_roles r, pg_database d
        where r.rolname = current_user and d.datname = current_database()`,
    );
    expect(rows[0]).toEqual({ rolsuper: false, dono: 'nutri_owner' });
  });

  it('instala as extensões e cria o role da aplicação sem privilégios perigosos', async () => {
    const ext = await owner.query(
      `select extname from pg_extension where extname in ('citext','pg_trgm','unaccent','btree_gist') order by 1`,
    );
    expect(ext.rows.map((r) => r.extname)).toEqual(['btree_gist', 'citext', 'pg_trgm', 'unaccent']);
    const { rows } = await owner.query(
      `select rolsuper, rolbypassrls, rolcreatedb, rolcreaterole from pg_roles where rolname = 'nutri_app'`,
    );
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false, rolcreatedb: false, rolcreaterole: false });
  });

  it('a aplicação conecta, lê as tabelas e é dona do schema do pg-boss', async () => {
    const who = await app.query(`select current_user as u, pg_has_role(current_user, 'nutri_app_role', 'member') as m`);
    expect(who.rows[0]).toEqual({ u: 'nutri_app', m: true });
    await expect(app.query('select count(*) from "user"')).resolves.toBeTruthy();
    const schema = await owner.query(`select pg_get_userbyid(nspowner) as dono from pg_namespace where nspname = 'pgboss'`);
    expect(schema.rows[0]).toEqual({ dono: 'nutri_app' });
  });

  it('o role da aplicação não cria tabela temporária: TEMPORARY revogado de PUBLIC (M5)', async () => {
    const priv = await owner.query(`select has_database_privilege('nutri_app', current_database(), 'TEMPORARY') as temp`);
    expect(priv.rows[0]).toEqual({ temp: false });
    await expect(app.query('create temp table desvio (i int)')).rejects.toThrow(/permission denied/);
  });

  it('REVOKE TEMPORARY sem efeito (migrator deixou de ser dono do banco) falha com mensagem clara, sem segredo (G6)', async () => {
    const su = new Pool({ connectionString: uriDoPostgres(container), max: 1 });
    try {
      // Cenário do achado: outro role é dono do banco (o migrator só tem CREATE, que as migrations
      // exigem) e PUBLIC tem TEMP; o REVOKE do migrator só gera WARNING
      await su.query('ALTER DATABASE nutri OWNER TO CURRENT_USER');
      await su.query('GRANT CREATE ON DATABASE nutri TO nutri_owner');
      await su.query('GRANT TEMPORARY ON DATABASE nutri TO PUBLIC');
      const erro = await runMigrations({ migratorUrl: ownerUrl, appUrl }).then(
        () => null,
        (e: Error) => e,
      );
      expect(erro?.message).toMatch(/nutri_app ainda pode criar tabela temporária no banco nutri/);
      expect(erro?.message).toMatch(/pertencer ao migrator/);
      expect(erro?.message).not.toMatch(/app-pw|owner-pw/);
    } finally {
      await su.query('REVOKE TEMPORARY ON DATABASE nutri FROM PUBLIC');
      await su.query('REVOKE CREATE ON DATABASE nutri FROM nutri_owner');
      await su.query('ALTER DATABASE nutri OWNER TO nutri_owner');
      await su.end();
    }
    // de volta ao runbook: roda de novo sem erro e o role da aplicação segue sem TEMP
    await expect(runMigrations({ migratorUrl: ownerUrl, appUrl })).resolves.toBeUndefined();
    const priv = await owner.query(`select has_database_privilege('nutri_app', current_database(), 'TEMPORARY') as temp`);
    expect(priv.rows[0]).toEqual({ temp: false });
  });

  it('TEMPORARY concedido direto ao role da aplicação também faz a migração parar (G6)', async () => {
    const su = new Pool({ connectionString: uriDoPostgres(container), max: 1 });
    try {
      await su.query('GRANT TEMPORARY ON DATABASE nutri TO nutri_app');
      await expect(runMigrations({ migratorUrl: ownerUrl, appUrl })).rejects.toThrow(/nutri_app ainda pode criar tabela temporária/);
    } finally {
      await su.query('REVOKE TEMPORARY ON DATABASE nutri FROM nutri_app');
      await su.end();
    }
  });

  it('rodar de novo com o mesmo migrator é seguro (sincroniza a senha sem exigir superusuário)', async () => {
    await expect(runMigrations({ migratorUrl: ownerUrl, appUrl })).resolves.toBeUndefined();
  });

  it('recusa seguir se o role da aplicação ganhou atributo perigoso (o migrator não pode removê-lo)', async () => {
    const su = new Pool({ connectionString: uriDoPostgres(container), max: 1 });
    try {
      await su.query('ALTER ROLE nutri_app CREATEDB');
      await expect(runMigrations({ migratorUrl: ownerUrl, appUrl })).rejects.toThrow(/CREATEDB/);
    } finally {
      await su.query('ALTER ROLE nutri_app NOCREATEDB');
      await su.end();
    }
  });

  it('P09-02 (a): app_versao_do_schema() funciona com o migrator sem superusuário (dono do schema drizzle)', async () => {
    const { rows } = await app.query('select app_versao_do_schema() as v');
    const { rows: dono } = await owner.query('select max(created_at)::bigint as v from drizzle.__drizzle_migrations');
    expect(Number(rows[0].v)).toBe(Number(dono[0].v));
  });

  it('métricas do admin: a função SECURITY DEFINER conta por tenant sob FORCE RLS (dono sem superusuário)', async () => {
    const c = await app.connect();
    try {
      const a = (await c.query(`insert into tenants (slug, nome_exibicao) values ('met-a', 'A') returning id`)).rows[0].id as string;
      const b = (await c.query(`insert into tenants (slug, nome_exibicao) values ('met-b', 'B') returning id`)).rows[0].id as string;
      for (const [t, n] of [[a, 2], [b, 1]] as const) {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [t]);
        for (let i = 0; i < n; i++) {
          await c.query(`insert into stored_files (tenant_id, tipo, caminho, bytes, mime) values ($1, 'logo', $2, 10, 'image/png')`, [t, `${t}/logo/${crypto.randomUUID()}.png`]);
        }
        if (t === a) {
          await c.query(`insert into patients (tenant_id, nome, data_nascimento, sexo, email, status) values ($1, 'Ativo', '1990-01-01', 'F', 'ativo@met.dev', 'ativo'), ($1, 'Arquivado', '1990-01-01', 'M', 'arq@met.dev', 'arquivado')`, [t]);
        }
        await c.query('commit');
      }
      const { rows } = await c.query(`select tenant_id, arquivos::int as arquivos, pacientes_ativos from admin_tenant_metrics() where tenant_id = any($1)`, [[a, b]]);
      expect(Object.fromEntries(rows.map((r) => [r.tenant_id, r.arquivos]))).toEqual({ [a]: 2, [b]: 1 });
      expect(Object.fromEntries(rows.map((r) => [r.tenant_id, Number(r.pacientes_ativos)]))).toEqual({ [a]: 1, [b]: 0 });
      // fora da função, sem contexto, o role da aplicação não vê nada
      expect((await c.query('select count(*)::int as n from stored_files')).rows[0].n).toBe(0);
    } finally {
      c.release();
    }
  });

  it('métricas de sucesso do admin (0087, D15): a função SECURITY DEFINER conta por tenant sob FORCE RLS (dono sem superusuário)', async () => {
    const c = await app.connect();
    try {
      const a = (await c.query(`insert into tenants (slug, nome_exibicao) values ('cs-a', 'A') returning id`)).rows[0].id as string;
      const b = (await c.query(`insert into tenants (slug, nome_exibicao) values ('cs-b', 'B') returning id`)).rows[0].id as string;
      const conta = (await c.query(`insert into "user" (name, email, app_role) values ('Ana', 'ana@cs.dev', 'paciente') returning id`)).rows[0].id as string;
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'worker', true)`, [a]);
      const [comConta] = (
        await c.query(
          `insert into patients (tenant_id, nome, data_nascimento, sexo, email, status, user_id) values ($1, 'Com conta', '1990-01-01', 'F', 'ana@cs.dev', 'ativo', $2), ($1, 'Sem conta', '1990-01-01', 'M', 'sem@cs.dev', 'ativo', null) returning id`,
          [a, conta],
        )
      ).rows.map((r) => r.id as string);
      await c.query(`insert into access_events (tenant_id, patient_id, dia) values ($1, $2, (now() at time zone 'America/Sao_Paulo')::date)`, [a, comConta]);
      // já começou e é deste mês no fuso do tenant (no 1º minuto do mês, o próprio início do mês)
      await c.query(
        `insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem, status)
         select $1, $2, i, i + interval '30 minutes', 'presencial', 'nutri', 'faltou'
           from (select greatest(now() - interval '1 minute', date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') as i) x`,
        [a, comConta],
      );
      await c.query('commit');
      const { rows } = await c.query(
        `select tenant_id, pacientes_com_conta::int as com_conta, abriram_7_dias::int as abriram, faltas_mes::int as faltas, iniciadas_mes::int as iniciadas
           from admin_metricas_sucesso() where tenant_id = any($1)`,
        [[a, b]],
      );
      expect(Object.fromEntries(rows.map(({ tenant_id, ...r }) => [tenant_id, r]))).toEqual({
        [a]: { com_conta: 1, abriram: 1, faltas: 1, iniciadas: 1 },
        [b]: { com_conta: 0, abriram: 0, faltas: 0, iniciadas: 0 },
      });
      // fora da função, sem contexto, o role da aplicação não vê nada
      expect((await c.query('select count(*)::int as n from access_events')).rows[0].n).toBe(0);
    } finally {
      c.release();
    }
  });

  it('aceites na anonimização (0065): a função SECURITY DEFINER do migrator sem superusuário limpa o IP sob FORCE RLS; recusa paciente não bloqueado', async () => {
    const c = await app.connect();
    const emWorker = async (t: string) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'worker', true)`, [t]);
    };
    try {
      const t = (await c.query(`insert into tenants (slug, nome_exibicao) values ('anon-aceites', 'A') returning id`)).rows[0].id as string;
      await emWorker(t);
      const [bloqueada, ativa] = (
        await c.query(
          `insert into patients (tenant_id, nome, data_nascimento, sexo, email, status, bloqueado_em, anonimizar_apos)
           values ($1, 'Bloqueada', '1990-01-01', 'F', 'bloq@anon.dev', 'bloqueado', now(), '2026-01-01'),
                  ($1, 'Ativa', '1990-01-01', 'F', 'ativa@anon.dev', 'ativo', null, null) returning id`,
          [t],
        )
      ).rows.map((r) => r.id as string);
      await c.query('commit');
      await c.query(
        `insert into consents (tenant_id, patient_id, termo_versao, aceito_em, ip) values ($1, $2, 'termo-v1', '2026-01-01T12:00:00Z', '198.51.100.7'), ($1, $3, 'termo-v1', '2026-01-02T12:00:00Z', '198.51.100.8')`,
        [t, bloqueada, ativa],
      );
      await emWorker(t);
      await c.query('select app_anonimizar_aceites($1)', [bloqueada]);
      await c.query('commit');
      const { rows } = await c.query(`select patient_id, termo_versao, aceito_em, ip from consents where tenant_id = $1 order by aceito_em`, [t]);
      expect(rows.map((r) => [r.patient_id, r.termo_versao, (r.aceito_em as Date).toISOString(), r.ip])).toEqual([
        [bloqueada, 'termo-v1', '2026-01-01T12:00:00.000Z', null],
        [ativa, 'termo-v1', '2026-01-02T12:00:00.000Z', '198.51.100.8'],
      ]);
      await emWorker(t);
      await expect(c.query('select app_anonimizar_aceites($1)', [ativa])).rejects.toMatchObject({ code: '42501' });
      await c.query('rollback');
    } finally {
      c.release();
    }
  });

  // B-3: as duas SECURITY DEFINER do Plano 06 (e a da audiência por etiqueta do Plano 07, 0083) trocam o contexto
  // (set_config) para passar pela RLS FORCE. Com o dono superusuário da suíte principal a RLS nem vale para elas; só
  // aqui (dono sem superusuário, como em produção) uma troca de contexto errada aparece.
  describe('SECURITY DEFINER dos Planos 06 e 07 sob FORCE RLS (dono sem superusuário)', () => {
    const P256 = 'B'.repeat(87);
    const AUTH = 'a'.repeat(22);
    const contexto = async (c: PoolClient) =>
      (
        await c.query(
          `select current_setting('app.tenant_id', true) as tenant, current_setting('app.role', true) as role,
                  current_setting('app.patient_id', true) as patient, current_setting('app.user_id', true) as usuario`,
        )
      ).rows[0];
    const emWorker = async (c: PoolClient, t: string) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'worker', true)`, [t]);
    };
    const novoTenant = async (c: PoolClient, slug: string) =>
      (await c.query(`insert into tenants (slug, nome_exibicao) values ($1, 'X') returning id`, [slug])).rows[0].id as string;
    const novaConta = async (c: PoolClient, email: string) =>
      (await c.query(`insert into "user" (name, email, app_role) values ('Conta', $1, 'paciente') returning id`, [email])).rows[0].id as string;
    /** Prontuário (contexto worker do tenant) ligado à conta. */
    const novoPaciente = async (c: PoolClient, t: string, u: string, status = 'ativo') => {
      await emWorker(c, t);
      const id = (
        await c.query(
          `insert into patients (tenant_id, user_id, nome, data_nascimento, sexo, email, status) values ($1, $2, 'P', '1990-01-01', 'F', 'p@sd.dev', $3) returning id`,
          [t, u, status],
        )
      ).rows[0].id as string;
      await c.query('commit');
      return id;
    };

    it('app_soltar_endpoint_push tira o endpoint da outra conta em outro tenant, mantém o da própria e devolve o contexto', async () => {
      const c = await app.connect();
      try {
        const A = await novoTenant(c, 'push-a');
        const B = await novoTenant(c, 'push-b');
        const uA = await novaConta(c, 'push-a@sd.dev');
        const uB = await novaConta(c, 'push-b@sd.dev');
        const pA = await novoPaciente(c, A, uA);
        const pB = await novoPaciente(c, B, uB);
        const E = 'https://push.example/compartilhado';
        const F = 'https://push.example/outro-aparelho';
        const inscrever = async (t: string, p: string, endpoint: string) => {
          await emWorker(c, t);
          await c.query(`insert into push_subscriptions (tenant_id, patient_id, endpoint, p256dh, auth) values ($1, $2, $3, $4, $5)`, [t, p, endpoint, P256, AUTH]);
          await c.query('commit');
        };
        await inscrever(A, pA, E);
        await inscrever(B, pB, E);
        await inscrever(B, pB, F);

        await c.query('begin');
        await c.query(
          `select set_config('app.tenant_id', $1, true), set_config('app.role', 'paciente', true),
                  set_config('app.patient_id', $2, true), set_config('app.user_id', $3, true)`,
          [A, pA, uA],
        );
        expect((await c.query('select app_soltar_endpoint_push($1) as da_conta', [E])).rows[0].da_conta).toBe(true);
        expect((await c.query('select app_soltar_endpoint_push($1) as da_conta', ['https://push.example/nenhum'])).rows[0].da_conta).toBe(false);
        expect(await contexto(c)).toEqual({ tenant: A, role: 'paciente', patient: pA, usuario: uA });
        await c.query('commit');

        const endpoints = async (t: string) => {
          await emWorker(c, t);
          const r = (await c.query(`select endpoint from push_subscriptions where tenant_id = $1 order by endpoint`, [t])).rows.map((x) => x.endpoint);
          await c.query('commit');
          return r;
        };
        expect(await endpoints(A)).toEqual([E]);
        expect(await endpoints(B)).toEqual([F]);
      } finally {
        await c.query('rollback').catch(() => undefined);
        c.release();
      }
    });

    it('app_conta_sem_outro_vinculo enxerga o vínculo da conta em outro tenant (contexto conta) e devolve o contexto', async () => {
      const c = await app.connect();
      try {
        const A = await novoTenant(c, 'vinc-a');
        const B = await novoTenant(c, 'vinc-b');
        const u = await novaConta(c, 'vinc@sd.dev');
        const ator = await novaConta(c, 'ator-vinc@sd.dev');
        const pA = await novoPaciente(c, A, u, 'bloqueado');
        const pB = await novoPaciente(c, B, u);
        /** Como a anonimização: solta a conta do prontuário de A e confere, na mesma transação (contexto worker de A). */
        const sozinha = async () => {
          await emWorker(c, A);
          await c.query(`select set_config('app.user_id', $1, true)`, [ator]);
          await c.query(`update patients set user_id = null, anonimizado_em = now() where id = $1`, [pA]);
          const r = (await c.query('select app_conta_sem_outro_vinculo($1) as sozinha', [u])).rows[0].sozinha as boolean;
          expect(await contexto(c)).toEqual({ tenant: A, role: 'worker', patient: '', usuario: ator });
          await c.query('rollback');
          return r;
        };
        expect(await sozinha()).toBe(false); // o prontuário de B, ainda não anonimizado, segura a conta
        await emWorker(c, B);
        await c.query(`update patients set anonimizado_em = now() where id = $1`, [pB]);
        await c.query('commit');
        expect(await sozinha()).toBe(true);
      } finally {
        await c.query('rollback').catch(() => undefined);
        c.release();
      }
    });

    it('audiência por etiqueta (0083): a função SECURITY DEFINER do migrator sem superusuário enxerga patient_tag_links sob FORCE RLS e devolve o contexto do paciente', async () => {
      const c = await app.connect();
      const comoPaciente = async (t: string, p: string) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'paciente', true), set_config('app.patient_id', $2, true)`, [t, p]);
      };
      try {
        const t = await novoTenant(c, 'aud-etiqueta');
        await emWorker(c, t);
        const [ana, bia] = (
          await c.query(
            `insert into patients (tenant_id, nome, data_nascimento, sexo, email, status)
             values ($1, 'Ana', '1990-01-01', 'F', 'ana@aud.dev', 'ativo'), ($1, 'Bia', '1990-01-01', 'F', 'bia@aud.dev', 'ativo') returning id`,
            [t],
          )
        ).rows.map((r) => r.id as string);
        const tag = (await c.query(`insert into patient_tags (tenant_id, nome) values ($1, 'gestante') returning id`, [t])).rows[0].id as string;
        await c.query(`insert into patient_tag_links (tenant_id, patient_id, tag_id) values ($1, $2, $3)`, [t, ana, tag]);
        const conteudo = (
          await c.query(
            `insert into contents (tenant_id, tipo, titulo, visibilidade, status, publicado_em) values ($1, 'orientacao', 'Para gestantes', 'etiquetas', 'publicado', now()) returning id`,
            [t],
          )
        ).rows[0].id as string;
        await c.query(`insert into content_audience (tenant_id, content_id, tag_id) values ($1, $2, $3)`, [t, conteudo, tag]);
        await c.query('commit');

        await comoPaciente(t, ana);
        expect((await c.query('select count(*)::int as n from contents')).rows[0].n).toBe(1);
        const ctxDepois = await c.query(`select current_setting('app.role') as papel, current_setting('app.patient_id') as paciente`);
        expect(ctxDepois.rows[0]).toEqual({ papel: 'paciente', paciente: ana });
        // a sessão de paciente continua sem ver a etiqueta (staff_only)
        expect((await c.query('select count(*)::int as n from patient_tag_links')).rows[0].n).toBe(0);
        await c.query('rollback');

        await comoPaciente(t, bia);
        expect((await c.query('select count(*)::int as n from contents')).rows[0].n).toBe(0);
        await c.query('rollback');
      } finally {
        await c.query('rollback').catch(() => undefined);
        c.release();
      }
    });
  });

  // Plano 15 (P15-02): as funções SECURITY DEFINER da 0117 trocam o papel para worker e passam pela RLS FORCE; só aqui
  // (dono sem superusuário, como em produção) uma troca de contexto errada aparece.
  it('Plano 15: a IA Nutri nasce NÃO pausada e as funções da 0117 rodam pelo app com o migrator sem superusuário', async () => {
    const pausa = await owner.query(`select pausada_em, pausada_por from ia_nutri_pausa`);
    expect(pausa.rows).toEqual([{ pausada_em: null, pausada_por: null }]); // DP-1 / ★ DO-1 = não: a pausa é só de emergência
    const { rows } = await owner.query(
      `select p.proname, pg_get_userbyid(p.proowner) as dono, p.prosecdef from pg_proc p
        where p.proname in ('app_ia_nutri_perguntar','app_ia_nutri_enviar_a_nutri','app_ia_nutri_revogar','app_anonimizar_consentimentos_ia_nutri','admin_metricas_ia_nutri') order by 1`,
    );
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.dono === 'nutri_owner' && r.prosecdef)).toBe(true);
    // a função de métricas roda pelo login do app (lê ia_uso e ia_nutri_mensagens com a RLS forçada)
    await expect(app.query('select * from admin_metricas_ia_nutri()')).resolves.toBeTruthy();
  });

  it('Plano 15: perguntar, enviar à nutricionista, revogar e anonimizar o consentimento sob FORCE RLS, com o dono sem superusuário', async () => {
    const c = await app.connect();
    const conta = '00000000-0000-4000-8000-0000000000c1';
    const nutri = '00000000-0000-4000-8000-0000000000a1';
    const ctx = async (t: string, role: string, o: { patient?: string; user?: string } = {}) => {
      await c.query('begin');
      await c.query(
        `select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.patient_id', $3, true), set_config('app.user_id', $4, true)`,
        [t, role, o.patient ?? '', o.user ?? ''],
      );
    };
    try {
      const t = (await c.query(`insert into tenants (slug, nome_exibicao) values ('ia-nutri-dono', 'N') returning id`)).rows[0].id as string;
      await ctx(t, 'worker');
      const p = (await c.query(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, 'Pac', '1990-01-01', 'F', 'pac@ia-nutri.dev') returning id`, [t])).rows[0].id as string;
      await c.query(`insert into ia_nutri_participacoes (tenant_id, patient_id, liberada_em, liberada_por) values ($1, $2, now(), $3)`, [t, p, nutri]);
      await c.query('commit');
      await ctx(t, 'paciente', { patient: p, user: conta });
      await c.query(`insert into ia_nutri_consentimentos (tenant_id, patient_id, evento, versao, destino, canal, registrado_por, ip) values ($1, $2, 'aceite', '1.0', 'teste', 'app', $3, '198.51.100.9')`, [t, p, conta]);
      // sem plano publicado: a função lê paciente, participação, consentimento, mensagens e meal_plans sob a RLS forçada
      expect((await c.query(`select codigo from app_ia_nutri_perguntar('oi', null, null, '1.0', 'teste')`)).rows[0].codigo).toBe('sem_plano');
      // o ramo de risco grava (INSERT sob a RLS forçada, como worker) e o papel volta
      expect((await c.query(`select codigo from app_ia_nutri_perguntar('quero sumir', 'emergencia', 'risco_emergencia', '1.0', 'teste')`)).rows[0].codigo).toBe('risco');
      expect((await c.query(`select codigo from app_ia_nutri_enviar_a_nutri('Posso trocar o jantar?', '1.0', 'teste')`)).rows[0].codigo).toBe('encaminhada');
      expect((await c.query(`select current_setting('app.role', true) as r, current_setting('app.patient_id', true) as p`)).rows[0]).toEqual({ r: 'paciente', p });
      expect((await c.query(`select revogacao_id from app_ia_nutri_revogar('198.51.100.9', 'teste')`)).rows[0].revogacao_id).not.toBeNull();
      await c.query('commit');
      await ctx(t, 'worker');
      // as três mensagens (pergunta com risco, texto fixo e a dúvida enviada direto) passaram pela revogação sob a RLS forçada
      const { rows: ms } = await c.query(`select autor, texto is not null as com_texto, revogada_em is not null as rev from ia_nutri_mensagens where patient_id = $1 order by created_at, autor`, [p]);
      expect(ms).toEqual([
        { autor: 'paciente', com_texto: true, rev: true }, // D22: a pergunta com risco não aberta fica com o texto
        { autor: 'sistema', com_texto: false, rev: true },
        { autor: 'paciente', com_texto: false, rev: true },
      ]);
      await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01' where id = $1`, [p]);
      await c.query('select app_anonimizar_consentimentos_ia_nutri($1)', [p]);
      const { rows: cs } = await c.query(`select evento, ip, registrado_por from ia_nutri_consentimentos where patient_id = $1 order by registrado_em`, [p]);
      expect(cs).toEqual([{ evento: 'aceite', ip: null, registrado_por: null }, { evento: 'revogacao', ip: null, registrado_por: null }]);
      await c.query('commit');
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  });

  it('Plano 20: o app executa app_anonimizar_financeiro sob FORCE RLS com o dono sem superusuário; DELETE em fin_lancamentos e fin_configuracoes → 42501', async () => {
    const c = await app.connect();
    const nutri = '00000000-0000-4000-8000-0000000000f1';
    const ctx = async (t: string, role: string, user = '') => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.user_id', $3, true)`, [t, role, user]);
    };
    try {
      const t = (await c.query(`insert into tenants (slug, nome_exibicao) values ('fin-dono', 'F') returning id`)).rows[0].id as string;
      await ctx(t, 'worker');
      const p = (await c.query(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, 'Pac', '1990-01-01', 'F', 'pac@fin.dev') returning id`, [t])).rows[0].id as string;
      await c.query(`insert into fin_configuracoes (tenant_id, saldo_inicial_centavos, saldo_inicial_em) values ($1, 0, '2026-11-01')`, [t]);
      const cat = (await c.query(`insert into fin_categorias (tenant_id, tipo, nome) values ($1, 'entrada', 'Outras entradas') returning id`, [t])).rows[0].id as string;
      await c.query('commit');
      await ctx(t, 'nutri', nutri);
      const l = (await c.query(
        `insert into fin_lancamentos (tenant_id, tipo, categoria_id, valor_centavos, vencimento, patient_id, descricao, criado_por) values ($1, 'entrada', $2, 100, '2026-11-10', $3, 'Retorno', $4) returning id`,
        [t, cat, p, nutri],
      )).rows[0].id as string;
      await c.query('commit');
      for (const tabela of ['fin_lancamentos', 'fin_configuracoes']) {
        await ctx(t, 'nutri', nutri);
        await expect(c.query(`delete from ${tabela}`)).rejects.toMatchObject({ code: '42501' });
        await c.query('rollback');
      }
      await ctx(t, 'worker');
      await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01' where id = $1`, [p]);
      await c.query('select app_anonimizar_financeiro($1)', [p]);
      const { rows } = await c.query(`select descricao, anonimizado_em is not null as anon, cancelado_em is not null as cancelado, cancelado_por from fin_lancamentos where id = $1`, [l]);
      expect(rows).toEqual([{ descricao: null, anon: true, cancelado: true, cancelado_por: null }]);
      await c.query('commit');
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  });

  it('Plano 27: app_dia_no_fuso e app_hoje_do_tenant com EXECUTE só do app (REVOKE/GRANT pelo dono sem superusuário); o registro de meta pelo gatilho sob FORCE RLS', async () => {
    const { rows: fs } = await owner.query(
      `select p.proname, pg_get_userbyid(p.proowner) as dono,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as publico,
              has_function_privilege('nutri_app_role', p.oid, 'EXECUTE') as app
         from pg_proc p where p.proname in ('app_dia_no_fuso', 'app_hoje_do_tenant') order by 1`,
    );
    expect(fs).toEqual([
      { proname: 'app_dia_no_fuso', dono: 'nutri_owner', publico: false, app: true },
      { proname: 'app_hoje_do_tenant', dono: 'nutri_owner', publico: false, app: true },
    ]);
    const c = await app.connect();
    const nutri = '00000000-0000-4000-8000-000000000271';
    const conta = '00000000-0000-4000-8000-000000000272';
    const ctx = async (t: string, role: string, o: { patient?: string; user?: string } = {}) => {
      await c.query('begin');
      await c.query(
        `select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.patient_id', $3, true), set_config('app.user_id', $4, true)`,
        [t, role, o.patient ?? '', o.user ?? ''],
      );
    };
    try {
      const t = (await c.query(`insert into tenants (slug, nome_exibicao, fuso) values ('metas-dono', 'M', 'Asia/Tokyo') returning id`)).rows[0].id as string;
      await ctx(t, 'worker');
      const p = (await c.query(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, 'Pac', '1990-01-01', 'F', 'pac@metas.dev') returning id`, [t])).rows[0].id as string;
      const hoje = await c.query(`select app_hoje_do_tenant()::text as hoje, app_dia_no_fuso(now(), 'Asia/Tokyo')::text as esperado`);
      expect(hoje.rows[0].hoje).toBe(hoje.rows[0].esperado);
      await c.query('commit');
      await ctx(t, 'nutri', { user: nutri });
      const m = (await c.query(`insert into metas_paciente (tenant_id, patient_id, titulo, categoria, inicio, criado_por) values ($1, $2, 'Beber água', 'agua', app_hoje_do_tenant() - 1, $3) returning id`, [t, p, nutri]))
        .rows[0].id as string;
      await c.query('commit');
      await ctx(t, 'paciente', { patient: p, user: conta });
      await c.query('select 1 from patients where id = $1 for key share', [p]);
      const ontem = (await c.query(`select (app_hoje_do_tenant() - 1)::text as d`)).rows[0].d as string;
      const r = await c.query(`insert into metas_registros (tenant_id, patient_id, meta_id, dia, cumprida) values ($1, $2, $3, app_hoje_do_tenant() - 1, true) returning dia::text as dia`, [t, p, m]);
      expect(r.rows[0].dia).toBe(ontem);
      await expect(c.query(`insert into metas_registros (tenant_id, patient_id, meta_id, dia, cumprida) values ($1, $2, $3, app_hoje_do_tenant() - 2, true)`, [t, p, m])).rejects.toMatchObject({ code: '42501' });
      await c.query('rollback');
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  });

  it('Plano 21: o app executa app_anonimizar_avaliacoes sob FORCE RLS com o dono sem superusuário; DELETE em anthropometry_versoes → 42501; a cascata leva as versões', async () => {
    const c = await app.connect();
    const nutri = '00000000-0000-4000-8000-0000000000f2';
    const ctx = async (t: string, role: string, user = '') => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.user_id', $3, true)`, [t, role, user]);
    };
    const editada = async (t: string, p: string) => {
      await ctx(t, 'nutri', nutri);
      const a = (await c.query(
        `insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm, metodo_composicao, fase, observacao) values ($1, $2, '2026-11-01', 70, 170, 'nenhum', 'adulto', 'Texto livre') returning id`,
        [t, p],
      )).rows[0].id as string;
      await c.query(
        `insert into anthropometry_versoes (tenant_id, patient_id, anthropometry_id, versao, dados, justificativa, alterado_por) values ($1, $2, $3, 1, '{"peso_kg": 70, "observacao": "Texto livre"}', 'Correção do peso', $4)`,
        [t, p, a, nutri],
      );
      await c.query('update anthropometry set peso_kg = 71 where id = $1', [a]);
      await c.query('commit');
      return a;
    };
    try {
      const t = (await c.query(`insert into tenants (slug, nome_exibicao) values ('avaliacao-dono', 'A') returning id`)).rows[0].id as string;
      await ctx(t, 'worker');
      const p = (await c.query(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, 'Pac', '1990-01-01', 'F', 'pac@avaliacao.dev') returning id`, [t])).rows[0].id as string;
      await c.query('commit');
      const apagada = await editada(t, p);
      const a = await editada(t, p);
      await ctx(t, 'nutri', nutri);
      await expect(c.query('delete from anthropometry_versoes')).rejects.toMatchObject({ code: '42501' });
      await c.query('rollback');
      await ctx(t, 'nutri', nutri);
      expect((await c.query('delete from anthropometry where id = $1', [apagada])).rowCount).toBe(1);
      await c.query('commit');
      // o dono sem superusuário também está sob a RLS forçada: a leitura de conferência vai no contexto do tenant
      await ctx(t, 'worker');
      expect((await c.query('select anthropometry_id from anthropometry_versoes')).rows).toEqual([{ anthropometry_id: a }]);
      await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01' where id = $1`, [p]);
      await c.query('select app_anonimizar_avaliacoes($1)', [p]);
      await c.query('commit');
      await ctx(t, 'worker');
      expect((await c.query('select observacao, peso_kg from anthropometry where id = $1', [a])).rows).toEqual([{ observacao: null, peso_kg: '71.00' }]);
      expect((await c.query('select justificativa, dados from anthropometry_versoes where anthropometry_id = $1', [a])).rows).toEqual([
        { justificativa: 'Texto removido na anonimização.', dados: { peso_kg: 70 } },
      ]);
      await c.query('commit');
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  });

  // Plano 22 (spec §9.5, Review Focus 2): as ações referenciais rodam como dono da tabela filha (sem a RLS forçada e sem a
  // permissão revogada de nutri_app_role). O banco do Vitest é migrado como superusuário; só aqui (migrator sem superusuário,
  // sem BYPASSRLS, FORCE RLS — como produção) a cascata da exclusão do exame decide entre o REVOKE DELETE e o plano B.
  it('Plano 22: com o schema migrado pelo migrator sem superusuário, o DELETE de exams pela sessão nutri leva as linhas de exam_interpretacoes e exam_versoes do exame (cascata), grava os "excluir" no audit_log, e o UPDATE/DELETE direto nelas dá 42501', async () => {
    const c = await app.connect();
    const nutri = '00000000-0000-4000-8000-0000000000f2';
    const ctx = async (t: string, role: string, user = '') => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.user_id', $3, true)`, [t, role, user]);
    };
    try {
      const t = (await c.query(`insert into tenants (slug, nome_exibicao) values ('exames-dono', 'E') returning id`)).rows[0].id as string;
      await ctx(t, 'worker');
      const p = (await c.query(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, 'Pac', '1990-01-01', 'F', 'pac@exames.dev') returning id`, [t])).rows[0].id as string;
      await c.query('commit');
      await ctx(t, 'nutri', nutri);
      const exame = async () => (await c.query(`insert into exams (tenant_id, patient_id, data, titulo) values ($1, $2, '2026-11-01', 'Hemograma') returning id`, [t, p])).rows[0].id as string;
      const [sai, fica] = [await exame(), await exame()];
      const filhas: Record<string, { nota: string; versao: string }> = {};
      for (const e of [sai, fica]) {
        const nota = (await c.query(`insert into exam_interpretacoes (tenant_id, patient_id, exam_id, versao, texto, criado_por) values ($1, $2, $3, 1, 'Nota', $4) returning id, criado_por`, [t, p, e, '00000000-0000-4000-8000-0000000000ff'])).rows[0];
        expect(nota.criado_por).toBe(nutri); // autor pela sessão, também com o dono sem superusuário
        const versao = (await c.query(`insert into exam_versoes (tenant_id, patient_id, exam_id, versao, titulo, data, valores, justificativa, alterado_por) values ($1, $2, $3, 1, 'Hemograma', '2026-11-01', '[]', 'Valor errado', $4) returning id`, [t, p, e, nutri])).rows[0];
        filhas[e] = { nota: nota.id as string, versao: versao.id as string };
      }
      await c.query('commit');
      for (const tabela of ['exam_interpretacoes', 'exam_versoes']) {
        for (const comando of [`update ${tabela} set versao = versao`, `delete from ${tabela}`, `truncate ${tabela}`]) {
          await ctx(t, 'nutri', nutri);
          await expect(c.query(comando)).rejects.toMatchObject({ code: '42501' });
          await c.query('rollback');
        }
      }
      await ctx(t, 'nutri', nutri);
      expect((await c.query('delete from exams where id = $1 returning id', [sai])).rows).toHaveLength(1);
      await c.query('commit');
      await ctx(t, 'nutri', nutri);
      const contar = async (e: string) =>
        (await c.query(`select (select count(*) from exam_interpretacoes where exam_id = $1)::int as n, (select count(*) from exam_versoes where exam_id = $1)::int as v`, [e])).rows[0];
      expect(await contar(sai)).toEqual({ n: 0, v: 0 });
      expect(await contar(fica)).toEqual({ n: 1, v: 1 }); // controle positivo: a leitura enxerga as filhas que ficaram
      const excluidos = await c.query(
        `select entidade, entidade_id, actor_user_id from audit_log where tenant_id = $1 and acao = 'excluir' and entidade in ('exames_nota', 'exames_versoes') order by entidade`,
        [t],
      );
      expect(excluidos.rows).toEqual([
        { entidade: 'exames_nota', entidade_id: filhas[sai].nota, actor_user_id: nutri },
        { entidade: 'exames_versoes', entidade_id: filhas[sai].versao, actor_user_id: nutri },
      ]);
      await c.query('commit');
      // /code-review do PR 1 (LGPD): a anonimização não apaga o exame — a função SECURITY DEFINER do dono sem superusuário
      // (UPDATE revogado de nutri_app_role, FORCE RLS) limpa a justificativa e o texto das filhas que ficaram
      const fn = await owner.query(`select pg_get_userbyid(proowner) as dono, prosecdef from pg_proc where proname = 'app_anonimizar_exames_textos'`);
      expect(fn.rows).toEqual([{ dono: 'nutri_owner', prosecdef: true }]);
      await ctx(t, 'worker');
      await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01', anonimizado_em = now() where id = $1`, [p]);
      await c.query('select app_anonimizar_exames_textos($1, $2)', [t, p]);
      const textos = await c.query(
        `select (select array_agg(texto) from exam_interpretacoes where exam_id = $1) as notas, (select array_agg(justificativa) from exam_versoes where exam_id = $1) as versoes`,
        [fica],
      );
      expect(textos.rows).toEqual([{ notas: [null], versoes: [null] }]);
      await c.query('commit');
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  });

  // JUR-01 (dono, 09/10/2026; Res. CFN 594/2017, art. 3º, VI, "b"): o prazo de guarda conta do último registro do
  // prontuário — no pedido de exclusão, o próprio bloqueio. A 0110 recalcula quem já está bloqueado: data do bloqueio no
  // fuso do tenant + 20 anos, só para mais (GREATEST), com o gatilho de auditoria ligado, sob FORCE RLS (dono sem
  // superusuário, como em produção). Roda por último neste arquivo: a migration de novo pega todos os tenants do cluster.
  it('prazo de guarda do bloqueio (0110): recalcula os bloqueados de dois consultórios no fuso de cada um, nunca antecipa e audita', async () => {
    const MIGRATION = readFileSync(new URL('../../drizzle/0110_prazo_guarda_bloqueio.sql', import.meta.url), 'utf8');
    const c = await app.connect();
    const emTenant = async (t: string) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t]);
    };
    const migrar = async () => {
      const o = await owner.connect();
      try {
        await o.query('begin');
        for (const st of MIGRATION.split('--> statement-breakpoint')) if (st.trim()) await o.query(st);
        await o.query('commit');
      } finally {
        await o.query('rollback').catch(() => undefined);
        o.release();
      }
    };
    try {
      const a = (await c.query(`insert into tenants (slug, nome_exibicao) values ('jur01-a', 'A') returning id`)).rows[0].id as string;
      const b = (await c.query(`insert into tenants (slug, nome_exibicao, fuso) values ('jur01-b', 'B', 'Asia/Tokyo') returning id`)).rows[0].id as string;
      const ids: Record<string, string> = {};
      const inserir = async (t: string, nome: string, status: string, bloqueadoEm: string | null, anonimizarApos: string | null, anonimizadoEm: string | null = null) => {
        ids[nome] = (
          await c.query(
            `insert into patients (tenant_id, nome, data_nascimento, sexo, email, status, bloqueado_em, anonimizar_apos, anonimizado_em)
             values ($1, $2, '1990-01-01', 'F', $3, $4, $5, $6, $7) returning id`,
            [t, nome, `${nome}@jur01.dev`, status, bloqueadoEm, anonimizarApos, anonimizadoEm],
          )
        ).rows[0].id as string;
      };
      await emTenant(a);
      await inserir(a, 'a1', 'bloqueado', '2026-10-05T12:00:00Z', '2045-03-10'); // antes: última consulta 10/03/2025 + 20
      await inserir(a, 'a2', 'bloqueado', '2026-10-02T01:30:00Z', '2046-01-01'); // 22h30 de 01/10 em São Paulo
      await inserir(a, 'a3', 'bloqueado', '2026-10-05T12:00:00Z', '2050-01-01'); // já depois: GREATEST mantém
      await inserir(a, 'a4', 'bloqueado', '2006-01-01T12:00:00Z', '2026-01-01', '2026-01-02T03:00:00Z'); // já anonimizado
      await inserir(a, 'a5', 'ativo', null, null);
      await inserir(a, 'a6', 'bloqueado', null, '2040-01-01'); // sem bloqueado_em: data do pedido de exclusão atendido
      await inserir(a, 'a7', 'bloqueado', null, '2040-01-01'); // sem data nenhuma: não mexe
      await inserir(a, 'a8', 'bloqueado', '2026-10-05T12:00:00Z', null); // sem prazo: não cria um
      await c.query(
        `insert into privacy_requests (tenant_id, patient_id, tipo, status, prazo, concluido_em) values
           ($1, $2, 'exclusao', 'concluido', '2026-10-05', '2026-09-20T15:00:00Z'),
           ($1, $2, 'exportacao', 'concluido', '2026-10-10', '2026-09-25T15:00:00Z'),
           ($1, $3, 'exclusao', 'aberto', '2026-10-20', null)`,
        [a, ids.a6, ids.a7],
      );
      await c.query('commit');
      await emTenant(b);
      await inserir(b, 'b1', 'bloqueado', '2026-10-05T16:00:00Z', '2045-01-01'); // 01h de 06/10 em Tóquio
      await inserir(b, 'b2', 'bloqueado', '2026-10-05T16:00:00Z', '2047-01-01');
      await c.query('commit');

      await migrar();
      await migrar(); // de novo: nada muda (só para mais)

      const ler = async (t: string) => {
        await emTenant(t);
        const p = await c.query(`select nome, anonimizar_apos::text as apos from patients where tenant_id = $1`, [t]);
        const log = await c.query(
          `select p.nome, l.actor_user_id from audit_log l join patients p on p.id = l.patient_id
            where l.tenant_id = $1 and l.entidade = 'patients' and l.acao = 'alterar' order by p.nome`,
          [t],
        );
        await c.query('commit');
        return { prazos: Object.fromEntries(p.rows.map((r) => [r.nome, r.apos])), alterados: log.rows };
      };
      const ra = await ler(a);
      expect(ra.prazos).toEqual({
        a1: '2046-10-05',
        a2: '2046-10-01',
        a3: '2050-01-01',
        a4: '2026-01-01',
        a5: null,
        a6: '2046-09-20',
        a7: '2040-01-01',
        a8: null,
      });
      // gatilho de auditoria ligado: uma linha "alterar" (ator nulo = Sistema) por paciente que mudou, só na 1ª vez
      expect(ra.alterados).toEqual([
        { nome: 'a1', actor_user_id: null },
        { nome: 'a2', actor_user_id: null },
        { nome: 'a6', actor_user_id: null },
      ]);
      const rb = await ler(b);
      expect(rb.prazos).toEqual({ b1: '2046-10-06', b2: '2047-01-01' });
      expect(rb.alterados).toEqual([{ nome: 'b1', actor_user_id: null }]);
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  });

  // Plano 19 (P19-01, spec §4.1): foods tem FORCE RLS desde a 0040 e o migrator de produção é NOBYPASSRLS. O preenchimento
  // de fonte/fonte_ref fica entre NO FORCE e FORCE na própria migration (molde da 0042); sem isso o UPDATE não veria linha
  // nenhuma e o CHECK novo recusaria a TACO. O global-setup migra como superusuário e não pegaria o erro.
  it('Plano 19: o migrator sem superusuário rotula a TACO (fonte "taco"), carrega a USDA (seed, Tarefa 12), nenhuma TBCA, e foods continua com FORCE RLS', async () => {
    const { rows } = await owner.query(
      `select fonte, count(*)::int as n, count(*) filter (where fonte_ref = taco_id::text)::int as ref_ok from foods group by fonte order by fonte`,
    );
    const { rows: taco } = await owner.query(`select count(*)::int as n from foods where taco_id is not null`);
    expect(taco[0].n).toBeGreaterThan(0);
    // Tarefa 12 (D29): o seed da USDA também entra pelo molde NO FORCE/FORCE com o migrator sem superusuário
    const usda = rows.find((r) => r.fonte === 'usda');
    expect(usda?.n).toBeGreaterThan(0);
    expect(rows).toEqual([
      { fonte: 'taco', n: taco[0].n, ref_ok: taco[0].n },
      { fonte: 'usda', n: usda!.n, ref_ok: 0 },
    ]);
    const { rows: u } = await owner.query(
      `select count(*) filter (where tenant_id is null and nome_original is not null and fonte_ref ~ '^[0-9]+$' and id::text like '00000000-0000-4000-9000-%')::int as ok,
              count(*)::int as n from foods where fonte = 'usda'`,
    );
    expect(u).toEqual([{ ok: usda!.n, n: usda!.n }]);
    const { rows: idx } = await owner.query(`select indexdef from pg_indexes where tablename = 'foods' and indexname = 'foods_busca_original_idx'`);
    expect(idx[0].indexdef).toMatch(/gin \(app_unaccent\(lower\(nome_original\)\) gin_trgm_ops\) WHERE \(nome_original IS NOT NULL\)/);
    const { rows: rls } = await owner.query(`select relrowsecurity, relforcerowsecurity from pg_class where oid = 'foods'::regclass`);
    expect(rls).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
  });
});

// Plano 23 (AG-D54, RNF-403 b): as peças SECURITY DEFINER da custom rls_agenda_2 trocam o papel para `worker` e passam pela
// RLS FORCE; só aqui (dono NOBYPASSRLS, como em produção) uma troca de contexto errada aparece — com o dono superusuário dos
// outros testes, a função leria tudo sem a troca. A custom é achada pelo sufixo (o §5 de sessoes-paralelas.md renumera).
describe('Plano 23: peças SECURITY DEFINER com dono NOBYPASSRLS', () => {
  const ARQUIVO = readdirSync(new URL('../../drizzle/', import.meta.url)).find((f) => f.endsWith('_rls_agenda_2.sql'));
  const CUSTOM = readFileSync(new URL(`../../drizzle/${ARQUIVO}`, import.meta.url), 'utf8');
  const SALA = 'https://sala.example.test/fixa';
  type Ctx = { role: string; patient?: string; user?: string };
  const NUTRI: Ctx = { role: 'nutri', user: '00000000-0000-4000-8000-0000000023a1' };
  const WORKER: Ctx = { role: 'worker' };
  const PUBLICO: Ctx = { role: 'publico' };
  type Row = Record<string, unknown>;

  /** Uma transação no login do app com o contexto de `withTenant`; `fim` decide se confirma. */
  const em = async <R>(t: string, x: Ctx, fn: (q: (texto: string, params?: unknown[]) => Promise<Row[]>) => Promise<R>, fim: 'commit' | 'rollback' = 'commit'): Promise<R> => {
    const c = await app.connect();
    try {
      await c.query('begin');
      await c.query(
        `select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.patient_id', $3, true), set_config('app.user_id', $4, true)`,
        [t, x.role, x.patient ?? '', x.user ?? ''],
      );
      const r = await fn(async (texto, params = []) => (await c.query(texto, params)).rows as Row[]);
      await c.query(fim);
      return r;
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  };
  const contexto = `select current_setting('app.role', true) as role, current_setting('app.patient_id', true) as patient`;
  const novoTenant = async (extra: { endereco?: string | null; link?: string | null; paginaPublica?: boolean } = {}) =>
    (
      await app.query(
        `insert into tenants (slug, nome_exibicao, endereco_consultorio, link_online_padrao, agendamento_publico_ativo) values ($1, 'P23', $2, $3, $4) returning id`,
        [`p23-${crypto.randomUUID().slice(0, 8)}`, extra.endereco ?? null, extra.link ?? null, extra.paginaPublica ?? true],
      )
    ).rows[0].id as string;
  const novoPaciente = (t: string, status = 'ativo') =>
    em(t, WORKER, async (q) => (await q(`insert into patients (tenant_id, nome, data_nascimento, sexo, email, status) values ($1, 'Pac', '1990-01-01', 'F', $2, $3) returning id`, [t, `${crypto.randomUUID()}@p23.dev`, status]))[0].id as string);
  type Local = { nome: string; tipo?: 'presencial' | 'online'; endereco?: string; cidade?: string; mostrar?: boolean; link?: string; agendamento?: boolean; principal?: boolean; arquivado?: boolean; criado?: string };
  const novoLocal = (t: string, l: Local) =>
    em(t, NUTRI, async (q) =>
      (
        await q(
          `insert into locais_atendimento (tenant_id, nome, tipo, endereco, cidade, mostrar_endereco, link_sala, agendamento_online, principal, arquivado_em, created_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, case when $10 then now() end, coalesce($11::timestamptz, now())) returning id`,
          [t, l.nome, l.tipo ?? 'presencial', l.endereco ?? null, l.cidade ?? null, l.mostrar ?? false, l.link ?? null, l.agendamento ?? false, l.principal ?? false, l.arquivado ?? false, l.criado ?? null],
        )
      )[0].id as string,
    );
  let seq = 0;
  /** Cada consulta ou pedido num horário próprio (EXCLUDE appointments_sem_sobreposicao e a sobreposição do aguardando). */
  const horario = () => {
    const inicio = new Date(Date.UTC(2031, 2, 1, 12) + ++seq * 2 * 3_600_000);
    return { inicio, fim: new Date(inicio.getTime() + 3_600_000) };
  };
  type Consulta = { local: string | null; modalidade: 'presencial' | 'online'; origem?: 'nutri' | 'paciente'; link?: string | null; paciente: string };
  const inserirConsulta = (q: (texto: string, params?: unknown[]) => Promise<Row[]>, t: string, c: Consulta, h = horario()) =>
    q(
      `insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem, local_id, link_online) values ($1, $2, $3, $4, $5, $6, $7, $8)
       returning id, status, link_online`,
      [t, c.paciente, h.inicio, h.fim, c.modalidade, c.origem ?? 'paciente', c.local, c.link ?? null],
    );
  const negado = (trecho: string) => (e: unknown) => (e as { code?: string }).code === '42501' && String((e as Error).message).includes(trecho);

  it('as funções novas são SECURITY DEFINER do migrator, sem EXECUTE para PUBLIC e com EXECUTE para o app', async () => {
    const nomes = [
      'app_locais_para_agendamento',
      'app_local_da_consulta',
      'app_pedidos_aguardando',
      'app_pedido_aguardar',
      'app_pedido_publico_desistir',
      'app_appointments_link_da_sala',
      'app_anonimizar_autorizacoes_aniversario',
    ];
    const { rows } = await owner.query(
      `select p.proname, pg_get_userbyid(p.proowner) as dono, p.prosecdef, array_to_string(p.proconfig, ',') as config,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as publico,
              has_function_privilege('nutri_app_role', p.oid, 'EXECUTE') as app
         from pg_proc p where p.proname = any($1) order by p.proname`,
      [nomes],
    );
    expect(rows.map((r) => r.proname)).toEqual([...nomes].sort());
    for (const r of rows) {
      expect(r, r.proname).toMatchObject({ dono: 'nutri_owner', prosecdef: true, config: 'search_path=public, pg_temp', publico: false });
      if (r.proname !== 'app_appointments_link_da_sala') expect(r.app, r.proname).toBe(true);
    }
  });

  it('app_locais_para_agendamento (AG-D62): publico e paciente recebem todos os ativos do próprio tenant, sem a sala, minimizados; nutri e worker, nada; o contexto volta', async () => {
    const t = await novoTenant();
    const outro = await novoTenant();
    const p = await novoPaciente(t);
    const principal = await novoLocal(t, { nome: 'Consultório', endereco: 'Rua A, 1', cidade: 'São Paulo', mostrar: true, agendamento: true, principal: true, criado: '2026-01-03T12:00Z' });
    const video = await novoLocal(t, { nome: 'Videoconferência', tipo: 'online', link: SALA, agendamento: true, criado: '2026-01-01T12:00Z' });
    const sala = await novoLocal(t, { nome: 'Sala B', endereco: 'Rua B, 2', cidade: 'Santos', mostrar: true, agendamento: false, criado: '2026-01-02T12:00Z' });
    const clinica = await novoLocal(t, { nome: 'Clínica', endereco: 'Rua C, 3', cidade: 'Campinas', mostrar: false, agendamento: true, criado: '2026-01-02T12:00Z' });
    await novoLocal(t, { nome: 'Antigo', arquivado: true, criado: '2025-12-01T12:00Z' });
    await novoLocal(outro, { nome: 'Outro consultório', agendamento: true, principal: true });
    const empate = [sala, clinica].sort(); // mesmo created_at: desempata pelo id
    const esperado = (id: string) =>
      ({
        [principal]: { nome: 'Consultório', tipo: 'presencial', cidade: 'São Paulo', endereco: 'Rua A, 1', principal: true, agendamento_online: true },
        [video]: { nome: 'Videoconferência', tipo: 'online', cidade: null, endereco: null, principal: false, agendamento_online: true },
        // sem agendamento: só o tipo (a RN-410a ainda precisa saber que ele existe)
        [sala]: { nome: null, tipo: 'presencial', cidade: null, endereco: null, principal: false, agendamento_online: false },
        // sem mostrar_endereco: o nome e a cidade, sem o endereço
        [clinica]: { nome: 'Clínica', tipo: 'presencial', cidade: 'Campinas', endereco: null, principal: false, agendamento_online: true },
      })[id];
    for (const x of [PUBLICO, { role: 'paciente', patient: p }, { role: 'paciente', patient: p, user: crypto.randomUUID() }]) {
      const { rows, ctx } = await em(t, x, async (q) => ({ rows: await q('select * from app_locais_para_agendamento()'), ctx: (await q(contexto))[0] }));
      expect(rows.map((r) => r.id), x.role).toEqual([principal, video, ...empate]);
      expect(Object.keys(rows[0])).toEqual(['id', 'nome', 'tipo', 'cidade', 'endereco', 'principal', 'agendamento_online', 'criado_em']);
      for (const r of rows) expect(r).toMatchObject({ ...esperado(r.id as string), criado_em: expect.any(Date) });
      expect(JSON.stringify(rows)).not.toContain('sala.example.test');
      expect(ctx).toEqual({ role: x.role, patient: x.patient ?? '' });
    }
    for (const x of [NUTRI, WORKER]) {
      const { rows, ctx } = await em(t, x, async (q) => ({ rows: await q('select * from app_locais_para_agendamento()'), ctx: (await q(contexto))[0] }));
      expect(rows, x.role).toEqual([]);
      expect(ctx).toEqual({ role: x.role, patient: '' });
    }

    // AG-D62: principal sem agendamento + outro presencial com agendamento. A regra sem local vai para o principal ativo do tipo
    // (RN-410a, o primeiro presencial da projeção); ele não aceita agendamento, então o recorte do TS não gera horário fora do painel
    const t2 = await novoTenant();
    const semAgendamento = await novoLocal(t2, { nome: 'Consultório', principal: true, agendamento: false, criado: '2026-01-02T12:00Z' });
    const comAgendamento = await novoLocal(t2, { nome: 'Clínica', agendamento: true, criado: '2026-01-01T12:00Z' });
    const rows = await em(t2, PUBLICO, (q) => q('select * from app_locais_para_agendamento()'));
    expect(rows.find((r) => r.tipo === 'presencial')).toMatchObject({ id: semAgendamento, principal: true, agendamento_online: false, nome: null });
    expect(rows.filter((r) => r.agendamento_online).map((r) => r.id)).toEqual([comAgendamento]);
  });

  it('app_local_da_consulta: o local da consulta do próprio paciente (nome, tipo, cidade, endereço), nunca a sala; vazio para a consulta de outro e fora da sessão de paciente', async () => {
    const t = await novoTenant();
    const [p1, p2] = [await novoPaciente(t), await novoPaciente(t)];
    const local = await novoLocal(t, { nome: 'Consultório', endereco: 'Rua A, 1', cidade: 'São Paulo', mostrar: false, principal: true });
    const video = await novoLocal(t, { nome: 'Videoconferência', tipo: 'online', link: SALA });
    const [c1, c2, c3, c4] = await em(t, NUTRI, async (q) => [
      (await inserirConsulta(q, t, { paciente: p1, local, modalidade: 'presencial', origem: 'nutri' }))[0].id,
      (await inserirConsulta(q, t, { paciente: p2, local, modalidade: 'presencial', origem: 'nutri' }))[0].id,
      (await inserirConsulta(q, t, { paciente: p1, local: video, modalidade: 'online', origem: 'nutri', link: 'https://consulta.example.test/1' }))[0].id,
      (await inserirConsulta(q, t, { paciente: p1, local: null, modalidade: 'presencial', origem: 'nutri' }))[0].id,
    ]);
    const ler = (x: Ctx, id: unknown) => em(t, x, async (q) => ({ rows: await q('select * from app_local_da_consulta($1)', [id]), ctx: (await q(contexto))[0] }));
    for (const x of [{ role: 'paciente', patient: p1 }, { role: 'paciente', patient: p1, user: crypto.randomUUID() }]) {
      const a = await ler(x, c1);
      expect(a.rows).toEqual([{ nome: 'Consultório', tipo: 'presencial', cidade: 'São Paulo', endereco: 'Rua A, 1' }]);
      expect(a.ctx).toEqual({ role: 'paciente', patient: p1 });
      const v = await ler(x, c3);
      expect(v.rows).toEqual([{ nome: 'Videoconferência', tipo: 'online', cidade: null, endereco: null }]);
      expect((await ler(x, c2)).rows).toEqual([]); // consulta de outro paciente
      expect((await ler(x, c4)).rows).toEqual([]); // consulta sem local (imagem anterior)
    }
    expect((await ler({ role: 'paciente', patient: p2 }, c1)).rows).toEqual([]);
    for (const x of [PUBLICO, NUTRI, WORKER]) {
      const r = await ler(x, c1);
      expect(r.rows, x.role).toEqual([]);
      expect(r.ctx).toEqual({ role: x.role, patient: '' });
    }
  });

  it('appointments_link_da_sala: copia a sala na consulta de origem paciente em local online, em qualquer papel; recusa local arquivado ou sem agendamento só no paciente e no publico; local nulo passa intacto', async () => {
    const t = await novoTenant();
    const p = await novoPaciente(t);
    const video = await novoLocal(t, { nome: 'Videoconferência', tipo: 'online', link: SALA, agendamento: true });
    const videoSemAgendamento = await novoLocal(t, { nome: 'Vídeo interno', tipo: 'online', link: 'https://sala.example.test/interna', agendamento: false });
    const videoArquivado = await novoLocal(t, { nome: 'Vídeo antigo', tipo: 'online', link: 'https://sala.example.test/antiga', arquivado: true });
    const presencial = await novoLocal(t, { nome: 'Consultório', agendamento: true, principal: true });
    const presencialSemAgendamento = await novoLocal(t, { nome: 'Sala da equipe', agendamento: false });
    const PACIENTE: Ctx = { role: 'paciente', patient: p };
    const MANDADO = 'https://codigo.example.test/mandado';
    const gravar = (x: Ctx, c: Omit<Consulta, 'paciente'>) =>
      em(t, x, async (q) => ({ linha: (await inserirConsulta(q, t, { paciente: p, ...c }))[0], ctx: (await q(contexto))[0] }));

    for (const x of [PACIENTE, PUBLICO]) {
      const { linha, ctx } = await gravar(x, { local: video, modalidade: 'online', link: MANDADO });
      expect(linha, x.role).toMatchObject({ status: 'agendada', link_online: SALA }); // o link mandado pelo código é ignorado
      expect(ctx).toEqual({ role: x.role, patient: x.patient ?? '' });
      expect((await gravar(x, { local: presencial, modalidade: 'presencial' })).linha).toMatchObject({ status: 'agendada', link_online: null });
      // imagem do PR 1: sem local, o link mandado fica e a chave desligada dá agendada
      expect((await gravar(x, { local: null, modalidade: 'online', link: MANDADO })).linha).toMatchObject({ status: 'agendada', link_online: MANDADO });
      for (const local of [videoSemAgendamento, videoArquivado]) {
        await expect(gravar(x, { local, modalidade: 'online', link: MANDADO }), x.role).rejects.toSatisfy(negado('o local não aceita agendamento pelo paciente'));
      }
      await expect(gravar(x, { local: presencialSemAgendamento, modalidade: 'presencial' })).rejects.toSatisfy(negado('o local não aceita agendamento pelo paciente'));
    }
    // o aceite da pessoa nova roda na sessão nutri com origem paciente: a sala também é copiada
    const aceite = await gravar(NUTRI, { local: video, modalidade: 'online', origem: 'paciente', link: MANDADO });
    expect(aceite.linha).toMatchObject({ status: 'agendada', link_online: SALA });
    expect(aceite.ctx).toEqual({ role: 'nutri', patient: '' });
    // a equipe marca no local sem agendamento e manda o link da consulta (origem nutri: o código decide o link)
    expect((await gravar(NUTRI, { local: videoSemAgendamento, modalidade: 'online', origem: 'nutri', link: MANDADO })).linha).toMatchObject({ link_online: MANDADO });
    expect((await gravar(NUTRI, { local: presencialSemAgendamento, modalidade: 'presencial', origem: 'nutri' })).linha).toMatchObject({ link_online: null });
    expect((await gravar(WORKER, { local: videoSemAgendamento, modalidade: 'online', origem: 'paciente', link: MANDADO })).linha).toMatchObject({
      link_online: 'https://sala.example.test/interna',
    });
  });

  it('appointments_link_da_sala num local online sem sala: fica o link que o código mandou (nunca grava link nulo); sem link, o CHECK appointments_link_online recusa', async () => {
    const t = await novoTenant();
    const p = await novoPaciente(t);
    const semSala = await novoLocal(t, { nome: 'Vídeo sem sala', tipo: 'online', agendamento: false });
    const MANDADO = 'https://codigo.example.test/sugerido';
    for (const x of [NUTRI, WORKER]) {
      const [linha] = await em(t, x, (q) => inserirConsulta(q, t, { paciente: p, local: semSala, modalidade: 'online', origem: 'paciente', link: MANDADO }));
      expect(linha.link_online, x.role).toBe(MANDADO);
    }
    await expect(em(t, NUTRI, (q) => inserirConsulta(q, t, { paciente: p, local: semSala, modalidade: 'online', origem: 'paciente', link: null }))).rejects.toSatisfy(
      (e: unknown) => (e as { code?: string; constraint?: string }).code === '23514' && (e as { constraint?: string }).constraint === 'appointments_link_online',
    );
  });

  it('appointments_link_da_sala no UPDATE de local_id: a consulta movida recebe a sala do local novo (mesmas regras do INSERT); mesmo local, local nulo e troca da sala no local não mexem no link', async () => {
    const t = await novoTenant();
    const p = await novoPaciente(t);
    const SALA2 = 'https://sala.example.test/outra';
    const video = await novoLocal(t, { nome: 'Videoconferência', tipo: 'online', link: SALA, agendamento: true });
    const video2 = await novoLocal(t, { nome: 'Vídeo 2', tipo: 'online', link: SALA2, agendamento: true });
    const semSala = await novoLocal(t, { nome: 'Vídeo sem sala', tipo: 'online', agendamento: false });
    const arquivado = await novoLocal(t, { nome: 'Vídeo antigo', tipo: 'online', link: 'https://sala.example.test/antiga', arquivado: true });
    const MANDADO = 'https://codigo.example.test/mandado';
    const nova = async (origem: 'nutri' | 'paciente') =>
      (await em(t, NUTRI, (q) => inserirConsulta(q, t, { paciente: p, local: video, modalidade: 'online', origem, link: MANDADO })))[0].id as string;
    const mover = (x: Ctx, id: string, set: string, params: unknown[] = []) =>
      em(t, x, async (q) => ({ linha: (await q(`update appointments set ${set} where id = $1 returning link_online, local_id`, [id, ...params]))[0], ctx: (await q(contexto))[0] }));

    // origem paciente, em qualquer papel da equipe: o local novo traz a sala dele; o contexto volta
    const a = await nova('paciente');
    for (const [x, local, sala] of [
      [NUTRI, video2, SALA2],
      [WORKER, video, SALA],
    ] as const) {
      const { linha, ctx } = await mover(x, a, 'local_id = $2, link_online = $3', [local, MANDADO]);
      expect(linha, x.role).toEqual({ link_online: sala, local_id: local });
      expect(ctx).toEqual({ role: x.role, patient: '' });
    }
    // mesmo local (local_id no SET sem mudar): o link que o código mandou fica
    expect((await mover(NUTRI, a, 'local_id = local_id, link_online = $2', [MANDADO])).linha).toEqual({ link_online: MANDADO, local_id: video });
    // local novo sem sala: fica o link mandado (nunca nulo)
    expect((await mover(NUTRI, a, 'local_id = $2', [semSala])).linha).toEqual({ link_online: MANDADO, local_id: semSala });
    // local nulo passa intacto
    expect((await mover(NUTRI, a, 'local_id = null, link_online = $2', [SALA2])).linha).toEqual({ link_online: SALA2, local_id: null });
    // origem nutri: o código decide o link também na troca de local
    const b = await nova('nutri');
    expect((await mover(NUTRI, b, 'local_id = $2', [video2])).linha).toEqual({ link_online: MANDADO, local_id: video2 });
    // a troca da sala no local não mexe nas consultas (é da tela de locais)
    const c = await nova('paciente');
    await em(t, NUTRI, (q) => q('update locais_atendimento set link_sala = $2 where id = $1', [video, 'https://sala.example.test/nova']));
    expect((await em(t, NUTRI, (q) => q('select link_online from appointments where id = $1', [c])))[0].link_online).toBe(SALA);
    // sessão do paciente: local arquivado ou sem agendamento → recusa do gatilho da sala; local válido → o gatilho do pedido recusa a mudança
    const PACIENTE: Ctx = { role: 'paciente', patient: p };
    for (const local of [arquivado, semSala]) {
      await expect(mover(PACIENTE, c, 'local_id = $2', [local])).rejects.toSatisfy(negado('o local não aceita agendamento pelo paciente'));
    }
    await expect(mover(PACIENTE, c, 'local_id = $2', [video2])).rejects.toSatisfy(negado('o paciente não muda o horário, o local'));
  });

  /** Pedido da página pública (como gravarPedido: contexto worker do teste), já verificado há `verificadoHa` (null = sem código). */
  type Pedido = { email?: string; nome?: string; token?: string; verificadoHa?: string | null; concluido?: boolean; modalidade?: 'presencial' | 'online' };
  const novoPedido = (t: string, o: Pedido = {}) =>
    em(t, WORKER, async (q) =>
      (
        await q(
          `insert into public_booking_requests (id, tenant_id, token_hash, codigo_hash, email, nome, inicio, modalidade, termo_versao, expira_em, verificado_em, concluido_em)
           values (gen_random_uuid(), $1, $2, 'codigo', $3, $4, '2031-06-01T12:00Z', $5, 'termo-v1', now() + interval '1 day',
                   case when $6::text is null then null else now() - $6::interval end, case when $7 then now() end) returning id`,
          [t, o.token ?? crypto.randomUUID(), o.email ?? `${crypto.randomUUID()}@pessoa.dev`, o.nome ?? 'Pessoa Nova', o.modalidade ?? 'presencial', o.verificadoHa === undefined ? '1 minute' : o.verificadoHa, o.concluido ?? false],
        )
      )[0].id as string,
    );
  const aguardar = (t: string, pedido: string, local: string, h: { inicio: Date; fim: Date }, x: Ctx = PUBLICO) =>
    em(t, x, async (q) => ({ r: (await q('select app_pedido_aguardar($1, $2, $3, $4) as r', [pedido, local, h.inicio, h.fim]))[0].r, ctx: (await q(contexto))[0] }));
  const lerPedido = async (t: string, id: string) =>
    (await em(t, WORKER, (q) => q('select local_id, modalidade, inicio, fim, aguardando_desde is not null as aguardando, resolvido_em is not null as resolvido, resolucao from public_booking_requests where id = $1', [id])))[0];

  it('app_pedido_aguardar (RN-425): grava com a modalidade do local; teto 20 por consultório e 1 por e-mail; ocupado sobre solicitada, realizada, faltou, bloqueio e outro aguardando (cancelada não); inválido sem código, com código vencido (borda de 30 min como verificadoValido), já aguardando, concluído, fora do publico ou com local sem agendamento', async () => {
    const t = await novoTenant();
    const outro = await novoTenant();
    const p = await novoPaciente(t);
    const video = await novoLocal(t, { nome: 'Videoconferência', tipo: 'online', link: SALA, agendamento: true });
    const presencial = await novoLocal(t, { nome: 'Consultório', agendamento: true, principal: true });
    const semAgendamento = await novoLocal(t, { nome: 'Sala da equipe', agendamento: false });
    const arquivado = await novoLocal(t, { nome: 'Antigo', arquivado: true });
    const deOutro = await novoLocal(outro, { nome: 'Consultório', agendamento: true, principal: true });

    // pedido presencial aguardando num local online: grava a modalidade do local (a FK composta recusaria outra)
    const h1 = horario();
    const p1 = await novoPedido(t, { email: 'Ana@Pessoa.dev', modalidade: 'presencial' });
    expect(await aguardar(t, p1, video, h1)).toEqual({ r: 'ok', ctx: { role: 'publico', patient: '' } });
    expect(await lerPedido(t, p1)).toEqual({ local_id: video, modalidade: 'online', inicio: h1.inicio, fim: h1.fim, aguardando: true, resolvido: false, resolucao: null });
    expect((await aguardar(t, p1, video, horario())).r).toBe('invalido'); // já aguardando

    // um por e-mail (sem diferença de maiúsculas)
    expect((await aguardar(t, await novoPedido(t, { email: 'ana@pessoa.dev' }), presencial, horario())).r).toBe('email');
    // ocupado: sobre outro aguardando e sobre uma consulta solicitada (chave ligada, pedido do paciente)
    expect((await aguardar(t, await novoPedido(t), presencial, { inicio: new Date(h1.inicio.getTime() + 30 * 60_000), fim: new Date(h1.fim.getTime() + 30 * 60_000) })).r).toBe('ocupado');
    await em(t, NUTRI, (q) => q('update tenants set agenda_confirmar_pedidos = true where id = $1', [t]));
    const hs = horario();
    const [sol] = await em(t, { role: 'paciente', patient: p }, (q) => inserirConsulta(q, t, { paciente: p, local: presencial, modalidade: 'presencial' }, hs));
    expect(sol.status).toBe('solicitada');
    expect((await aguardar(t, await novoPedido(t), presencial, hs)).r).toBe('ocupado');
    // encostar não é sobrepor
    expect((await aguardar(t, await novoPedido(t), presencial, { inicio: hs.fim, fim: new Date(hs.fim.getTime() + 3_600_000) })).r).toBe('ok');

    // inválidos: nada é gravado
    const invalidos: [string, string][] = [
      [await novoPedido(t, { verificadoHa: null }), presencial],
      [await novoPedido(t, { verificadoHa: '31 minutes' }), presencial],
      [await novoPedido(t, { concluido: true }), presencial],
      [await novoPedido(t), semAgendamento],
      [await novoPedido(t), arquivado],
      [await novoPedido(t), deOutro],
      [await novoPedido(outro), presencial], // pedido de outro consultório
      [crypto.randomUUID(), presencial],
    ];
    for (const [pedido, local] of invalidos) expect((await aguardar(t, pedido, local, horario())).r, `${pedido} ${local}`).toBe('invalido');
    expect((await lerPedido(t, invalidos[0][0])).aguardando).toBe(false);
    // dentro da validade de 30 min (VERIFICADO_VALIDADE_MS de agendamento-publico.ts) passa
    expect((await aguardar(t, await novoPedido(t, { verificadoHa: '29 minutes' }), presencial, horario())).r).toBe('ok');
    // só o publico: nos outros papéis é inválido e nada muda
    const naoPublico = await novoPedido(t);
    for (const x of [NUTRI, WORKER, { role: 'paciente', patient: p }]) {
      const { r, ctx } = await aguardar(t, naoPublico, presencial, horario(), x);
      expect(r, x.role).toBe('invalido');
      expect(ctx).toEqual({ role: x.role, patient: x.patient ?? '' });
    }
    expect((await lerPedido(t, naoPublico)).aguardando).toBe(false);

    // ocupado: o mesmo recorte do EXCLUDE (toda consulta não cancelada, inclusive realizada e faltou) e os bloqueios, como
    // horariosLivres; a consulta cancelada não ocupa (controle positivo)
    for (const status of ['realizada', 'faltou', 'cancelada'] as const) {
      const h = horario();
      const [c] = await em(t, NUTRI, (q) => inserirConsulta(q, t, { paciente: p, local: presencial, modalidade: 'presencial', origem: 'nutri' }, h));
      await em(t, NUTRI, (q) =>
        q(
          status === 'cancelada'
            ? `update appointments set status = 'cancelada', cancelado_por = 'nutri', cancelada_em = now() where id = $1`
            : `update appointments set status = '${status}' where id = $1`,
          [c.id],
        ),
      );
      expect((await aguardar(t, await novoPedido(t), presencial, h)).r, status).toBe(status === 'cancelada' ? 'ok' : 'ocupado');
    }
    const hb = horario();
    await em(t, NUTRI, (q) => q(`insert into availability_blocks (tenant_id, inicio, fim, motivo) values ($1, $2, $3, 'Congresso')`, [t, hb.inicio, hb.fim]));
    expect((await aguardar(t, await novoPedido(t), presencial, { inicio: new Date(hb.inicio.getTime() + 30 * 60_000), fim: new Date(hb.fim.getTime() + 30 * 60_000) })).r).toBe('ocupado');
    expect((await aguardar(t, await novoPedido(t), presencial, { inicio: hb.fim, fim: new Date(hb.fim.getTime() + 3_600_000) })).r).toBe('ok');

    // borda da validade do código, com o mesmo now() da transação: exatamente 30 min vale; 30 min e 1 µs, não
    // (verificadoValido de agendamento-publico.ts: agora − verificadoEm <= 30 min)
    const naBorda = (ha: string) =>
      em(t, WORKER, async (q) => {
        const [{ id }] = await q(
          `insert into public_booking_requests (id, tenant_id, token_hash, codigo_hash, email, nome, inicio, modalidade, termo_versao, expira_em, verificado_em)
           values (gen_random_uuid(), $1, $2, 'codigo', $3, 'Pessoa Nova', '2031-06-01T12:00Z', 'presencial', 'termo-v1', now() + interval '1 day', now() - $4::interval) returning id`,
          [t, crypto.randomUUID(), `${crypto.randomUUID()}@pessoa.dev`, ha],
        );
        await q(`select set_config('app.role', 'publico', true)`);
        const h = horario();
        return (await q('select app_pedido_aguardar($1, $2, $3, $4) as r', [id, presencial, h.inicio, h.fim]))[0].r;
      });
    expect(await naBorda('30 minutes')).toBe('ok');
    expect(await naBorda('30 minutes 0.000001 seconds')).toBe('invalido');

    // teto de 20 aguardando por consultório
    const t3 = await novoTenant();
    const l3 = await novoLocal(t3, { nome: 'Consultório', agendamento: true, principal: true });
    const resultados: unknown[] = [];
    for (let i = 0; i < 21; i++) resultados.push((await aguardar(t3, await novoPedido(t3), l3, horario())).r);
    expect(resultados).toEqual([...Array(20).fill('ok'), 'teto_tenant']);
  });

  it('app_pedidos_aguardando (AG-D58): só os intervalos (tstzrange) dos aguardando do tenant no período, no publico e no paciente; vazio na equipe', async () => {
    const t = await novoTenant();
    const outro = await novoTenant();
    const p = await novoPaciente(t);
    const local = await novoLocal(t, { nome: 'Consultório', agendamento: true, principal: true });
    const localOutro = await novoLocal(outro, { nome: 'Consultório', agendamento: true, principal: true });
    const h1 = horario();
    const h2 = horario();
    expect((await aguardar(t, await novoPedido(t), local, h1)).r).toBe('ok');
    const resolvido = await novoPedido(t);
    expect((await aguardar(t, resolvido, local, h2)).r).toBe('ok');
    await em(t, WORKER, (q) => q(`update public_booking_requests set resolvido_em = now(), resolucao = 'recusado' where id = $1`, [resolvido]));
    expect((await aguardar(outro, await novoPedido(outro), localOutro, h1)).r).toBe('ok');
    await novoPedido(t); // só verificado, sem aguardar

    const ler = (x: Ctx, de: Date, ate: Date) =>
      em(t, x, async (q) => ({
        rows: await q('select pg_typeof(r)::text as tipo, lower(r) as de, upper(r) as ate from app_pedidos_aguardando($1, $2) r', [de, ate]),
        ctx: (await q(contexto))[0],
      }));
    for (const x of [PUBLICO, { role: 'paciente', patient: p }]) {
      const { rows, ctx } = await ler(x, new Date(h1.inicio.getTime() - 86_400_000), new Date(h2.fim.getTime() + 86_400_000));
      expect(rows, x.role).toEqual([{ tipo: 'tstzrange', de: h1.inicio, ate: h1.fim }]);
      expect(ctx).toEqual({ role: x.role, patient: x.patient ?? '' });
      expect((await ler(x, h1.fim, h2.fim)).rows).toEqual([]); // fora do período (encostar não conta)
    }
    for (const x of [NUTRI, WORKER]) expect((await ler(x, new Date(0), new Date(h2.fim.getTime() + 86_400_000))).rows, x.role).toEqual([]);
    const { rows } = await owner.query(`select pg_get_function_result('app_pedidos_aguardando(timestamptz, timestamptz)'::regprocedure) as r`);
    expect(rows[0].r).toBe('SETOF tstzrange');
  });

  it('app_pedido_publico_desistir (AG-D48, AG-D63): mostra sem gravar; desiste uma vez (gravou e o primeiro nome só nessa chamada); inválido para pedido concluído, recusado, vencido ou sem aguardar; o contexto volta', async () => {
    const t = await novoTenant();
    const local = await novoLocal(t, { nome: 'Consultório', agendamento: true, principal: true });
    const h = horario();
    const pedido = await novoPedido(t, { token: 'tok-desistir', nome: '  Maria Clara Souza' });
    expect((await aguardar(t, pedido, local, h)).r).toBe('ok');
    const desistir = (token: string, confirmar: boolean, x: Ctx = PUBLICO) =>
      em(t, x, async (q) => ({ rows: await q('select * from app_pedido_publico_desistir($1, $2)', [token, confirmar]), ctx: (await q(contexto))[0] }));

    const ver = await desistir('tok-desistir', false);
    expect(ver.rows).toEqual([{ estado: 'aguardando', inicio: h.inicio, gravou: false, primeiro_nome: null }]);
    expect(ver.ctx).toEqual({ role: 'publico', patient: '' });
    expect((await lerPedido(t, pedido)).resolvido).toBe(false);
    for (const x of [NUTRI, WORKER]) {
      const r = await desistir('tok-desistir', true, x);
      expect(r.rows, x.role).toEqual([]);
      expect(r.ctx).toEqual({ role: x.role, patient: '' });
    }
    expect((await lerPedido(t, pedido)).resolvido).toBe(false);

    const gravou = await desistir('tok-desistir', true);
    expect(gravou.rows).toEqual([{ estado: 'cancelado', inicio: h.inicio, gravou: true, primeiro_nome: 'Maria' }]);
    expect(gravou.ctx).toEqual({ role: 'publico', patient: '' });
    expect(await lerPedido(t, pedido)).toMatchObject({ aguardando: true, resolvido: true, resolucao: 'desistido' });
    // F5, duplo clique e o provedor que reabre o link: cancelado, sem gravar de novo e sem o nome
    expect((await desistir('tok-desistir', true)).rows).toEqual([{ estado: 'cancelado', inicio: h.inicio, gravou: false, primeiro_nome: null }]);
    expect((await desistir('tok-desistir', false)).rows).toEqual([{ estado: 'cancelado', inicio: h.inicio, gravou: false, primeiro_nome: null }]);
    // o horário volta a ser oferecido
    expect(await em(t, PUBLICO, (q) => q('select * from app_pedidos_aguardando($1, $2)', [h.inicio, h.fim]))).toEqual([]);

    const invalido = [{ estado: 'invalido', inicio: null, gravou: false, primeiro_nome: null }];
    await novoPedido(t, { token: 'tok-concluido', concluido: true });
    await novoPedido(t, { token: 'tok-sem-aguardar' });
    for (const [token, resolucao] of [['tok-recusado', 'recusado'], ['tok-vencido', 'vencido'], ['tok-aceito', 'aceito']]) {
      const id = await novoPedido(t, { token });
      expect((await aguardar(t, id, local, horario())).r).toBe('ok');
      await em(t, WORKER, (q) => q('update public_booking_requests set resolvido_em = now(), resolucao = $2 where id = $1', [id, resolucao]));
    }
    // vencido e ainda não processado (leitura preguiçosa, RN-427): começa antes da antecedência (12 h)
    const preguicoso = await novoPedido(t, { token: 'tok-preguicoso' });
    expect((await aguardar(t, preguicoso, local, { inicio: new Date(Date.now() + 3_600_000), fim: new Date(Date.now() + 7_200_000) })).r).toBe('ok');
    for (const token of ['tok-concluido', 'tok-sem-aguardar', 'tok-recusado', 'tok-vencido', 'tok-aceito', 'tok-preguicoso', 'tok-inexistente']) {
      expect((await desistir(token, false)).rows, token).toEqual(invalido);
      expect((await desistir(token, true)).rows, token).toEqual(invalido);
    }
    expect(await lerPedido(t, preguicoso)).toMatchObject({ resolvido: false, resolucao: null });
  });

  it('app_anonimizar_autorizacoes_aniversario (RN-438): o app executa; recusa titular não bloqueado e fora do worker; anula só o registrado_por de origem app', async () => {
    const t = await novoTenant();
    const p = await novoPaciente(t);
    const conta = crypto.randomUUID();
    await em(t, NUTRI, (q) => q(`insert into aniversario_autorizacoes (tenant_id, patient_id, evento, origem, forma, registrado_por) values ($1, $2, 'autorizou', 'nutri', 'escrito', $3)`, [t, p, NUTRI.user]));
    await em(t, { role: 'paciente', patient: p, user: conta }, (q) =>
      q(`insert into aniversario_autorizacoes (tenant_id, patient_id, evento, origem, registrado_por) values ($1, $2, 'retirou', 'app', $3)`, [t, p, conta]),
    );
    await em(t, { role: 'paciente', patient: p }, (q) => q(`insert into aniversario_autorizacoes (tenant_id, patient_id, evento, origem) values ($1, $2, 'retirou', 'link')`, [t, p]));
    const anonimizar = (x: Ctx) => em(t, x, (q) => q('select app_anonimizar_autorizacoes_aniversario($1)', [p]));
    await expect(anonimizar(WORKER)).rejects.toMatchObject({ code: '42501' }); // titular ativo
    await em(t, WORKER, (q) => q(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01' where id = $1`, [p]));
    await expect(anonimizar(NUTRI)).rejects.toMatchObject({ code: '42501' }); // fora do worker
    await anonimizar(WORKER);
    const linhas = await em(t, WORKER, (q) => q('select origem, evento, forma, registrado_por from aniversario_autorizacoes where patient_id = $1 order by registrado_em', [p]));
    expect(linhas).toEqual([
      { origem: 'nutri', evento: 'autorizou', forma: 'escrito', registrado_por: NUTRI.user }, // autoria da nutricionista (ECF.17.01)
      { origem: 'app', evento: 'retirou', forma: null, registrado_por: null },
      { origem: 'link', evento: 'retirou', forma: null, registrado_por: null },
    ]);
    await anonimizar(WORKER); // de novo: nada a fazer, sem erro
    await em(t, WORKER, (q) => q(`update patients set anonimizado_em = now() where id = $1`, [p]));
    await expect(anonimizar(WORKER)).rejects.toMatchObject({ code: '42501' }); // já anonimizado
  });

  // Roda por último neste arquivo (como o da 0110): o bloco roda em todos os tenants do cluster.
  it('P23-BACKFILL (AG-D6, AG-D40, AG-D47): locais iniciais por consultório e regras com local, "ambas" desdobrada; idempotente', async () => {
    const inicio = CUSTOM.indexOf('-- P23-BACKFILL início');
    const fim = CUSTOM.indexOf('-- P23-BACKFILL fim');
    expect(inicio).toBeGreaterThan(-1);
    expect(fim).toBeGreaterThan(inicio);
    const BLOCO = CUSTOM.slice(inicio, fim);
    const migrar = async () => {
      const o = await owner.connect();
      try {
        await o.query('begin');
        for (const st of BLOCO.split('--> statement-breakpoint')) {
          if (st.split('\n').some((l) => l.trim() && !l.trim().startsWith('--'))) await o.query(st);
        }
        await o.query('commit');
      } finally {
        await o.query('rollback').catch(() => undefined);
        o.release();
      }
    };
    const regra = (q: (texto: string, params?: unknown[]) => Promise<Row[]>, t: string, dia: number, modalidade: string) =>
      q(`insert into availability_rules (tenant_id, dia_semana, inicio, fim, duracao_min, modalidade) values ($1, $2, '08:00', '12:00', 60, $3)`, [t, dia, modalidade]);
    const A = await novoTenant({ endereco: 'Rua A, 1' });
    const B = await novoTenant({ link: 'https://meet.example.test/b' });
    const C = await novoTenant();
    const D = await novoTenant({ endereco: 'Rua D, 4', link: 'https://meet.example.test/d', paginaPublica: false });
    const E = await novoTenant({ endereco: 'Rua E, 5' }); // já tem locais (consultório criado depois, garantirLocaisIniciais)
    const F = await novoTenant({ link: 'http://inseguro.example.test/f' }); // link fora do formato da sala: não é copiado
    await em(A, WORKER, async (q) => {
      await regra(q, A, 1, 'ambas');
      await regra(q, A, 2, 'presencial');
    });
    await em(B, WORKER, (q) => regra(q, B, 3, 'online'));
    await em(D, WORKER, async (q) => {
      await regra(q, D, 1, 'presencial');
      await regra(q, D, 2, 'online');
    });
    await novoLocal(E, { nome: 'Sala 1', agendamento: true, criado: '2026-01-01T12:00Z' });
    const sala2 = await novoLocal(E, { nome: 'Sala 2', principal: true, agendamento: true, criado: '2026-01-02T12:00Z' });
    await em(E, WORKER, (q) => regra(q, E, 4, 'presencial'));
    await em(F, WORKER, (q) => regra(q, F, 5, 'online'));

    const retrato = async (t: string) =>
      em(t, WORKER, async (q) => ({
        locais: await q(`select id, nome, tipo, endereco, link_sala, agendamento_online, principal from locais_atendimento where tenant_id = $1 order by principal desc, nome`, [t]),
        regras: await q(
          `select r.dia_semana, r.inicio::text as inicio, r.fim::text as fim, r.duracao_min, r.modalidade, l.nome as local
             from availability_rules r left join locais_atendimento l on l.tenant_id = r.tenant_id and l.id = r.local_id
            where r.tenant_id = $1 order by r.dia_semana, r.modalidade`,
          [t],
        ),
      }));
    const sem = (locais: Row[]) => locais.map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => k !== 'id')));
    const regraEm = (dia: number, modalidade: string, local: string) => ({ dia_semana: dia, inicio: '08:00:00', fim: '12:00:00', duracao_min: 60, modalidade, local });
    const consultorio = (endereco: string | null) => ({ nome: 'Consultório', tipo: 'presencial', endereco, link_sala: null, agendamento_online: true, principal: true });
    const videoconferencia = (link: string | null, principal = false) => ({ nome: 'Videoconferência', tipo: 'online', endereco: null, link_sala: link, agendamento_online: link !== null, principal });

    await migrar();
    const depois = Object.fromEntries(await Promise.all([A, B, C, D, E, F].map(async (t) => [t, await retrato(t)] as const)));
    // com endereço, sem link, regra "ambas": Consultório principal + Videoconferência sem sala; "ambas" vira presencial + par online
    expect(sem(depois[A].locais)).toEqual([consultorio('Rua A, 1'), videoconferencia(null)]);
    expect(depois[A].regras).toEqual([regraEm(1, 'online', 'Videoconferência'), regraEm(1, 'presencial', 'Consultório'), regraEm(2, 'presencial', 'Consultório')]);
    // sem endereço, com link, só regra online: só a Videoconferência, principal, com a sala
    expect(sem(depois[B].locais)).toEqual([videoconferencia('https://meet.example.test/b', true)]);
    expect(depois[B].regras).toEqual([regraEm(3, 'online', 'Videoconferência')]);
    // sem nada: só o Consultório
    expect(sem(depois[C].locais)).toEqual([consultorio(null)]);
    expect(depois[C].regras).toEqual([]);
    // página pública desligada: os dois aceitam agendamento pelo paciente (AG-D40: o portal continua com horários)
    expect(sem(depois[D].locais)).toEqual([consultorio('Rua D, 4'), videoconferencia('https://meet.example.test/d')]);
    expect(depois[D].regras).toEqual([regraEm(1, 'presencial', 'Consultório'), regraEm(2, 'online', 'Videoconferência')]);
    // consultório que já tem locais: nenhum local novo; a regra sem local vai para o principal ativo do tipo (RN-410a)
    expect(depois[E].locais.map((l) => l.nome)).toEqual(['Sala 2', 'Sala 1']);
    expect(depois[E].regras).toEqual([regraEm(4, 'presencial', 'Sala 2')]);
    expect(depois[E].locais[0].id).toBe(sala2);
    // link padrão fora do formato da sala: a Videoconferência nasce sem sala e sem agendamento
    expect(sem(depois[F].locais)).toEqual([videoconferencia(null, true)]);
    expect(depois[F].regras).toEqual([regraEm(5, 'online', 'Videoconferência')]);

    await migrar(); // de novo: nada muda (só tenant sem local e só regra sem local)
    for (const t of [A, B, C, D, E, F]) expect(await retrato(t)).toEqual(depois[t]);
    // a RLS volta a ser FORCE nas duas tabelas
    const { rows } = await owner.query(`select relname, relforcerowsecurity from pg_class where relname in ('locais_atendimento', 'availability_rules') order by relname`);
    expect(rows).toEqual([
      { relname: 'availability_rules', relforcerowsecurity: true },
      { relname: 'locais_atendimento', relforcerowsecurity: true },
    ]);
  });
});

// Plano 25 (spec §9.7 v0.3, CH-D59, CH-D70; Review Focus 2): as três funções SECURITY DEFINER do chat com o dono SEM
// superusuário e NOBYPASSRLS, como em produção — a RLS (FORCE) vale também dentro delas, então a troca de papel para o
// worker e o contexto restaurado são o que as faz funcionar. A custom é achada pelo sufixo (o número muda no §5).
describe('Plano 25: peças SECURITY DEFINER com dono NOBYPASSRLS', () => {
  const ARQUIVO = readdirSync(new URL('../../drizzle/', import.meta.url)).find((f) => f.endsWith('_rls_mensagens.sql'));
  const FUNCOES = ['app_chat_apagar_do_titular', 'app_chat_aviso_nutri_devido', 'app_chat_soltar_anexo'];
  const NUTRI = '00000000-0000-4000-8000-0000000025a1';
  let c: PoolClient;
  let seq = 0;
  beforeAll(async () => {
    c = await app.connect();
  });
  afterAll(async () => {
    await c?.query('rollback').catch(() => undefined);
    c?.release();
  });

  const ctx = async (t: string, role: string, o: { patient?: string; user?: string } = {}) => {
    await c.query('begin');
    await c.query(
      `select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.patient_id', $3, true), set_config('app.user_id', $4, true)`,
      [t, role, o.patient ?? '', o.user ?? ''],
    );
  };
  const fim = () => c.query('commit');
  /** Roda num SAVEPOINT e devolve o erro (ou null): a transação segue para as conferências seguintes. */
  const tenta = async (q: string, params: unknown[] = []) => {
    await c.query('savepoint p25');
    try {
      await c.query(q, params);
      await c.query('release savepoint p25');
      return null;
    } catch (e) {
      await c.query('rollback to savepoint p25');
      return e as { code?: string; message?: string };
    }
  };
  const marcador = async () => (await c.query(`select coalesce(current_setting('app.chat_soltando', true), '') as m`)).rows[0].m as string;
  const contexto = async () =>
    (await c.query(`select current_setting('app.role', true) as r, current_setting('app.patient_id', true) as p, current_setting('app.user_id', true) as u`)).rows[0];

  type Cenario = { t: string; p1: string; p2: string; contas: Record<string, string> };
  async function cenario(fuso = 'America/Sao_Paulo'): Promise<Cenario> {
    const n = ++seq;
    const t = (
      await c.query(`insert into tenants (slug, nome_exibicao, nome_profissional, crn, fuso) values ($1, 'Chat', 'Débora Nutricionista', 'CRN-3 25025', $2) returning id`, [
        `chat-dono-${n}-${randomUUID().slice(0, 6)}`,
        fuso,
      ])
    ).rows[0].id as string;
    await ctx(t, 'worker');
    const novo = async (nome: string) =>
      (await c.query(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, $2, '1990-01-01', 'F', $3) returning id`, [t, nome, `${nome}-${n}@chat.dev`]))
        .rows[0].id as string;
    const p1 = await novo('p1');
    const p2 = await novo('p2');
    await fim();
    await ctx(t, 'nutri', { user: NUTRI });
    for (const p of [p1, p2]) {
      await c.query(`insert into chat_conversas (tenant_id, patient_id, liberada_em, liberada_por, tcle_forma) values ($1, $2, now(), $3, 'aceite_escrito')`, [t, p, NUTRI]);
      await c.query(`insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, texto) values ($1, $2, 'nutri', $3, 'Olá')`, [t, p, NUTRI]);
      await c.query(`insert into chat_leituras (tenant_id, patient_id, lado, lida_ate) values ($1, $2, 'consultorio', now())`, [t, p]);
    }
    await fim();
    return { t, p1, p2, contas: { [p1]: randomUUID(), [p2]: randomUUID() } };
  }
  /** O paciente envia uma foto (processando, com o original dele). */
  const foto = async (S: Cenario, p: string) => {
    await ctx(S.t, 'paciente', { patient: p, user: S.contas[p] });
    const orig = `${S.t}/chat_anexo_original/${randomUUID()}.jpg`;
    await c.query(`insert into stored_files (tenant_id, patient_id, tipo, caminho, bytes, mime) values ($1, $2, 'chat_anexo_original', $3, 10, 'image/jpeg')`, [S.t, p, orig]);
    const id = (
      await c.query(
        `insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, anexo_status, anexo_tipo, anexo_original_path) values ($1, $2, 'paciente', $3, 'processando', 'imagem', $4) returning id`,
        [S.t, p, S.contas[p], orig],
      )
    ).rows[0].id as string;
    await fim();
    return { id, orig };
  };
  /** O worker conclui a conversão: processando → pronto com o chat_anexo do mesmo paciente. */
  const concluir = async (S: Cenario, p: string, id: string) => {
    await ctx(S.t, 'worker');
    const path = `${S.t}/chat_anexo/${randomUUID()}.jpg`;
    await c.query(`insert into stored_files (tenant_id, patient_id, tipo, caminho, bytes, mime) values ($1, $2, 'chat_anexo', $3, 10, 'image/jpeg')`, [S.t, p, path]);
    await c.query(`update chat_mensagens set anexo_status = 'pronto', anexo_path = $2, updated_at = now() where id = $1`, [id, path]);
    await fim();
    return path;
  };
  const mensagem = async (id: string) =>
    (await c.query(`select anexo_status, anexo_path, anexo_original_path from chat_mensagens where id = $1`, [id])).rows[0] as Record<string, unknown>;
  const contarDoTitular = async (t: string, p: string) => {
    await ctx(t, 'worker');
    const r: Record<string, number> = {};
    for (const tabela of ['chat_conversas', 'chat_mensagens', 'chat_leituras']) {
      r[tabela] = Number((await c.query(`select count(*)::int as n from ${tabela} where patient_id = $1`, [p])).rows[0].n);
    }
    await fim();
    return r;
  };

  it('as três estão na custom, são SECURITY DEFINER do dono sem superusuário, com search_path fixo, e o PUBLIC não executa', async () => {
    expect(ARQUIVO).toBeDefined();
    const sqlDaCustom = readFileSync(new URL(`../../drizzle/${ARQUIVO}`, import.meta.url), 'utf8');
    // as funções da custom: só as três são SECURITY DEFINER (as dos gatilhos, T1b, rodam com quem grava)
    const definidas = [...sqlDaCustom.matchAll(/CREATE OR REPLACE FUNCTION (\w+)\(/g)].map((m) => m[1]);
    const definer = await owner.query(`select proname as nome from pg_proc where proname = any($1) and prosecdef order by 1`, [definidas]);
    expect(definer.rows.map((r) => r.nome)).toEqual(FUNCOES);
    expect(definidas).toEqual(expect.arrayContaining(FUNCOES));
    const { rows } = await owner.query(
      `select p.proname as nome, p.prosecdef as definer, pg_get_userbyid(p.proowner) as dono, p.proconfig as config,
              exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as publico,
              has_function_privilege('nutri_app', p.oid, 'EXECUTE') as app
         from pg_proc p where p.proname = any($1) order by 1`,
      [FUNCOES],
    );
    expect(rows).toEqual(FUNCOES.map((nome) => ({ nome, definer: true, dono: 'nutri_owner', config: ['search_path=public, pg_temp'], publico: false, app: true })));
  });

  it('app_chat_aviso_nutri_devido: cria a linha (aviso ligado), marca a janela de 2 h, respeita o horário e o aviso desligado; contexto restaurado', async () => {
    const S = await cenario();
    const conta = S.contas[S.p1];
    await ctx(S.t, 'paciente', { patient: S.p1, user: conta });
    const r1 = await c.query('select app_chat_aviso_nutri_devido(true) as devido');
    expect(r1.rows).toEqual([{ devido: true }]); // só o booleano: nenhuma coluna da tabela volta
    expect(await contexto()).toEqual({ r: 'paciente', p: S.p1, u: conta });
    expect((await c.query('select app_chat_aviso_nutri_devido(true) as devido')).rows[0].devido).toBe(false); // menos de 2 h
    expect(await contexto()).toEqual({ r: 'paciente', p: S.p1, u: conta });
    // a sessão de paciente não lê a linha que a função criou (staff_only, CH-D70)
    expect((await c.query('select 1 from chat_avisos_nutri')).rowCount).toBe(0);
    await fim();
    await ctx(S.t, 'nutri', { user: NUTRI });
    const linha = (await c.query('select aviso_email, aviso_nutri_em from chat_avisos_nutri where tenant_id = $1', [S.t])).rows;
    expect(linha).toHaveLength(1);
    expect(linha[0].aviso_email).toBe(true);
    expect(linha[0].aviso_nutri_em).not.toBeNull();
    await c.query(`update chat_avisos_nutri set aviso_nutri_em = now() - interval '3 hours' where tenant_id = $1`, [S.t]);
    await fim();
    await ctx(S.t, 'paciente', { patient: S.p2, user: S.contas[S.p2] });
    expect((await c.query('select app_chat_aviso_nutri_devido(false) as devido')).rows[0].devido).toBe(false); // fora do horário
    expect((await c.query('select app_chat_aviso_nutri_devido(null) as devido')).rows[0].devido).toBe(false);
    await fim();
    await ctx(S.t, 'nutri', { user: NUTRI });
    await c.query(`update chat_avisos_nutri set aviso_email = false where tenant_id = $1`, [S.t]);
    await fim();
    await ctx(S.t, 'paciente', { patient: S.p2, user: S.contas[S.p2] });
    expect((await c.query('select app_chat_aviso_nutri_devido(true) as devido')).rows[0].devido).toBe(false); // aviso desligado
    expect(await contexto()).toEqual({ r: 'paciente', p: S.p2, u: S.contas[S.p2] });
    await fim();
    await ctx(S.t, 'nutri', { user: NUTRI });
    await c.query(`update chat_avisos_nutri set aviso_email = true where tenant_id = $1`, [S.t]);
    await fim();
    await ctx(S.t, 'paciente', { patient: S.p2, user: S.contas[S.p2] });
    expect((await c.query('select app_chat_aviso_nutri_devido(true) as devido')).rows[0].devido).toBe(true); // passou das 2 h
    await fim();
  });

  it('app_chat_aviso_nutri_devido recusa (42501) nas sessões nutri, publico, worker e de paciente sem conta, sem tocar a marca', async () => {
    const S = await cenario();
    const marca = async () => {
      await ctx(S.t, 'worker');
      const r = (await c.query('select aviso_nutri_em from chat_avisos_nutri where tenant_id = $1', [S.t])).rows;
      await fim();
      return r;
    };
    for (const [role, o] of [
      ['nutri', { user: NUTRI }],
      ['publico', {}],
      ['worker', {}],
      ['paciente', { patient: S.p1 }],
    ] as const) {
      await ctx(S.t, role, o);
      const e = await tenta('select app_chat_aviso_nutri_devido(true)');
      expect(e?.code, role).toBe('42501');
      expect(await contexto(), role).toMatchObject({ r: role });
      await fim();
    }
    expect(await marca()).toEqual([]); // nem a linha nasceu
  });

  it('app_chat_soltar_anexo: só no worker, só o ponteiro atual; o original fora de processando; o anexo só sem original (CH-D59) e com o titular na anonimização; marcador sempre zerado', async () => {
    const S = await cenario();
    const m = await foto(S, S.p1);
    await ctx(S.t, 'nutri', { user: NUTRI });
    expect((await tenta('select app_chat_soltar_anexo($1, $2)', [m.id, m.orig]))?.code).toBe('42501'); // fora do worker
    await fim();
    await ctx(S.t, 'worker');
    expect((await tenta('select app_chat_soltar_anexo($1, $2)', [m.id, m.orig]))?.code).toBe('42501'); // em processando
    expect(await marcador()).toBe(''); // também depois de um erro capturado num SAVEPOINT
    expect((await tenta('select app_chat_soltar_anexo($1, $2)', [m.id, `${S.t}/chat_anexo_original/outro.jpg`]))?.code).toBe('42501'); // outro caminho
    expect((await tenta('select app_chat_soltar_anexo($1, null)', [m.id]))?.code).toBe('42501');
    await fim();
    const path = await concluir(S, S.p1, m.id);
    await ctx(S.t, 'worker');
    const e = await tenta('select app_chat_soltar_anexo($1, $2)', [m.id, path]); // CH-D59: ainda tem o original
    expect(e?.code).toBe('42501');
    expect(e?.message).toMatch(/solte antes o original/);
    await c.query('select app_chat_soltar_anexo($1, $2)', [m.id, m.orig]); // conversão concluída: o original sai
    expect(await marcador()).toBe('');
    expect(await mensagem(m.id)).toEqual({ anexo_status: 'pronto', anexo_path: path, anexo_original_path: null });
    expect((await tenta('select app_chat_soltar_anexo($1, $2)', [m.id, path]))?.code).toBe('42501'); // titular ativo
    expect(await marcador()).toBe('');
    await fim();

    // falhou: o original sai
    const f = await foto(S, S.p1);
    await ctx(S.t, 'worker');
    await c.query(`update chat_mensagens set anexo_status = 'falhou' where id = $1`, [f.id]);
    await c.query('select app_chat_soltar_anexo($1, $2)', [f.id, f.orig]);
    expect(await mensagem(f.id)).toEqual({ anexo_status: 'falhou', anexo_path: null, anexo_original_path: null });
    // anonimização: titular bloqueado com o prazo vencido — o anexo sai e a mensagem fica `removido`
    await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01' where id = $1`, [S.p1]);
    await c.query('select app_chat_soltar_anexo($1, $2)', [m.id, path]);
    expect(await marcador()).toBe('');
    expect(await mensagem(m.id)).toEqual({ anexo_status: 'removido', anexo_path: null, anexo_original_path: null });
    expect(await contexto()).toMatchObject({ r: 'worker' });
    await fim();
    // de outro consultório: a mensagem não existe para o worker deste
    const T = await cenario();
    const g = await foto(S, S.p2);
    await ctx(T.t, 'worker');
    expect((await tenta('select app_chat_soltar_anexo($1, $2)', [g.id, g.orig]))?.code).toBe('42501');
    await fim();
  });

  it('app_chat_apagar_do_titular: só no worker; recusa ativo, prazo no futuro e anexo apontado; apaga o bloqueado vencido e o já anonimizado, só no tenant da sessão', async () => {
    const S = await cenario();
    const O = await cenario(); // outro consultório, que não pode ser tocado
    await ctx(S.t, 'nutri', { user: NUTRI });
    expect((await tenta('select app_chat_apagar_do_titular($1)', [S.p1]))?.code).toBe('42501');
    await fim();
    await ctx(S.t, 'worker');
    expect((await tenta('select app_chat_apagar_do_titular($1)', [S.p1]))?.code).toBe('42501'); // ativo
    await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = $1`, [S.p1]);
    expect((await tenta('select app_chat_apagar_do_titular($1)', [S.p1]))?.code).toBe('42501'); // prazo no futuro
    expect((await tenta('select app_chat_apagar_do_titular($1)', [O.p1]))?.code).toBe('42501'); // de outro tenant
    await c.query(`update patients set anonimizar_apos = '2026-01-01' where id = $1`, [S.p1]);
    await c.query('select app_chat_apagar_do_titular($1)', [S.p1]);
    await fim();
    expect(await contarDoTitular(S.t, S.p1)).toEqual({ chat_conversas: 0, chat_mensagens: 0, chat_leituras: 0 });
    expect(await contarDoTitular(S.t, S.p2)).toEqual({ chat_conversas: 1, chat_mensagens: 1, chat_leituras: 1 });
    expect(await contarDoTitular(O.t, O.p1)).toEqual({ chat_conversas: 1, chat_mensagens: 1, chat_leituras: 1 });

    // anexo ainda apontado → recusa; depois de soltar, apaga (titular já anonimizado: a rede de limpeza, RN-466)
    const m = await foto(S, S.p2);
    const path = await concluir(S, S.p2, m.id);
    await ctx(S.t, 'worker');
    await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01', anonimizado_em = now() where id = $1`, [S.p2]);
    expect((await tenta('select app_chat_apagar_do_titular($1)', [S.p2]))?.code).toBe('42501');
    await c.query('select app_chat_soltar_anexo($1, $2)', [m.id, m.orig]);
    await c.query('select app_chat_soltar_anexo($1, $2)', [m.id, path]);
    await c.query('select app_chat_apagar_do_titular($1)', [S.p2]);
    await fim();
    expect(await contarDoTitular(S.t, S.p2)).toEqual({ chat_conversas: 0, chat_mensagens: 0, chat_leituras: 0 });
    // a trilha das exclusões (gatilho de auditoria) sob a RLS forçada
    await ctx(S.t, 'worker');
    const log = await c.query(`select entidade, count(*)::int as n from audit_log where patient_id = $1 and acao = 'excluir' group by 1 order by 1`, [S.p1]);
    expect(log.rows).toEqual([
      { entidade: 'chat', n: 1 },
      { entidade: 'chat_conversa', n: 1 },
    ]);
    await fim();
  });

  it('app_chat_apagar_do_titular trava as mensagens e recusa anexo em processamento, mesmo sem caminho (falha fechada)', async () => {
    const S = await cenario();
    await ctx(S.t, 'nutri', { user: NUTRI });
    // PDF da nutricionista em processamento: nenhum caminho ainda (o job o gravaria entre a conferência e o DELETE)
    await c.query(`insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, anexo_status, anexo_tipo, anexo_nome) values ($1, $2, 'nutri', $3, 'processando', 'pdf', 'plano.pdf')`, [
      S.t,
      S.p1,
      NUTRI,
    ]);
    await fim();
    await ctx(S.t, 'worker');
    await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01' where id = $1`, [S.p1]);
    const e = await tenta('select app_chat_apagar_do_titular($1)', [S.p1]);
    expect(e?.code).toBe('42501');
    expect(e?.message).toMatch(/ainda há anexo apontado ou em processamento/);
    await fim();
    expect(await contarDoTitular(S.t, S.p1)).toEqual({ chat_conversas: 1, chat_mensagens: 2, chat_leituras: 1 });
  });

  // O relógio do Postgres não é falsificável aqui. Para cada fuso, "hoje" é lido no próprio banco e a regra é provada nos dois
  // lados: anonimizar_apos = hoje no fuso ainda não venceu (recusa) e = ontem no fuso já venceu (aceita). Uma versão que use
  // outro "hoje" (current_date, ou America/Sao_Paulo fixo) erra um dos dois lados sempre que o dia dela difere do dia do fuso
  // — e, em qualquer hora, UTC-12 ou UTC+14 tem o dia diferente do de UTC e do de São Paulo (conferido no fim).
  const FUSOS = ['Etc/GMT+12', 'Etc/GMT-14', 'America/Sao_Paulo'];
  const diasNoFuso = async (fuso: string) =>
    (await owner.query(`select (now() at time zone $1)::date::text as hoje, ((now() at time zone $1)::date - 1)::text as ontem`, [fuso])).rows[0] as {
      hoje: string;
      ontem: string;
    };
  const fusosComPoder = async () => {
    const dia = async (f: string) => (await diasNoFuso(f)).hoje;
    const [utc, sp] = [await dia('UTC'), await dia('America/Sao_Paulo')];
    const dias = await Promise.all(FUSOS.map(dia));
    expect(dias.some((d) => d !== utc), 'algum fuso com o dia diferente do de UTC').toBe(true);
    expect(dias.some((d) => d !== sp), 'algum fuso com o dia diferente do de São Paulo').toBe(true);
  };

  it('app_chat_apagar_do_titular compara anonimizar_apos com o "hoje" do fuso do consultório (nem current_date, nem São Paulo fixo)', async () => {
    for (const fuso of FUSOS) {
      const S = await cenario(fuso);
      const { hoje, ontem } = await diasNoFuso(fuso);
      await ctx(S.t, 'worker');
      await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = $2 where id = $1`, [S.p1, hoje]);
      await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = $2 where id = $1`, [S.p2, ontem]);
      const e = await tenta('select app_chat_apagar_do_titular($1)', [S.p1]);
      expect(e?.code, fuso).toBe('42501');
      expect(e?.message, fuso).toMatch(/o titular não está na anonimização/);
      await c.query('select app_chat_apagar_do_titular($1)', [S.p2]);
      await fim();
      expect(await contarDoTitular(S.t, S.p1), fuso).toEqual({ chat_conversas: 1, chat_mensagens: 1, chat_leituras: 1 });
      expect(await contarDoTitular(S.t, S.p2), fuso).toEqual({ chat_conversas: 0, chat_mensagens: 0, chat_leituras: 0 });
    }
    await fusosComPoder();
  });

  it('app_chat_soltar_anexo usa o mesmo "hoje" do fuso do consultório para o prazo vencido', async () => {
    for (const fuso of FUSOS) {
      const S = await cenario(fuso);
      const { hoje, ontem } = await diasNoFuso(fuso);
      const m = await foto(S, S.p1);
      const path = await concluir(S, S.p1, m.id);
      await ctx(S.t, 'worker');
      await c.query('select app_chat_soltar_anexo($1, $2)', [m.id, m.orig]);
      await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = $2 where id = $1`, [S.p1, hoje]);
      const e = await tenta('select app_chat_soltar_anexo($1, $2)', [m.id, path]);
      expect(e?.code, fuso).toBe('42501');
      expect(e?.message, fuso).toMatch(/o anexo só sai com o titular na anonimização/);
      await c.query(`update patients set anonimizar_apos = $2 where id = $1`, [S.p1, ontem]);
      await c.query('select app_chat_soltar_anexo($1, $2)', [m.id, path]);
      expect(await mensagem(m.id), fuso).toEqual({ anexo_status: 'removido', anexo_path: null, anexo_original_path: null });
      await fim();
    }
    await fusosComPoder();
  });
});

/**
 * Plano 26 (RN-510, RE-D27, RE-D56, RE-D62, RE-D71): as peças SECURITY DEFINER da recepção, com o dono NOBYPASSRLS como em
 * produção. Cada uma aceita só `nutri` e `recepcao` com tenant, troca para `worker` sem paciente, filtra pelo tenant da sessão
 * (e pelo paciente visível), devolve só o selo, a previsão ou o booleano e restaura o contexto do chamador.
 */
describe('Plano 26: peças SECURITY DEFINER da recepção com dono NOBYPASSRLS', () => {
  type Ctx = { role: string; patient?: string; user?: string };
  type Row = Record<string, unknown>;
  const NUTRI: Ctx = { role: 'nutri', user: '00000000-0000-4000-8000-0000000026a1' };
  const RECEPCAO: Ctx = { role: 'recepcao', user: '00000000-0000-4000-8000-0000000026a2' };
  const WORKER: Ctx = { role: 'worker' };
  const PUBLICO: Ctx = { role: 'publico' };
  const contexto = `select current_setting('app.role', true) as role, current_setting('app.patient_id', true) as patient`;
  const em = async <R>(t: string, x: Ctx, fn: (q: (texto: string, params?: unknown[]) => Promise<Row[]>) => Promise<R>): Promise<R> => {
    const c = await app.connect();
    try {
      await c.query('begin');
      await c.query(
        `select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.patient_id', $3, true), set_config('app.user_id', $4, true)`,
        [t, x.role, x.patient ?? '', x.user ?? ''],
      );
      const r = await fn(async (texto, params = []) => (await c.query(texto, params)).rows as Row[]);
      await c.query('commit');
      return r;
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  };
  /** A chamada e o contexto logo depois, na mesma transação. */
  const chamar = (t: string, x: Ctx, texto: string, params: unknown[] = []) =>
    em(t, x, async (q) => ({ rows: await q(texto, params), ctx: (await q(contexto))[0] }));
  const novoTenant = async () =>
    (await app.query(`insert into tenants (slug, nome_exibicao) values ($1, 'P26') returning id`, [`p26-${crypto.randomUUID().slice(0, 8)}`])).rows[0].id as string;
  const novoPaciente = (t: string) =>
    em(t, WORKER, async (q) => (await q(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, 'Pac', '1990-01-01', 'F', $2) returning id`, [t, `${crypto.randomUUID()}@p26.dev`]))[0].id as string);
  const bloquear = (t: string, p: string) =>
    em(t, WORKER, (q) => q(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = $1`, [p]));
  const anonimizar = (t: string, p: string) => em(t, WORKER, (q) => q(`update patients set status = 'arquivado', anonimizado_em = now() where id = $1`, [p]));
  const arquivar = (t: string, p: string) => em(t, WORKER, (q) => q(`update patients set status = 'arquivado' where id = $1`, [p]));
  /** Consulta às 12h de Brasília do dia (15h UTC: o mesmo dia no fuso do consultório). */
  const consulta = (t: string, p: string, dia: string, status = 'agendada') =>
    em(t, NUTRI, async (q) =>
      (
        await q(
          `insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem, status) values ($1, $2, $3::timestamptz, $3::timestamptz + interval '1 hour', 'presencial', 'nutri', $4) returning id`,
          [t, p, `${dia}T15:00:00Z`, status],
        )
      )[0].id as string,
    );
  const atendimento = (t: string, p: string, data: string, o: { consulta?: string; previsto?: string | null } = {}) =>
    em(t, NUTRI, (q) =>
      q(`insert into consultations (tenant_id, patient_id, data, appointment_id, retorno_previsto_em) values ($1, $2, $3, $4, $5)`, [t, p, data, o.consulta ?? null, o.previsto ?? null]),
    );
  const negadoPorPeriodo = (e: unknown) => (e as { code?: string }).code === '22023' && /13 meses/.test(String((e as Error).message));

  it('as funções são SECURITY DEFINER do migrator, com search_path fixo, sem EXECUTE para PUBLIC, com EXECUTE para o app, e devolvem só o selo, a previsão ou o booleano', async () => {
    const { rows } = await owner.query(
      `select p.proname, pg_get_userbyid(p.proowner) as dono, p.prosecdef, array_to_string(p.proconfig, ',') as config,
              pg_get_function_result(p.oid) as resultado,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as publico,
              has_function_privilege('nutri_app_role', p.oid, 'EXECUTE') as app
         from pg_proc p where p.proname = any($1) order by p.proname`,
      [['app_retorno_das_consultas', 'app_previsoes_de_retorno', 'app_consulta_tem_atendimento', 'app_cpf_em_uso']],
    );
    expect(rows).toEqual([
      { proname: 'app_consulta_tem_atendimento', resultado: 'boolean' },
      { proname: 'app_cpf_em_uso', resultado: 'boolean' },
      { proname: 'app_previsoes_de_retorno', resultado: 'TABLE(patient_id uuid, previsto_em date)' },
      { proname: 'app_retorno_das_consultas', resultado: 'TABLE(appointment_id uuid, retorno boolean)' },
    ].map((r) => ({ ...r, dono: 'nutri_owner', prosecdef: true, config: 'search_path=public, pg_temp', publico: false, app: true })));
  });

  it('app_retorno_das_consultas (RN-510, RN-416): só (appointment_id, retorno) das consultas de pacientes visíveis do tenant no período; recusa período > 13 meses; vazio para paciente, publico e worker; o contexto volta', async () => {
    const t = await novoTenant();
    const outro = await novoTenant();
    const [A, B, C, D, E, BL, AN] = [await novoPaciente(t), await novoPaciente(t), await novoPaciente(t), await novoPaciente(t), await novoPaciente(t), await novoPaciente(t), await novoPaciente(t)];
    await consulta(t, A, '2026-01-05', 'realizada'); // fora do período: só conta como antes
    const a2 = await consulta(t, A, '2026-02-10'); // retorno: realizada antes
    await consulta(t, A, '2026-03-02'); // fora do período
    await atendimento(t, B, '2026-01-20');
    const b1 = await consulta(t, B, '2026-02-12'); // retorno: atendimento em dia anterior
    const c1 = await consulta(t, C, '2026-02-03', 'faltou');
    const c2 = await consulta(t, C, '2026-02-20'); // primeira: a anterior faltou
    const d1 = await consulta(t, D, '2026-02-14');
    await atendimento(t, D, '2026-02-14', { consulta: d1 }); // atendimento no mesmo dia não faz retorno
    const e1 = await consulta(t, E, '2026-02-05');
    await arquivar(t, E); // arquivado continua visível
    await consulta(t, BL, '2026-02-06');
    await bloquear(t, BL);
    await consulta(t, AN, '2026-02-07');
    await anonimizar(t, AN);
    const O = await novoPaciente(outro);
    await consulta(outro, O, '2026-02-08');

    const esperado = [
      { appointment_id: c1, retorno: false },
      { appointment_id: e1, retorno: false },
      { appointment_id: a2, retorno: true },
      { appointment_id: b1, retorno: true },
      { appointment_id: d1, retorno: false },
      { appointment_id: c2, retorno: false },
    ];
    for (const x of [RECEPCAO, NUTRI]) {
      const r = await chamar(t, x, `select * from app_retorno_das_consultas('2026-02-01', '2026-02-28')`);
      expect(r.rows, x.role).toEqual(esperado);
      expect(r.ctx).toEqual({ role: x.role, patient: '' });
    }
    for (const x of [{ role: 'paciente', patient: A }, PUBLICO, WORKER]) {
      const r = await chamar(t, x, `select * from app_retorno_das_consultas('2026-02-01', '2026-02-28')`);
      expect(r.rows, x.role).toEqual([]);
      expect(r.ctx).toEqual({ role: x.role, patient: x.patient ?? '' });
    }
    // 13 meses: o último dia antes de completar passa; o dia em que completa, e o fim antes do início, não
    await expect(chamar(t, RECEPCAO, `select * from app_retorno_das_consultas('2026-01-01', '2027-01-31')`)).resolves.toBeDefined();
    await expect(chamar(t, RECEPCAO, `select * from app_retorno_das_consultas('2026-01-01', '2027-02-01')`)).rejects.toSatisfy(negadoPorPeriodo);
    await expect(chamar(t, RECEPCAO, `select * from app_retorno_das_consultas('2026-02-28', '2026-02-01')`)).rejects.toSatisfy(negadoPorPeriodo);
  });

  it('app_previsoes_de_retorno (RN-510, RN-430): só (patient_id, previsto_em) do último atendimento com previsão, de pacientes visíveis do tenant, no período; recusa período > 13 meses; vazio fora da equipe; o contexto volta', async () => {
    const t = await novoTenant();
    const outro = await novoTenant();
    const [A, B, C, BL, AN] = [await novoPaciente(t), await novoPaciente(t), await novoPaciente(t), await novoPaciente(t), await novoPaciente(t)];
    await atendimento(t, A, '2026-01-05', { previsto: '2026-04-10' });
    await atendimento(t, A, '2026-01-25', { previsto: '2026-04-20' }); // a última vale
    await atendimento(t, B, '2026-01-05', { previsto: '2026-04-05' });
    await atendimento(t, B, '2026-01-25', { previsto: '2026-05-15' }); // a última, fora do período
    await atendimento(t, C, '2026-01-05', { previsto: '2026-04-12' });
    await atendimento(t, C, '2026-02-01'); // sem previsão: vale a do último atendimento com previsão
    await atendimento(t, BL, '2026-01-05', { previsto: '2026-04-15' });
    await bloquear(t, BL);
    await atendimento(t, AN, '2026-01-05', { previsto: '2026-04-16' });
    await anonimizar(t, AN);
    const O = await novoPaciente(outro);
    await atendimento(outro, O, '2026-01-05', { previsto: '2026-04-17' });

    const ler = (x: Ctx, de = '2026-04-01', ate = '2026-04-30') =>
      em(t, x, async (q) => ({
        rows: await q(`select patient_id, previsto_em::text as previsto_em from app_previsoes_de_retorno($1, $2)`, [de, ate]),
        colunas: Object.keys((await q(`select * from app_previsoes_de_retorno($1, $2)`, [de, ate]))[0] ?? {}),
        ctx: (await q(contexto))[0],
      }));
    for (const x of [RECEPCAO, NUTRI]) {
      const r = await ler(x);
      expect(r.rows, x.role).toEqual([
        { patient_id: C, previsto_em: '2026-04-12' },
        { patient_id: A, previsto_em: '2026-04-20' },
      ]);
      expect(r.colunas).toEqual(['patient_id', 'previsto_em']);
      expect(r.ctx).toEqual({ role: x.role, patient: '' });
    }
    for (const x of [{ role: 'paciente', patient: A }, PUBLICO, WORKER]) {
      const r = await ler(x);
      expect(r.rows, x.role).toEqual([]);
      expect(r.ctx).toEqual({ role: x.role, patient: x.patient ?? '' });
    }
    await expect(ler(RECEPCAO, '2026-04-01', '2027-05-01')).rejects.toSatisfy(negadoPorPeriodo);
  });

  it('app_consulta_tem_atendimento (RE-D62): true/false só para consulta do tenant com paciente visível; nulo para outro tenant, paciente escondido e outro papel; o contexto volta', async () => {
    const t = await novoTenant();
    const outro = await novoTenant();
    const [P, BL] = [await novoPaciente(t), await novoPaciente(t)];
    const com = await consulta(t, P, '2026-02-10');
    await atendimento(t, P, '2026-02-10', { consulta: com });
    const sem = await consulta(t, P, '2026-02-11');
    const doBloqueado = await consulta(t, BL, '2026-02-12');
    await atendimento(t, BL, '2026-02-12', { consulta: doBloqueado });
    await bloquear(t, BL);
    const O = await novoPaciente(outro);
    const deOutro = await consulta(outro, O, '2026-02-13');
    await atendimento(outro, O, '2026-02-13', { consulta: deOutro });

    const ler = async (x: Ctx, id: string | null) => {
      const r = await chamar(t, x, 'select app_consulta_tem_atendimento($1) as tem', [id]);
      expect(r.ctx).toEqual({ role: x.role, patient: x.patient ?? '' });
      return r.rows[0].tem;
    };
    for (const x of [RECEPCAO, NUTRI]) {
      expect(await ler(x, com), x.role).toBe(true);
      expect(await ler(x, sem), x.role).toBe(false);
      expect(await ler(x, doBloqueado), x.role).toBeNull();
      expect(await ler(x, deOutro), x.role).toBeNull();
      expect(await ler(x, crypto.randomUUID()), x.role).toBeNull();
      expect(await ler(x, null), x.role).toBeNull();
    }
    for (const x of [{ role: 'paciente', patient: P }, PUBLICO, WORKER]) expect(await ler(x, com), x.role).toBeNull();
  });

  it('app_cpf_em_uso (RE-D71): só sim/não — o CPF em outro cadastro do tenant, de qualquer paciente (bloqueado também), sem o próprio; nada de outro tenant; nulo fora da equipe; o contexto volta', async () => {
    const t = await novoTenant();
    const outro = await novoTenant();
    const [X, Y, NOVO] = [await novoPaciente(t), await novoPaciente(t), await novoPaciente(t)];
    const Z = await novoPaciente(outro);
    const cadastro = (tt: string, p: string, cpf: string) => em(tt, NUTRI, (q) => q(`insert into patient_cadastro (tenant_id, patient_id, cpf) values ($1, $2, $3)`, [tt, p, cpf]));
    await cadastro(t, X, '52998224725');
    await cadastro(t, Y, '11144477735');
    await bloquear(t, Y);
    await cadastro(outro, Z, '39053344705');

    const ler = async (x: Ctx, cpf: string | null, paciente: string | null) => {
      const r = await chamar(t, x, 'select app_cpf_em_uso($1, $2) as em_uso', [cpf, paciente]);
      expect(Object.keys(r.rows[0])).toEqual(['em_uso']);
      expect(r.ctx).toEqual({ role: x.role, patient: x.patient ?? '' });
      return r.rows[0].em_uso;
    };
    for (const x of [RECEPCAO, NUTRI]) {
      expect(await ler(x, '52998224725', X), x.role).toBe(false); // o próprio cadastro não é repetição
      expect(await ler(x, '52998224725', NOVO), x.role).toBe(true);
      expect(await ler(x, '52998224725', null), x.role).toBe(true);
      expect(await ler(x, '11144477735', NOVO), x.role).toBe(true); // do bloqueado: a recepção não o vê pela RLS, a função sim
      expect(await ler(x, '39053344705', NOVO), x.role).toBe(false); // de outro consultório
      expect(await ler(x, '00000000191', NOVO), x.role).toBe(false);
      expect(await ler(x, null, NOVO), x.role).toBeNull();
    }
    for (const x of [{ role: 'paciente', patient: X }, PUBLICO, WORKER]) expect(await ler(x, '52998224725', NOVO), x.role).toBeNull();
    // controle: pela RLS da recepção, o cadastro do bloqueado não aparece (por isso a função)
    expect(await em(t, RECEPCAO, (q) => q(`select 1 from patient_cadastro where cpf = '11144477735'`))).toEqual([]);
  });
});


// Plano 28 (spec §9.3, SP-D57, SP-D76; T4c): as três funções da custom rls_site_opinioes trocam o papel para `worker` e
// passam pela RLS FORCE; só aqui (dono NOBYPASSRLS, como em produção) uma troca de contexto errada ou um filtro de tenant
// esquecido aparece — com o dono superusuário de src/modules/site/banco.test.ts, a função leria tudo sem a troca. A custom é
// achada pelo sufixo (o §5 de sessoes-paralelas.md renumera). Sem o Plano 26 na base, a sessão `recepcao` não existe: no
// rebase, os testes dela entram aqui (runbook docs/operacao/site-opinioes.md).
describe('Plano 28: peças SECURITY DEFINER com dono NOBYPASSRLS', () => {
  const ARQUIVO = readdirSync(new URL('../../drizzle/', import.meta.url)).find((f) => f.endsWith('_rls_site_opinioes.sql'));
  const CUSTOM = readFileSync(new URL(`../../drizzle/${ARQUIVO}`, import.meta.url), 'utf8');
  const DEFINER = ['app_opinioes_config', 'app_opinioes_publicadas', 'app_opinioes_resumo'];
  type Ctx = { role: string; patient?: string; user?: string };
  type Row = Record<string, unknown>;
  type Q = (texto: string, params?: unknown[]) => Promise<Row[]>;
  const NUTRI: Ctx = { role: 'nutri', user: '00000000-0000-4000-8000-0000000028a1' };
  const WORKER: Ctx = { role: 'worker' };
  const PUBLICO: Ctx = { role: 'publico' };
  /** Contexto vazio com o tenant (migrations, semente do teste): o gatilho opinioes_regras deixa gravar as datas e a moderação. */
  const SEMENTE: Ctx = { role: '' };
  const VERSAO = 'opiniao-publicar-1.0';

  /** Uma transação no login do app com o contexto de `withTenant`. */
  const em = async <R>(t: string, x: Ctx, fn: (q: Q) => Promise<R>): Promise<R> => {
    const c = await app.connect();
    try {
      await c.query('begin');
      await c.query(
        `select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.patient_id', $3, true), set_config('app.user_id', $4, true)`,
        [t, x.role, x.patient ?? '', x.user ?? ''],
      );
      const r = await fn(async (texto, params = []) => (await c.query(texto, params)).rows as Row[]);
      await c.query('commit');
      return r;
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  };
  const contexto = `select current_setting('app.role', true) as role, current_setting('app.patient_id', true) as patient`;
  /** Chama a função e devolve as linhas e o contexto logo depois (tem que ser o de antes, §9.3). */
  const chamar = (t: string, x: Ctx, texto: string) => em(t, x, async (q) => ({ rows: await q(texto), ctx: (await q(contexto))[0] }));
  const config = (t: string, x: Ctx) => chamar(t, x, 'select * from app_opinioes_config()');
  /** `mes::text`: o Pool cru converte `date` em meia-noite local, e o teste dependeria do fuso da máquina. */
  const publicadas = (t: string, x: Ctx, limite = 6) =>
    chamar(t, x, `select nota, comentario, nome_no_site, mes::text as mes, resposta from app_opinioes_publicadas(${limite})`);
  const resumo = (t: string, x: Ctx) => chamar(t, x, 'select media::text as media, total from app_opinioes_resumo()');

  const novoTenant = async (o: { crn?: string | null; nome?: string | null } = {}) =>
    (
      await app.query(`insert into tenants (slug, nome_exibicao, crn, nome_profissional) values ($1, 'P28', $2, $3) returning id`, [
        `p28-${crypto.randomUUID().slice(0, 8)}`,
        o.crn === undefined ? 'CRN-3 12345' : o.crn,
        o.nome === undefined ? 'Debby Silva' : o.nome,
      ])
    ).rows[0].id as string;
  type Site = { publicado?: boolean; ativas?: boolean; noSite?: boolean };
  const novoSite = (t: string, s: Site = {}) =>
    em(t, NUTRI, (q) =>
      q(
        `insert into site_profissional (tenant_id, publicado_em, opinioes_ativas, opinioes_no_site, opinioes_aviso_lido_em)
         values ($1, case when $2 then now() end, $3, $4, case when $4 then now() end)`,
        [t, s.publicado ?? true, s.ativas ?? true, s.noSite ?? true],
      ),
    );
  type Titular = 'ativo' | 'arquivado' | 'bloqueado' | 'anonimizado' | 'sem_conta';
  const novoTitular = async (t: string, estado: Titular = 'ativo') => {
    const conta =
      estado === 'sem_conta'
        ? null
        : ((await app.query(`insert into "user" (name, email, app_role) values ('Ana Souza', $1, 'paciente') returning id`, [`${crypto.randomUUID()}@p28.dev`])).rows[0].id as string);
    return em(t, WORKER, async (q) => {
      const p = (await q(`insert into patients (tenant_id, nome, data_nascimento, sexo, email, user_id) values ($1, 'Ana Souza', '1990-01-01', 'F', $2, $3) returning id`, [t, `${crypto.randomUUID()}@p28.dev`, conta]))[0].id as string;
      if (estado === 'arquivado') await q(`update patients set status = 'arquivado' where id = $1`, [p]);
      if (estado === 'bloqueado') await q(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = now() + interval '5 years' where id = $1`, [p]);
      if (estado === 'anonimizado') await q(`update patients set anonimizado_em = now() where id = $1`, [p]);
      return p;
    });
  };
  type Op = { nota?: number; situacao?: 'nova' | 'publicada' | 'nao_publicada'; autorizada?: boolean; comentario?: string | null; resposta?: string | null; criada?: string; moderada?: string };
  /** A semente da opinião no contexto vazio (o gatilho deixa as datas e a moderação; como o isolamento, SP-D51). */
  const novaOpiniao = (t: string, p: string, o: Op = {}) => {
    const situacao = o.situacao ?? 'publicada';
    const criada = o.criada ?? new Date(Date.now() - 86_400_000).toISOString();
    const moderada = situacao === 'nova' ? null : (o.moderada ?? criada);
    const autorizada = o.autorizada ?? situacao === 'publicada';
    return em(t, SEMENTE, async (q) =>
      (
        await q(
          `insert into opinioes (tenant_id, patient_id, nota, comentario, nome_no_site, mostrar_como, autorizacao_versao, autorizou_publicar_em,
                                 situacao, moderada_por, moderada_em, resposta, respondida_por, respondida_em, created_at, updated_at)
           values ($1, $2, $3, $4, 'Ana S.', 'iniciais', $5, $6, $7, $8, $9, $10, $11, $12, $13, $13) returning id`,
          [
            t, p, o.nota ?? 5, o.comentario === undefined ? 'Atendimento atencioso.' : o.comentario,
            autorizada ? VERSAO : null, autorizada ? criada : null,
            situacao, moderada ? NUTRI.user : null, moderada,
            o.resposta ?? null, o.resposta ? NUTRI.user : null, o.resposta ? (moderada ?? criada) : null, criada,
          ],
        )
      )[0].id as string,
    );
  };
  /** Consultório com o site publicado mostrando opiniões e um titular com acesso ao portal. */
  const cenario = async (s: Site = {}) => {
    const t = await novoTenant();
    await novoSite(t, s);
    return { t, p: await novoTitular(t) };
  };
  const paciente = (p: string, comConta = true): Ctx => ({ role: 'paciente', patient: p, user: comConta ? crypto.randomUUID() : '' });

  it('as três funções de projeção são SECURITY DEFINER do migrator, com search_path fixo, sem EXECUTE para PUBLIC e com EXECUTE para o app; são as únicas SECURITY DEFINER da custom (app_opiniao_apagar_a_pedido é INVOKER)', async () => {
    const naCustom = [...CUSTOM.matchAll(/CREATE OR REPLACE FUNCTION (\w+)\([^)]*\)[\s\S]*?\$\$/g)].filter((m) => /SECURITY DEFINER/.test(m[0])).map((m) => m[1]);
    expect(naCustom.sort()).toEqual([...DEFINER].sort());
    const { rows } = await owner.query(
      `select p.proname, pg_get_userbyid(p.proowner) as dono, p.prosecdef, array_to_string(p.proconfig, ',') as config,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as publico,
              has_function_privilege('nutri_app_role', p.oid, 'EXECUTE') as app
         from pg_proc p where p.proname = any($1) order by p.proname`,
      [[...DEFINER, 'app_opiniao_apagar_a_pedido']],
    );
    expect(rows.map((r) => r.proname)).toEqual([...DEFINER, 'app_opiniao_apagar_a_pedido'].sort());
    for (const r of rows) {
      expect(r, r.proname).toMatchObject({ dono: 'nutri_owner', prosecdef: r.proname !== 'app_opiniao_apagar_a_pedido', config: 'search_path=public, pg_temp', publico: false, app: true });
    }
  });

  it('SP-D76: com o consultório suspenso, as três devolvem vazio ou falso (o contexto volta)', async () => {
    const { t, p } = await cenario();
    const outros = await Promise.all([1, 2, 3, 4].map(() => novoTitular(t)));
    for (const x of [p, ...outros]) await novaOpiniao(t, x);
    // controle positivo: ativo, as três respondem
    expect((await config(t, paciente(p))).rows).toEqual([{ ativas: true, no_site: true }]);
    expect((await publicadas(t, PUBLICO)).rows).toHaveLength(5);
    expect((await resumo(t, PUBLICO)).rows).toEqual([{ media: '5.0', total: 5 }]);
    await app.query(`update tenants set status = 'suspensa' where id = $1`, [t]);
    const P = paciente(p);
    expect(await config(t, P)).toEqual({ rows: [{ ativas: false, no_site: false }], ctx: { role: 'paciente', patient: p } });
    expect(await publicadas(t, PUBLICO)).toEqual({ rows: [], ctx: { role: 'publico', patient: '' } });
    expect(await resumo(t, PUBLICO)).toEqual({ rows: [{ media: null, total: null }], ctx: { role: 'publico', patient: '' } });
  });

  it('app_opinioes_config: no paciente, (ativas, no_site) do próprio consultório; falso e falso sem linha; no_site falso sem publicar, sem CRN, sem nome profissional ou sem "Mostrar opiniões no site"; (false, false) fora da sessão de paciente; o contexto volta', async () => {
    const casos: [string, () => Promise<string>, { ativas: boolean; no_site: boolean }][] = [
      ['tudo ligado', async () => (await cenario()).t, { ativas: true, no_site: true }],
      ['pedido desligado', async () => (await cenario({ ativas: false })).t, { ativas: false, no_site: true }],
      ['sem linha do site', async () => novoTenant(), { ativas: false, no_site: false }],
      ['site não publicado', async () => (await cenario({ publicado: false })).t, { ativas: true, no_site: false }],
      ['"Mostrar opiniões no site" desligada', async () => (await cenario({ noSite: false })).t, { ativas: true, no_site: false }],
      ['sem CRN', async () => { const t = await novoTenant({ crn: null }); await novoSite(t); return t; }, { ativas: true, no_site: false }],
      ['sem nome profissional', async () => { const t = await novoTenant({ nome: null }); await novoSite(t); return t; }, { ativas: true, no_site: false }],
    ];
    for (const [nome, montar, esperado] of casos) {
      const t = await montar();
      const p = await novoTitular(t);
      expect(await config(t, paciente(p)), nome).toEqual({ rows: [esperado], ctx: { role: 'paciente', patient: p } });
      // a sessão de paciente sem conta lê a mesma configuração (o gatilho é que exige a conta)
      expect((await config(t, paciente(p, false))).rows, `${nome} (sem conta)`).toEqual([esperado]);
    }
    // o consultório de outro não vaza: lê só o do tenant da sessão
    const { t: ligado } = await cenario();
    const vazio = await novoTenant();
    const p = await novoTitular(vazio);
    expect((await config(vazio, paciente(p))).rows).toEqual([{ ativas: false, no_site: false }]);
    for (const x of [NUTRI, PUBLICO, WORKER, SEMENTE]) {
      expect(await config(ligado, x), x.role || 'vazio').toEqual({ rows: [{ ativas: false, no_site: false }], ctx: { role: x.role, patient: '' } });
    }
  });

  it('app_opinioes_publicadas (CS-561, SP-D40): no publico, só as chaves da projeção, só publicada e autorizada de titular com acesso ao portal, na ordem moderada_em desc; o contexto volta', async () => {
    const { t, p } = await cenario();
    const dia = (n: number) => `2026-0${n}-15T12:00:00Z`;
    // publicadas de titulares com acesso: três, moderadas em dias diferentes; uma com resposta
    const [p2, p3] = [await novoTitular(t), await novoTitular(t)];
    await novaOpiniao(t, p, { nota: 5, comentario: 'Primeira.', moderada: dia(1), criada: dia(1) });
    await novaOpiniao(t, p2, { nota: 3, comentario: null, moderada: dia(3), criada: dia(2), resposta: 'Obrigada!' });
    await novaOpiniao(t, p3, { nota: 4, comentario: 'Segunda.', moderada: dia(2), criada: dia(2) });
    // fora: nova autorizada, não publicada (retirada), não publicada autorizada e titulares sem acesso
    await novaOpiniao(t, await novoTitular(t), { situacao: 'nova', autorizada: true });
    await novaOpiniao(t, await novoTitular(t), { situacao: 'nao_publicada', autorizada: false });
    await novaOpiniao(t, await novoTitular(t), { situacao: 'nao_publicada', autorizada: true });
    for (const estado of ['arquivado', 'bloqueado', 'anonimizado', 'sem_conta'] as const) await novaOpiniao(t, await novoTitular(t, estado), { comentario: estado });
    // outro consultório, publicado, com uma publicada: não vaza
    const outro = await cenario();
    await novaOpiniao(outro.t, outro.p, { comentario: 'De outro consultório.' });

    const { rows, ctx } = await publicadas(t, PUBLICO);
    expect(ctx).toEqual({ role: 'publico', patient: '' });
    expect(rows.map((r) => Object.keys(r))).toEqual(Array(3).fill(['nota', 'comentario', 'nome_no_site', 'mes', 'resposta']));
    expect(rows).toEqual([
      { nota: 3, comentario: null, nome_no_site: 'Ana S.', mes: '2026-02-01', resposta: 'Obrigada!' },
      { nota: 4, comentario: 'Segunda.', nome_no_site: 'Ana S.', mes: '2026-02-01', resposta: null },
      { nota: 5, comentario: 'Primeira.', nome_no_site: 'Ana S.', mes: '2026-01-01', resposta: null },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(new RegExp([p, p2, p3, NUTRI.user!].join('|')));

    // vazio fora do publico (o contexto volta)
    for (const x of [paciente(p), NUTRI, WORKER, SEMENTE]) {
      expect(await publicadas(t, x), x.role || 'vazio').toEqual({ rows: [], ctx: { role: x.role, patient: x.patient ?? '' } });
    }
  });

  it('app_opinioes_publicadas: p_limite fora de 1..20 corta; vazio com o site não publicado ou "Mostrar opiniões no site" desligada', async () => {
    const { t, p } = await cenario();
    const titulares = [p, ...(await Promise.all(Array.from({ length: 21 }, () => novoTitular(t))))];
    for (const x of titulares) await novaOpiniao(t, x);
    for (const [limite, n] of [[6, 6], [1, 1], [20, 20], [21, 20], [1000, 20], [0, 1], [-5, 1]] as const) {
      expect((await publicadas(t, PUBLICO, limite)).rows, String(limite)).toHaveLength(n);
    }
    expect((await chamar(t, PUBLICO, 'select * from app_opinioes_publicadas(null)')).rows).toHaveLength(1);
    await em(t, NUTRI, (q) => q(`update site_profissional set opinioes_no_site = false`));
    expect((await publicadas(t, PUBLICO)).rows).toEqual([]);
    await em(t, NUTRI, (q) => q(`update site_profissional set opinioes_no_site = true, publicado_em = null`));
    expect((await publicadas(t, PUBLICO)).rows).toEqual([]);
    const semLinha = await novoTenant();
    expect((await publicadas(semLinha, PUBLICO)).rows).toEqual([]);
  });

  it('app_opinioes_publicadas: o mês é o de created_at no fuso do consultório (31/10 às 23h30 em São Paulo = outubro)', async () => {
    const { t, p } = await cenario();
    await novaOpiniao(t, p, { criada: '2026-11-01T02:30:00Z' }); // 31/10 às 23h30 em São Paulo; em UTC, já novembro
    const sp = (await publicadas(t, PUBLICO)).rows;
    expect(sp[0].mes).toBe('2026-10-01');
    await app.query(`update tenants set fuso = 'UTC' where id = $1`, [t]);
    const utc = (await publicadas(t, PUBLICO)).rows;
    expect(utc[0].mes).toBe('2026-11-01');
  });

  it('app_opinioes_resumo (RN-582): null com 4 notas; média e total com 5; só os últimos 24 meses; todas as notas (publicadas ou não, autorizadas ou não) de titulares com acesso; null fora do publico ou com o site sem opiniões; o contexto volta', async () => {
    const { t, p } = await cenario();
    await novaOpiniao(t, p, { nota: 5 });
    await novaOpiniao(t, await novoTitular(t), { nota: 4, situacao: 'nova', autorizada: false });
    await novaOpiniao(t, await novoTitular(t), { nota: 2, situacao: 'nao_publicada', autorizada: false });
    await novaOpiniao(t, await novoTitular(t), { nota: 4, situacao: 'nova', autorizada: true });
    // fora da conta: titulares sem acesso e opinião de mais de 24 meses
    for (const estado of ['arquivado', 'bloqueado', 'anonimizado', 'sem_conta'] as const) await novaOpiniao(t, await novoTitular(t, estado), { nota: 1 });
    await novaOpiniao(t, await novoTitular(t), { nota: 1, criada: new Date(Date.now() - 2 * 366 * 86_400_000).toISOString() });
    expect(await resumo(t, PUBLICO)).toEqual({ rows: [{ media: null, total: null }], ctx: { role: 'publico', patient: '' } });
    await novaOpiniao(t, await novoTitular(t), { nota: 3, situacao: 'nao_publicada', autorizada: true });
    expect(await resumo(t, PUBLICO)).toEqual({ rows: [{ media: '3.6', total: 5 }], ctx: { role: 'publico', patient: '' } });
    // a borda dos 24 meses: logo dentro conta
    await novaOpiniao(t, await novoTitular(t), { nota: 1, criada: new Date(Date.now() - (2 * 365 - 1) * 86_400_000).toISOString() });
    expect((await resumo(t, PUBLICO)).rows).toEqual([{ media: '3.2', total: 6 }]);
    for (const x of [paciente(p), NUTRI, WORKER, SEMENTE]) {
      expect(await resumo(t, x), x.role || 'vazio').toEqual({ rows: [{ media: null, total: null }], ctx: { role: x.role, patient: x.patient ?? '' } });
    }
    await em(t, NUTRI, (q) => q(`update site_profissional set opinioes_no_site = false`));
    expect((await resumo(t, PUBLICO)).rows).toEqual([{ media: null, total: null }]);
    await em(t, NUTRI, (q) => q(`update site_profissional set opinioes_no_site = true, publicado_em = null`));
    expect((await resumo(t, PUBLICO)).rows).toEqual([{ media: null, total: null }]);
  });

  it('app_opinioes_publicadas e app_opinioes_resumo: sem CRN ou sem nome profissional (nulo ou em branco), vazio e (null, null), como o no_site da app_opinioes_config', async () => {
    const { t, p } = await cenario();
    await novaOpiniao(t, p, { nota: 4 });
    for (let i = 0; i < 4; i++) await novaOpiniao(t, await novoTitular(t), { nota: 4 });
    expect((await publicadas(t, PUBLICO)).rows).toHaveLength(5);
    expect((await resumo(t, PUBLICO)).rows).toEqual([{ media: '4.0', total: 5 }]);
    // em branco: o CHECK tenants_nome_profissional_tamanho pede 5 a 120 caracteres, então seis espaços
    for (const [coluna, valor] of [['crn', null], ['crn', '  '], ['nome_profissional', null], ['nome_profissional', '      ']] as const) {
      await app.query(`update tenants set ${coluna} = $2 where id = $1`, [t, valor]);
      expect((await publicadas(t, PUBLICO)).rows, `${coluna} = ${JSON.stringify(valor)}`).toEqual([]);
      expect((await resumo(t, PUBLICO)).rows, `${coluna} = ${JSON.stringify(valor)}`).toEqual([{ media: null, total: null }]);
      await app.query(`update tenants set crn = 'CRN-3 12345', nome_profissional = 'Debby Silva' where id = $1`, [t]);
    }
    expect((await publicadas(t, PUBLICO)).rows).toHaveLength(5);
  });

  // P28-04, item 23 (decisão provisória da orquestradora de 24/11/2026, até o advogado; LGPD, art. 14): a opinião do titular
  // que a data de nascimento corrigida deixa menor de 18 anos, ou sem data, sai do site e da média sem ser apagada, e volta.
  // data nula só em paciente nascido do agendamento público (CHECK patients_nascimento_e_sexo; o anonimizado já sai): a
  // semente o marca como tal ao anular
  const nascimento = (t: string, p: string, valor: string | null) =>
    em(t, WORKER, (q) =>
      q(`update patients set data_nascimento = $2::date, origem = case when $2::date is null then 'agendamento_publico' else origem end where id = $1`, [p, valor]),
    );
  /** A data de quem faz `anos` hoje no fuso do consultório (a mesma conta do gatilho opinioes_regras). */
  const fezAnosHoje = async (t: string, anos: number) =>
    (await app.query(`select ((now() at time zone fuso)::date - make_interval(years => $2))::date::text as d from tenants where id = $1`, [t, anos])).rows[0].d as string;

  it('item 23: titular que vira menor de 18 (data corrigida) ou fica sem data sai de app_opinioes_publicadas e da contagem e da média de app_opinioes_resumo; com 18 de novo, volta (a opinião não é apagada)', async () => {
    const { t, p } = await cenario();
    await novaOpiniao(t, p, { nota: 1, comentario: 'Do titular que vira menor.' });
    for (let i = 0; i < 5; i++) await novaOpiniao(t, await novoTitular(t), { nota: 5, comentario: `Adulto ${i}.` });
    const comentarios = async () => (await publicadas(t, PUBLICO, 20)).rows.map((r) => r.comentario);
    const todos = async () => {
      expect(await comentarios()).toHaveLength(6);
      expect(await comentarios()).toContain('Do titular que vira menor.');
      expect(await resumo(t, PUBLICO)).toEqual({ rows: [{ media: '4.3', total: 6 }], ctx: { role: 'publico', patient: '' } });
    };
    const semEle = async (motivo: string) => {
      expect(await comentarios(), motivo).toHaveLength(5);
      expect(await comentarios(), motivo).not.toContain('Do titular que vira menor.');
      expect(await resumo(t, PUBLICO), motivo).toEqual({ rows: [{ media: '5.0', total: 5 }], ctx: { role: 'publico', patient: '' } });
    };
    await todos();

    await nascimento(t, p, await fezAnosHoje(t, 17));
    await semEle('17 anos');
    // a opinião continua lá, publicada e autorizada
    const [linha] = await em(t, WORKER, (q) => q(`select situacao, autorizou_publicar_em is not null as autorizada from opinioes where patient_id = $1`, [p]));
    expect(linha).toEqual({ situacao: 'publicada', autorizada: true });

    await nascimento(t, p, await fezAnosHoje(t, 18)); // 18 anos hoje: volta
    await todos();

    await nascimento(t, p, null); // paciente do agendamento público que ganhou conta, sem a data (o envio já exige, RN-574)
    await semEle('sem data de nascimento');
    await nascimento(t, p, '1990-01-01');
    await todos();
  });

  it('item 23: na véspera do aniversário de 18 anos no fuso do consultório (servidor em UTC), a opinião ainda fica fora do site e da média; no dia, entra', async () => {
    // molde de src/modules/site/banco.test.ts: um fuso em que a data local difere da data UTC agora — Pago Pago (UTC-11)
    // de 00h a 10h59 UTC, Kiritimati (UTC+14) depois. A data de nascimento faz 18 anos na data mais adiantada das duas: no
    // fuso da data mais atrasada é a véspera (fora); no da mais adiantada, o dia (dentro).
    const [{ hora }] = (await app.query(`select extract(hour from now() at time zone 'UTC')::int as hora`)).rows;
    const fuso = Number(hora) < 10 ? 'Pacific/Pago_Pago' : 'Pacific/Kiritimati';
    const [{ local, utc }] = (await app.query(`select (now() at time zone $1)::date::text as local, (now() at time zone 'UTC')::date::text as utc`, [fuso])).rows;
    expect(local).not.toBe(utc); // pré-condição do teste
    const [atrasado, adiantado] = local < utc ? [fuso, 'UTC'] : ['UTC', fuso];
    const [{ d }] = (await app.query(`select (greatest($1::date, $2::date) - interval '18 years')::date::text as d`, [local, utc])).rows;

    const { t, p } = await cenario();
    await novaOpiniao(t, p, { nota: 1, comentario: 'Faz 18 amanhã ou hoje.' });
    for (let i = 0; i < 5; i++) await novaOpiniao(t, await novoTitular(t), { nota: 5 });
    await nascimento(t, p, d);

    await app.query(`update tenants set fuso = $2 where id = $1`, [t, atrasado]);
    expect((await publicadas(t, PUBLICO, 20)).rows.map((r) => r.comentario), `véspera em ${atrasado} (${d})`).not.toContain('Faz 18 amanhã ou hoje.');
    expect((await resumo(t, PUBLICO)).rows, `véspera em ${atrasado}`).toEqual([{ media: '5.0', total: 5 }]);

    await app.query(`update tenants set fuso = $2 where id = $1`, [t, adiantado]);
    expect((await publicadas(t, PUBLICO, 20)).rows.map((r) => r.comentario), `dia em ${adiantado} (${d})`).toContain('Faz 18 amanhã ou hoje.');
    expect((await resumo(t, PUBLICO)).rows, `dia em ${adiantado}`).toEqual([{ media: '4.3', total: 6 }]);
  });

  it('propriedade (CS-563): para sementes aleatórias, a média é a de todas as notas válidas arredondada a uma casa, e o total, a contagem', async () => {
    // mulberry32: determinístico por semente (a mensagem do expect leva a semente para reproduzir)
    const gerador = (semente: number) => () => {
      semente = (semente + 0x6d2b79f5) | 0;
      let x = Math.imul(semente ^ (semente >>> 15), 1 | semente);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const SITUACOES = ['nova', 'publicada', 'nao_publicada'] as const;
    const ESTADOS: Titular[] = ['ativo', 'ativo', 'ativo', 'arquivado', 'bloqueado', 'anonimizado', 'sem_conta'];
    for (const semente of Array.from({ length: 6 }, () => Math.floor(Math.random() * 2 ** 31))) {
      const r = gerador(semente);
      const { t } = await cenario();
      const validas: number[] = [];
      const n = 3 + Math.floor(r() * 12);
      for (let i = 0; i < n; i++) {
        const estado = ESTADOS[Math.floor(r() * ESTADOS.length)];
        const nota = 1 + Math.floor(r() * 5);
        const antiga = r() < 0.15;
        const situacao = SITUACOES[Math.floor(r() * SITUACOES.length)];
        const dias = antiga ? 740 + Math.floor(r() * 200) : Math.floor(r() * 700);
        await novaOpiniao(t, await novoTitular(t, estado), { nota, situacao, autorizada: situacao === 'publicada' || r() < 0.5, criada: new Date(Date.now() - dias * 86_400_000).toISOString() });
        if (estado === 'ativo' && !antiga) validas.push(nota);
      }
      const soma = validas.reduce((a, b) => a + b, 0);
      const esperado = validas.length >= 5 ? { media: (Math.round((soma * 10) / validas.length) / 10).toFixed(1), total: validas.length } : { media: null, total: null };
      expect(await resumo(t, PUBLICO), `semente ${semente}`).toEqual({ rows: [esperado], ctx: { role: 'publico', patient: '' } });
    }
  });

  it('T4a-M3 (regra 9): a sessão nutri apaga a site_foto e o ON DELETE SET NULL leva foto_path a nulo, também com o dono sem superusuário (FORCE RLS)', async () => {
    const t = await novoTenant();
    const caminho = `${t}/site_foto/${crypto.randomUUID()}.jpg`;
    await em(t, NUTRI, async (q) => {
      await q(`insert into stored_files (tenant_id, tipo, caminho, bytes, mime) values ($1, 'site_foto', $2, 10, 'image/jpeg')`, [t, caminho]);
      await q(`insert into site_profissional (tenant_id, foto_path) values ($1, $2)`, [t, caminho]);
    });
    expect(await em(t, NUTRI, (q) => q(`delete from stored_files where caminho = $1 returning caminho`, [caminho]))).toEqual([{ caminho }]);
    expect(await em(t, NUTRI, (q) => q(`select foto_path from site_profissional`))).toEqual([{ foto_path: null }]);
    // e então a linha se apaga (site_profissional_sem_apagar_com_foto só recusa com a foto)
    expect(await em(t, NUTRI, (q) => q(`delete from site_profissional returning tenant_id`))).toEqual([{ tenant_id: t }]);
  });
});

describe('Spec 25 v0.5 (CH-D85): app_audit_ler_na_janela com dono NOBYPASSRLS', () => {
  const NUTRI = '00000000-0000-4000-8000-0000000085a1';
  const OUTRA = '00000000-0000-4000-8000-0000000085a2';
  let c: PoolClient;
  beforeAll(async () => {
    c = await app.connect();
  });
  afterAll(async () => {
    await c?.query('rollback').catch(() => undefined);
    c?.release();
  });
  const ctx = async (t: string, role: string, o: { patient?: string; user?: string } = {}) => {
    await c.query('begin');
    await c.query(
      `select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.patient_id', $3, true), set_config('app.user_id', $4, true), set_config('app.ip', '203.0.113.7', true)`,
      [t, role, o.patient ?? '', o.user ?? ''],
    );
  };
  const fim = () => c.query('commit');
  const tenta = async (q: string, params: unknown[] = []) => {
    await c.query('savepoint p85');
    try {
      await c.query(q, params);
      await c.query('release savepoint p85');
      return null;
    } catch (e) {
      await c.query('rollback to savepoint p85');
      return e as { code?: string };
    }
  };
  const contexto = async () =>
    (await c.query(`select current_setting('app.role', true) as r, current_setting('app.patient_id', true) as p, current_setting('app.user_id', true) as u`)).rows[0];
  const ler = (m: string, p: string, janela = 1800) => c.query('select app_audit_ler_na_janela($1, $2, $3, $4)', ['chat', m, p, janela]);
  async function cenario() {
    const t = (
      await c.query(`insert into tenants (slug, nome_exibicao, nome_profissional, crn) values ($1, 'Foto', 'Débora Nutricionista', 'CRN-3 85085') returning id`, [
        `foto-dono-${randomUUID().slice(0, 8)}`,
      ])
    ).rows[0].id as string;
    await ctx(t, 'worker');
    const novo = async (nome: string) =>
      (await c.query(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, $2, '1990-01-01', 'F', $3) returning id`, [t, nome, `${nome}-${randomUUID().slice(0, 6)}@foto.dev`]))
        .rows[0].id as string;
    const p1 = await novo('p1');
    const p2 = await novo('p2');
    await fim();
    return { t, p1, p2, conta1: randomUUID(), m: randomUUID() };
  }
  /** As linhas `ler` da mensagem, lidas pelo worker do tenant. */
  const linhas = async (t: string, m: string) => {
    await ctx(t, 'worker');
    const r = (await c.query(`select actor_user_id as ator, patient_id as p, ip from audit_log where entidade = 'chat' and entidade_id = $1 and acao = 'ler' order by criado_em`, [m])).rows;
    await fim();
    return r;
  };

  it('está na custom 0165, é SECURITY DEFINER do dono sem superusuário, com search_path fixo; o PUBLIC não executa e o app sim', async () => {
    const arquivo = readdirSync(new URL('../../drizzle/', import.meta.url)).find((f) => f.endsWith('_audit_ler_na_janela.sql'));
    expect(arquivo).toBe('0165_audit_ler_na_janela.sql');
    const sqlDaCustom = readFileSync(new URL(`../../drizzle/${arquivo}`, import.meta.url), 'utf8');
    expect([...sqlDaCustom.matchAll(/CREATE OR REPLACE FUNCTION (\w+)\(/g)].map((m) => m[1])).toEqual(['app_audit_ler_na_janela']);
    expect(sqlDaCustom).not.toMatch(/CREATE (TABLE|INDEX|TRIGGER)|ALTER TABLE/i); // expand-only: só a função
    const { rows } = await owner.query(
      `select p.prosecdef as definer, pg_get_userbyid(p.proowner) as dono, p.proconfig as config,
              exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as publico,
              has_function_privilege('nutri_app', p.oid, 'EXECUTE') as app
         from pg_proc p where p.proname = 'app_audit_ler_na_janela'`,
    );
    expect(rows).toEqual([{ definer: true, dono: 'nutri_owner', config: ['search_path=public, pg_temp'], publico: false, app: true }]);
  });

  it('nutri e paciente com conta: a 1ª grava (ator, paciente e IP da sessão), a 2ª na janela não; outro ator grava a sua; depois da janela, de novo; contexto devolvido', async () => {
    const S = await cenario();
    await ctx(S.t, 'nutri', { user: NUTRI });
    await ler(S.m, S.p1);
    await ler(S.m, S.p1);
    expect(await contexto()).toEqual({ r: 'nutri', p: '', u: NUTRI });
    await fim();
    expect(await linhas(S.t, S.m)).toEqual([{ ator: NUTRI, p: S.p1, ip: '203.0.113.7' }]);
    await ctx(S.t, 'nutri', { user: OUTRA });
    await ler(S.m, S.p1);
    await fim();
    await ctx(S.t, 'paciente', { patient: S.p1, user: S.conta1 });
    await ler(S.m, S.p1);
    await ler(S.m, S.p1);
    expect(await contexto()).toEqual({ r: 'paciente', p: S.p1, u: S.conta1 });
    expect((await c.query('select 1 from audit_log')).rowCount).toBe(0); // a sessão de paciente segue sem ler audit_log
    await fim();
    expect((await linhas(S.t, S.m)).map((l) => l.ator)).toEqual([NUTRI, OUTRA, S.conta1]);
    // janela de 1 s: passou, grava de novo (o relógio é clock_timestamp, dentro da mesma transação)
    await ctx(S.t, 'nutri', { user: NUTRI });
    await ler(S.m, S.p1, 1);
    await c.query('select pg_sleep(1.1)');
    await ler(S.m, S.p1, 1);
    await fim();
    expect((await linhas(S.t, S.m)).filter((l) => l.ator === NUTRI)).toHaveLength(2);
  });

  it('42501 para recepcao, worker, publico, conta, contexto vazio, paciente sem conta, paciente com o p_patient_id de outro e entidade fora de chat; 22023 para janela fora de 1..86400; nada gravado e contexto intacto', async () => {
    const S = await cenario();
    for (const [role, o, t] of [
      ['recepcao', { user: NUTRI }, S.t],
      ['worker', {}, S.t],
      ['publico', {}, S.t],
      ['conta', { user: S.conta1 }, ''],
      ['', {}, ''],
      ['paciente', { patient: S.p1 }, S.t],
      ['paciente', { patient: S.p2, user: randomUUID() }, S.t], // a conta do p2 lendo como se fosse o p1
    ] as const) {
      await ctx(t, role, o);
      const e = await tenta('select app_audit_ler_na_janela($1, $2, $3, 60)', ['chat', S.m, S.p1]);
      expect(e?.code, `${role}/${'patient' in o ? o.patient : ''}`).toBe('42501');
      expect(await contexto(), role).toMatchObject({ r: role });
      await fim();
    }
    await ctx(S.t, 'nutri', { user: NUTRI });
    expect((await tenta('select app_audit_ler_na_janela($1, $2, $3, 60)', ['patients', S.m, S.p1]))?.code).toBe('42501');
    for (const janela of [0, 86_401, null]) {
      expect((await tenta('select app_audit_ler_na_janela($1, $2, $3, $4)', ['chat', S.m, S.p1, janela]))?.code, String(janela)).toBe('22023');
    }
    expect((await tenta('select app_audit_ler_na_janela($1, null, $2, 60)', ['chat', S.p1]))?.code).toBe('22023');
    expect(await contexto()).toEqual({ r: 'nutri', p: '', u: NUTRI });
    await fim();
    expect(await linhas(S.t, S.m)).toEqual([]);
  });
});

/**
 * Planos e Cobrança E2-01 (0172): app_pacientes_ativos_do_tenant com o dono NOBYPASSRLS, como em produção — a RLS (FORCE)
 * vale também dentro dela, então só a troca para o `worker` do tenant pedido deixa a contagem enxergar `patients`. Conta só
 * os ativos do consultório pedido, no contexto vazio (admin) e no worker de outro consultório, e devolve o contexto.
 */
describe('Planos e Cobrança E2-01: app_pacientes_ativos_do_tenant com dono NOBYPASSRLS', () => {
  const novoTenant = async () =>
    (await app.query(`insert into tenants (slug, nome_exibicao) values ($1, 'E2') returning id`, [`e2-${randomUUID().slice(0, 8)}`])).rows[0].id as string;
  /** Transação com o contexto dado; `tenant` vazio e `role` vazio = contexto da admin. */
  const em = async <R>(tenant: string, role: string, fn: (c: PoolClient) => Promise<R>): Promise<R> => {
    const c = await app.connect();
    try {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.user_id', $3, true)`, [
        tenant,
        role,
        role === 'nutri' ? randomUUID() : '',
      ]);
      const r = await fn(c);
      await c.query('commit');
      return r;
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  };
  const pacientes = (t: string, n: number, status: string) =>
    em(t, 'worker', (c) =>
      c.query(
        `insert into patients (tenant_id, nome, data_nascimento, sexo, email, status)
           select $1, 'Pac ' || g, '1990-01-01', 'F', 'e2-' || g || '-' || $3 || '@ex.dev', $2 from generate_series(1, $4::int) g`,
        [t, status, randomUUID().slice(0, 8), n],
      ),
    );
  const contexto = `select current_setting('app.tenant_id', true) as t, current_setting('app.role', true) as r`;

  it('é SECURITY DEFINER do migrator, com search_path fixo, sem EXECUTE para PUBLIC e com EXECUTE para o app', async () => {
    const { rows } = await owner.query(
      `select pg_get_userbyid(p.proowner) as dono, p.prosecdef as definer, p.proconfig as config,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as publico,
              has_function_privilege('nutri_app_role', p.oid, 'EXECUTE') as app
         from pg_proc p where p.proname = 'app_pacientes_ativos_do_tenant'`,
    );
    expect(rows).toEqual([{ dono: 'nutri_owner', definer: true, config: ['search_path=public, pg_temp'], publico: false, app: true }]);
  });

  it('conta só os ativos do tenant pedido (admin e worker de outro consultório), devolve o contexto e recusa nutri e publico', async () => {
    const A = await novoTenant();
    const B = await novoTenant();
    await pacientes(A, 3, 'ativo');
    await pacientes(A, 2, 'arquivado');
    await pacientes(B, 4, 'ativo');
    const contar = 'select app_pacientes_ativos_do_tenant($1) as n';
    expect(await em('', '', async (c) => ({ n: (await c.query(contar, [A])).rows[0].n, ctx: (await c.query(contexto)).rows[0] }))).toEqual({ n: 3, ctx: { t: '', r: '' } });
    expect(await em(B, 'worker', async (c) => ({ n: (await c.query(contar, [A])).rows[0].n, ctx: (await c.query(contexto)).rows[0] }))).toEqual({ n: 3, ctx: { t: B, r: 'worker' } });
    for (const role of ['nutri', 'publico', 'recepcao', 'paciente']) {
      await expect(em(A, role, (c) => c.query(contar, [A])), role).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('a admin não põe no Essencial o consultório com 31 ativos (P0001) e põe o com 30', async () => {
    const A = await novoTenant();
    const B = await novoTenant();
    await pacientes(A, 31, 'ativo');
    await pacientes(B, 30, 'ativo');
    const essencial = `update tenants set assinatura_estado = 'ativa', plano = 'essencial' where id = $1`;
    await expect(app.query(essencial, [A])).rejects.toMatchObject({ code: 'P0001' });
    await expect(app.query(essencial, [B])).resolves.toMatchObject({ rowCount: 1 });
  });
});

// Selo de IA (BB-17, dono em 31/12/2026): a custom marca o que veio, antes da regra, de plano com selo ou de modelo da IA.
// meal_plans e audit_log têm FORCE RLS e o dono de produção é NOBYPASSRLS; só aqui o UPDATE sem o set_config aparece.
describe('selo de IA: a custom que marca os planos e modelos antigos, com dono NOBYPASSRLS', () => {
  const ARQUIVO = readdirSync(new URL('../../drizzle/', import.meta.url)).find((f) => f.endsWith('_selo_modelos_antigos.sql'));
  const migrar = async () => {
    const sqlDaCustom = readFileSync(new URL(`../../drizzle/${ARQUIVO}`, import.meta.url), 'utf8');
    const o = await owner.connect();
    try {
      await o.query('begin');
      await o.query(`set local statement_timeout = '20s'`); // recursão que não termina (ciclo) falha aqui
      for (const st of sqlDaCustom.split('--> statement-breakpoint')) await o.query(st);
      // o contexto do último consultório não sobra para a migration seguinte (mesma transação)
      const { rows } = await o.query(`select current_setting('app.tenant_id') as t, current_setting('app.role') as r, current_setting('app.patient_id') as p`);
      expect(rows[0]).toEqual({ t: '', r: '', p: '' });
      await o.query('commit');
    } finally {
      await o.query('rollback').catch(() => undefined);
      o.release();
    }
  };
  type Q = (texto: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
  const em = async <R>(tenant: string, f: (q: Q) => Promise<R>, papel = 'nutri'): Promise<R> => {
    const c = await app.connect();
    try {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true)`, [tenant, papel]);
      const r = await f(async (texto, params) => (await c.query(texto, params)).rows);
      await c.query('commit');
      return r;
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  };

  /** A consulta só de leitura de docs/operacao/selo-de-ia.md, como o superusuário a roda (ignora a RLS). */
  const consultaDePendentes = async () => {
    const doc = readFileSync(new URL('../../docs/operacao/selo-de-ia.md', import.meta.url), 'utf8');
    const su = new Pool({ connectionString: urlDoBanco(uriDoPostgres(container), 'nutri'), max: 1 });
    try {
      return (await su.query(/```sql\n([\s\S]*?)```/.exec(doc)![1])).rows as { tenant_id: string; modelos: number; planos: number }[];
    } finally {
      await su.end();
    }
  };

  /** Um consultório com cada caso; `modelos` e `planos` = o que a custom tem de marcar. */
  async function consultorio(slug: string) {
    const t = (await app.query(`insert into tenants (slug, nome_exibicao) values ($1, 'A') returning id`, [slug])).rows[0].id as string;
    const ia = await em(t, async (q) => {
      const [g] = await q(`insert into ia_geracoes_modelos (tenant_id, area, status, pedido_por, modelo, prompt_versao, reserva_micro_usd)
                           values ($1, 'diabetes', 'na_fila', $2, 'm', 'teste', 0) returning id`, [t, randomUUID()]);
      return g.id as string;
    });
    const modeloDaIa = await em(t, async (q) => (await q(`insert into meal_plans (tenant_id, is_template, titulo, ia_geracao_id) values ($1, true, 'Sugestão', $2) returning id`, [t, ia]))[0].id as string, 'worker');

    return em(t, async (q) => {
      const paciente = async () =>
        (await q(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, 'Fictício', '1990-01-01', 'F', $2) returning id`, [t, `${randomUUID()}@selo.dev`]))[0].id as string;
      const plano = async (o: { paciente?: string; origem?: string | null; status?: string; versao?: number; ia?: string; pdfStatus?: string | null } = {}) => {
        const pid = o.paciente ?? (await paciente());
        const status = o.status ?? 'rascunho';
        const pdf = status === 'rascunho' ? null : `${t}/plano_pdf/${randomUUID()}.pdf`;
        if (pdf) await q(`insert into stored_files (tenant_id, tipo, caminho, bytes, mime, patient_id) values ($1, 'plano_pdf', $2, 10, 'application/pdf', $3)`, [t, pdf, pid]);
        const [m] = await q(
          `insert into meal_plans (tenant_id, patient_id, titulo, origem_plan_id, status, versao, revisao, ia_origem_em, pdf_status, pdf_path, pdf_pedido_em, publicado_em, created_at, updated_at)
           values ($1, $2, 'Plano', $3, $4, $5, 3, $6, $7, $8, $9, $9, '2026-05-01T12:00Z', '2026-05-02T12:00Z') returning id`,
          [t, pid, o.origem ?? null, status, o.versao ?? 1, o.ia ?? null, o.pdfStatus !== undefined ? o.pdfStatus : pdf ? 'pronto' : null, pdf, pdf ? '2026-05-02T12:00Z' : null],
        );
        return { id: m.id as string, paciente: pid };
      };
      const modelo = async (origem: string | null, id: string = randomUUID()) => {
        await q(`insert into meal_plans (id, tenant_id, is_template, titulo, origem_plan_id, updated_at) values ($1, $2, true, 'Modelo', $3, '2026-05-02T12:00Z')`, [id, t, origem]);
        return id;
      };

      // plano com selo -> modelo salvo -> cópia -> cópia da cópia; e os pacientes criados deles
      const comSelo = await plano({ ia: '2026-04-01T12:00Z' });
      const salvo = await modelo(comSelo.id);
      const copia = await modelo(salvo);
      const copiaDaCopia = await modelo(copia);
      const doSalvo = await plano({ origem: copiaDaCopia });
      // modelo da IA: publicado, arquivado, "Editar" deles, cópia antiga e o plano dela, modelo salvo do paciente
      const publicado = await plano({ origem: modeloDaIa, status: 'publicado' });
      const novaVersao = await plano({ paciente: publicado.paciente, origem: publicado.id, versao: 2 });
      const arquivado = await plano({ origem: modeloDaIa, status: 'arquivado' });
      const copiaDaIa = await modelo(modeloDaIa);
      const daCopiaDaIa = await plano({ origem: copiaDaIa, status: 'publicado' });
      const salvoDoPaciente = await modelo(arquivado.id);
      // PDF por fazer: o 'pendente' entra (um worker antigo pode estar gerando sem o selo); 'falhou' e sem pedido, não
      const pendente = await plano({ origem: modeloDaIa, status: 'publicado', pdfStatus: 'pendente' });
      const falhou = await plano({ origem: modeloDaIa, status: 'publicado', pdfStatus: 'falhou' });
      const semPedido = await plano({ origem: modeloDaIa, status: 'arquivado', pdfStatus: null });
      // quem já tinha a marca continua com a data que tinha
      const jaMarcado = await plano({ origem: modeloDaIa, ia: '2026-04-15T12:00Z' });
      // sem relação com IA
      const aMao = await plano({ status: 'publicado' });
      const modeloAMao = await modelo(aMao.id);
      await plano({ origem: modeloAMao });
      await modelo(await modelo(null));
      await modelo(randomUUID()); // origem apagada
      await plano({ origem: randomUUID() });
      const [x, y] = [randomUUID(), randomUUID()]; // ciclo entre modelos, sem raiz
      await modelo(y, x);
      await modelo(x, y);
      // ciclo COM raiz: o plano com selo tem origem num modelo cuja origem é ele
      const modeloNoCiclo = randomUUID();
      const noCiclo = await plano({ ia: '2026-04-02T12:00Z', origem: modeloNoCiclo });
      await modelo(noCiclo.id, modeloNoCiclo);

      return {
        t,
        comSelo: comSelo.id,
        modeloDaIa,
        jaMarcado: jaMarcado.id,
        modelos: [salvo, copia, copiaDaCopia, copiaDaIa, salvoDoPaciente, modeloNoCiclo],
        planos: [doSalvo, publicado, novaVersao, arquivado, daCopiaDaIa, pendente, falhou, semPedido],
        refazer: [publicado.id, arquivado.id, daCopiaDaIa.id, pendente.id],
      };
    });
  }

  const retrato = (t: string) =>
    em(t, (q) => q(`select id, is_template, status, com_apoio_ia, ia_origem_em, ia_geracao_id, revisao, created_at, updated_at, pdf_status, pdf_path, pdf_pedido_em, pdf_refazer from meal_plans order by id`));

  it('marca modelos e planos de paciente descendentes de plano com selo ou de modelo da IA, nos dois consultórios, sem tocar no resto; repetir não muda nada', async () => {
    const A = await consultorio('selo-a');
    const B = await consultorio('selo-b');
    // origem em OUTRO consultório não marca (nem modelo nem plano de paciente)
    const alheios = await em(B.t, async (q) => {
      const [p] = await q(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, 'Fictício', '1990-01-01', 'F', 'alheio@selo.dev') returning id`, [B.t]);
      const [m] = await q(`insert into meal_plans (tenant_id, is_template, titulo, origem_plan_id) values ($1, true, 'Alheio', $2) returning id`, [B.t, A.comSelo]);
      const [pl] = await q(`insert into meal_plans (tenant_id, patient_id, titulo, origem_plan_id) values ($1, $2, 'Alheio', $3) returning id`, [B.t, p.id, A.modeloDaIa]);
      return [m.id, pl.id] as string[];
    });
    // consultório suspenso ou encerrado também é marcado (um de cada)
    await app.query(`update tenants set status = 'suspensa' where id = $1`, [A.t]);
    await owner.query(`update tenants set assinatura_estado = 'encerrada' where id = $1`, [B.t]);
    const antes = { a: await retrato(A.t), b: await retrato(B.t) };
    const pendentes = await consultaDePendentes();
    expect(pendentes.filter((l) => l.tenant_id === A.t || l.tenant_id === B.t)).toEqual(
      [A, B].map((c) => ({ tenant_id: c.t, modelos: c.modelos.length, planos: c.planos.length })).sort((x, y) => x.tenant_id.localeCompare(y.tenant_id)));
    const auditoria = () => Promise.all([A, B].map((c) => em(c.t, (q) => q(`select entidade_id, actor_user_id, patient_id from audit_log where acao = 'alterar' and entidade = 'plano_alimentar' order by entidade_id`))));
    expect(await auditoria()).toEqual([[], []]);

    await migrar();
    const depois = { a: await retrato(A.t), b: await retrato(B.t) };
    for (const [c, a, d] of [[A, antes.a, depois.a], [B, antes.b, depois.b]] as const) {
      const planos = c.planos.map((p) => p.id);
      // o retrato inteiro: só a marca dos esperados muda (updated_at, revisao, pdf_*, status e as raízes ficam)
      expect(d).toEqual(a.map((l) => ({
        ...l,
        com_apoio_ia: c.modelos.includes(l.id as string) || (l.com_apoio_ia as boolean),
        ia_origem_em: planos.includes(l.id as string) ? l.created_at : l.ia_origem_em,
        pdf_refazer: c.refazer.includes(l.id as string) ? 3 : null, // nunca o que já tinha a marca, rascunho ou modelo
      })));
      expect(d.find((l) => l.id === c.jaMarcado)!.ia_origem_em).toEqual(new Date('2026-04-15T12:00Z'));
    }
    for (const id of alheios) expect(depois.b.find((l) => l.id === id)).toMatchObject({ com_apoio_ia: false, ia_origem_em: null });
    // regra 8: cada linha marcada fica no audit_log, sem ator (Sistema), com o titular no plano de paciente
    const linhas = await auditoria();
    expect(linhas).toEqual([A, B].map((c) =>
      [...c.modelos.map((id) => ({ entidade_id: id, actor_user_id: null, patient_id: null as string | null })), ...c.planos.map((p) => ({ entidade_id: p.id, actor_user_id: null, patient_id: p.paciente }))]
        .sort((x, y) => x.entidade_id.localeCompare(y.entidade_id))));

    expect(await consultaDePendentes()).toEqual([]);

    await migrar();
    expect({ a: await retrato(A.t), b: await retrato(B.t) }).toEqual(depois);
    expect(await auditoria()).toEqual(linhas);
  });
});
