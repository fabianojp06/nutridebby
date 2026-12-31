import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { aprovadoComCodigo, carregarBiblioteca, planoFicticioA } from '../../test/biblioteca';
import { makeDb } from '../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../test/pacientes';
import { idTaco } from '@/modules/alimentos/taco';
import { withTenant, type TenantContext } from './tenant';

// Biblioteca NutriDeby (BB-06): tabelas da plataforma (sem tenant_id). A aplicação lê o conteúdo e só o conta; a carga é da
// migration (dono do banco).

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
let T: TenantDeTeste;
const CODIGO = 'ficticio-banco';
const plano = aprovadoComCodigo(planoFicticioA(), CODIGO);
let planoId: string;

beforeAll(async () => {
  T = await novoTenant(app.db);
  await carregarBiblioteca(owner.pool, [plano]);
  planoId = (await owner.pool.query(`select id from biblioteca_planos where codigo = $1`, [CODIGO])).rows[0].id;
});
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

type ErroPg = { code?: string; message?: string; constraint?: string };
const causa = (e: unknown) => ((e as { cause?: unknown }).cause ?? e) as ErroPg;
const semPrivilegio = (e: unknown) => causa(e).code === '42501' && /permission denied/.test(String(causa(e).message));
const recusa = (e: unknown) => causa(e).code === '42501';
const viola = (nome: string) => (e: unknown) => causa(e).constraint === nome;

const como = (ctx: TenantContext, q: SQL) => withTenant(ctx, (tx) => tx.execute(q), app.db);
const contarUso = (acao = 'paciente') => sql`insert into biblioteca_usos (plano_id, dia, acao, total) values (${planoId}, '2000-01-02', ${acao}, 1)
  on conflict (plano_id, dia, acao) do update set total = biblioteca_usos.total + 1`;

describe('conteúdo da biblioteca: a aplicação só lê', () => {
  it('SELECT passa; INSERT, UPDATE, DELETE e TRUNCATE são negados por permissão, em todo contexto', async () => {
    for (const t of ['biblioteca_planos', 'biblioteca_refeicoes', 'biblioteca_itens']) {
      expect((await como(T.ctx, sql`select 1 from ${sql.identifier(t)}`)).rows.length, t).toBeGreaterThan(0);
      for (const q of [sql`insert into ${sql.identifier(t)} default values`, sql`update ${sql.identifier(t)} set id = id`, sql`delete from ${sql.identifier(t)}`, sql`truncate ${sql.identifier(t)} cascade`]) {
        await expect(como(T.ctx, q), t).rejects.toSatisfy(semPrivilegio);
        await expect(app.db.execute(q), t).rejects.toSatisfy(semPrivilegio);
      }
    }
  });

  it('biblioteca_usos: só a sessão nutri conta; nunca apaga; paciente, recepção, público, worker e contexto vazio não gravam', async () => {
    await como(T.ctx, contarUso());
    await como(T.ctx, contarUso());
    expect((await owner.pool.query(`select total from biblioteca_usos where plano_id = $1 and dia = '2000-01-02'`, [planoId])).rows).toEqual([{ total: 2 }]);
    for (const q of [sql`delete from biblioteca_usos`, sql`truncate biblioteca_usos`]) await expect(como(T.ctx, q)).rejects.toSatisfy(semPrivilegio);
    const p = await novoPaciente(app.db, T.ctx);
    const outros: TenantContext[] = [
      { tenantId: T.tenantId, role: 'paciente', patientId: p.id, actorUserId: randomUUID() },
      { tenantId: T.tenantId, role: 'recepcao', actorUserId: randomUUID() },
      { tenantId: T.tenantId, role: 'publico' },
      { tenantId: T.tenantId, role: 'worker' },
    ];
    for (const ctx of outros) {
      await expect(como(ctx, contarUso()), ctx.role).rejects.toSatisfy(recusa);
      await expect(como(ctx, sql`update biblioteca_usos set total = 99`), ctx.role).rejects.toSatisfy(recusa);
    }
    await expect(app.db.execute(contarUso())).rejects.toSatisfy(recusa);
  });

  it('biblioteca_usos não tem consultório, usuária nem paciente; ação e total são conferidos', async () => {
    const colunas = await owner.pool.query(`select column_name as c from information_schema.columns where table_schema = 'public' and table_name = 'biblioteca_usos' order by ordinal_position`);
    expect(colunas.rows.map((r) => r.c)).toEqual(['plano_id', 'dia', 'acao', 'total']);
    await expect(como(T.ctx, contarUso('outra'))).rejects.toSatisfy(viola('biblioteca_usos_acao_valida'));
  });

  it('CHECKs das listas fechadas e dos limites da ficha', async () => {
    const muda = (s: string) => owner.db.execute(sql.raw(`update biblioteca_planos set ${s} where codigo = '${CODIGO}'`));
    await expect(muda(`objetivo = 'x'`)).rejects.toSatisfy(viola('biblioteca_planos_objetivo_valido'));
    await expect(muda(`condicao = 'x'`)).rejects.toSatisfy(viola('biblioteca_planos_condicao_valida'));
    await expect(muda(`padrao = 'x'`)).rejects.toSatisfy(viola('biblioteca_planos_padrao_valido'));
    await expect(muda(`publico = 'crianca'`)).rejects.toSatisfy(viola('biblioteca_planos_publico_valido'));
    await expect(muda(`contem = array['leite', 'x']`)).rejects.toSatisfy(viola('biblioteca_planos_contem_valido'));
    await expect(muda(`orientacoes = repeat('a', 2001)`)).rejects.toSatisfy(viola('biblioteca_planos_textos_tamanho'));
    await expect(owner.db.execute(sql`update biblioteca_itens set quantidade_g = 5000.01`)).rejects.toSatisfy(viola('biblioteca_itens_quantidade_faixa'));
  });

  it('meal_plans: as duas colunas da biblioteca andam juntas e o plano usado não se apaga', async () => {
    const p = await novoPaciente(app.db, T.ctx);
    const inserir = (id: string | null, versao: number | null) =>
      como(T.ctx, sql`insert into meal_plans (tenant_id, patient_id, titulo, biblioteca_plano_id, biblioteca_versao) values (${T.tenantId}, ${p.id}, 'P', ${id}, ${versao})`);
    await expect(inserir(planoId, null)).rejects.toSatisfy(viola('meal_plans_biblioteca_coerente'));
    await expect(inserir(null, 1)).rejects.toSatisfy(viola('meal_plans_biblioteca_coerente'));
    await inserir(planoId, 1);
    await expect(owner.db.execute(sql`delete from biblioteca_planos where id = ${planoId}`)).rejects.toSatisfy((e: unknown) => causa(e).code === '23503' || causa(e).code === '23001');
  });

  it('o alimento usado na biblioteca não se apaga', async () => {
    await expect(owner.db.execute(sql`delete from foods where id = ${idTaco(53)}`)).rejects.toSatisfy((e: unknown) => ['23503', '23001'].includes(causa(e).code!));
  });
});

describe('carga gerada (sqlSeedBiblioteca) no banco', () => {
  it('aplicada duas vezes dá as mesmas linhas; versão com menos refeições troca refeições e itens e não traz o plano retirado de volta', async () => {
    const codigo = 'ficticio-carga';
    const v1 = aprovadoComCodigo(planoFicticioA(), codigo);
    await carregarBiblioteca(owner.pool, [v1]);
    const linhas = async () => ({
      planos: (await owner.pool.query(`select * from biblioteca_planos where codigo = $1`, [codigo])).rows,
      refeicoes: (await owner.pool.query(`select r.* from biblioteca_refeicoes r join biblioteca_planos p on p.id = r.plano_id where p.codigo = $1 order by r.ordem`, [codigo])).rows,
      itens: (
        await owner.pool.query(
          `select i.* from biblioteca_itens i join biblioteca_refeicoes r on r.id = i.refeicao_id join biblioteca_planos p on p.id = r.plano_id where p.codigo = $1 order by r.ordem, i.ordem`,
          [codigo],
        )
      ).rows,
    });
    const primeira = await linhas();
    expect(primeira.refeicoes).toHaveLength(5);
    expect(primeira.itens.length).toBe(v1.refeicoes.flatMap((r) => r.itens.flatMap((i) => [i, ...i.substituicoes])).length);
    expect(primeira.itens.filter((i) => i.substitui_item_id !== null).length).toBeGreaterThan(0);
    await carregarBiblioteca(owner.pool, [v1]);
    expect(await linhas()).toEqual(primeira);

    await owner.pool.query(`update biblioteca_planos set retirado_em = now() where codigo = $1`, [codigo]);
    const v2 = aprovadoComCodigo({ ...planoFicticioA(), versao: 2, refeicoes: planoFicticioA().refeicoes.slice(0, 3) }, codigo);
    await carregarBiblioteca(owner.pool, [v2]);
    const segunda = await linhas();
    expect(segunda.planos).toMatchObject([{ id: primeira.planos[0].id, versao: 2 }]);
    expect(segunda.planos[0].retirado_em).not.toBeNull();
    expect(segunda.refeicoes).toHaveLength(3);
    expect(segunda.itens.length).toBeLessThan(primeira.itens.length);
    expect(segunda.itens.every((i) => segunda.refeicoes.some((r) => r.id === i.refeicao_id))).toBe(true);
  });
});
