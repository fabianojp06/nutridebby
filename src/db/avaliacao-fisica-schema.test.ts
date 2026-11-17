import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { getTableColumns, sql, type SQL } from 'drizzle-orm';
import { makeDb } from '../../test/db';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../test/pacientes';
import { anthropometry } from '@/db/schema';
import { withConta, withTenant, type TenantContext } from '@/db/tenant';
import { COLUNAS_DA_VERSAO } from '@/modules/pacientes/antropometria-constantes';

/**
 * Plano 21 (spec §9.1–9.3, §9.5, AF-D55, AF-D57, AF-D58, AF-D62): a avaliação física no banco — colunas e CHECKs novos de
 * `anthropometry`, as tabelas `anthropometry_files` e `anthropometry_versoes`, os gatilhos, a política `paciente_arquivos`
 * de `stored_files` e a função `app_anonimizar_avaliacoes`. Tudo por SQL cru, com o papel do app (`app.db`; o CI migra como
 * superusuário): é o que o banco garante sozinho, sem o módulo (T4 em diante).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

type Row = Record<string, unknown>;
const em = async (ctx: TenantContext, q: SQL): Promise<Row[]> => (await withTenant(ctx, (tx) => tx.execute(q), app.db)).rows as Row[];
/** Vários comandos na mesma transação (a versão e o UPDATE da edição, o marcador e o UPDATE). */
const naTransacao = async (ctx: TenantContext, qs: SQL[]): Promise<Row[]> =>
  withTenant(
    ctx,
    async (tx) => {
      let ultimo: Row[] = [];
      for (const q of qs) ultimo = (await tx.execute(q)).rows as Row[];
      return ultimo;
    },
    app.db,
  );
const worker = (T: TenantDeTeste): TenantContext => ({ tenantId: T.tenantId, role: 'worker' });

const erro = (e: unknown) => {
  const x = e as { code?: string; constraint?: string; message?: string; cause?: { code?: string; constraint?: string; message?: string } };
  return { code: x.code ?? x.cause?.code, constraint: x.constraint ?? x.cause?.constraint, message: x.cause?.message ?? x.message ?? '' };
};
const checkViolado = (nome: string) => (e: unknown) => {
  const { code, constraint } = erro(e);
  return code === '23514' && constraint === nome;
};
const unicoViolado = (nome: string) => (e: unknown) => {
  const { code, constraint } = erro(e);
  return code === '23505' && constraint === nome;
};
/** Recusa da RLS da própria tabela (WITH CHECK), nunca de outro motivo. */
const rlsDe = (tabela: string) => (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && /row-level security/.test(message) && message.includes(`for table "${tabela}"`);
};
/** 42501 do gatilho (mensagem própria), não da RLS nem da permissão. */
const doGatilho = (trecho?: RegExp) => (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && !/row-level security|permission denied/.test(message) && (!trecho || trecho.test(message));
};
const permissaoNegada = (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && /permission denied/.test(message);
};
const comCodigo = (codigo: string) => (e: unknown) => erro(e).code === codigo;

const lista = (vals: unknown[]) => sql.join(vals.map((v) => sql`${v}`), sql`, `);
const colunas = (nomes: string[]) => sql.join(nomes.map((n) => sql.identifier(n)), sql`, `);

type Cenario = TenantDeTeste & { p: string };
async function cenario(): Promise<Cenario> {
  const T = await novoTenant(app.db);
  return { ...T, p: (await novoPaciente(app.db, T.ctx)).id };
}

/** INSERT em `anthropometry`: as colunas de hoje mais as que o caso pedir (jsonb como texto). */
const avaliacaoSql = (C: Cenario, extra: Record<string, unknown> = {}, paciente = C.p) => {
  const v: Record<string, unknown> = { tenant_id: C.tenantId, patient_id: paciente, data: '2026-11-01', peso_kg: 70, altura_cm: 170, ...extra };
  return sql`insert into anthropometry (${colunas(Object.keys(v))}) values (${lista(Object.values(v))}) returning *`;
};
const avaliar = async (C: Cenario, extra: Record<string, unknown> = {}, paciente = C.p) => (await em(C.ctx, avaliacaoSql(C, extra, paciente)))[0];
/** Uma avaliação no formato novo, válida: método `nenhum`, adulto. */
const NOVA = { metodo_composicao: 'nenhum', fase: 'adulto' };
const GESTANTE = { metodo_composicao: 'nenhum', fase: 'gestante', idade_gestacional_dias: 140, peso_pre_gestacional_kg: 62 };

const guardar = async (C: Cenario, tipo: 'avaliacao_foto' | 'avaliacao_anexo' | 'exame', paciente = C.p) => {
  const ext = tipo === 'avaliacao_foto' ? 'jpg' : 'pdf';
  const caminho = `${C.tenantId}/${tipo}/${randomUUID()}.${ext}`;
  await em(
    C.ctx,
    sql`insert into stored_files (tenant_id, patient_id, tipo, caminho, bytes, mime)
        values (${C.tenantId}, ${paciente}, ${tipo}, ${caminho}, 10, ${ext === 'jpg' ? 'image/jpeg' : 'application/pdf'})`,
  );
  return caminho;
};

type Arquivo = {
  tipo?: 'foto' | 'anexo' | 'laudo_equipamento';
  posicao?: string | null;
  formato?: string;
  concordancia?: boolean;
  concordanciaPor?: string | null;
  criadoPor?: string;
  createdAt?: string;
  tenant?: string;
  paciente?: string;
};
const arquivoSql = (C: Cenario, avaliacao: unknown, caminho: string, a: Arquivo = {}) => {
  const tipo = a.tipo ?? 'foto';
  const v: Record<string, unknown> = {
    tenant_id: a.tenant ?? C.tenantId,
    patient_id: a.paciente ?? C.p,
    anthropometry_id: avaliacao,
    tipo,
    posicao: a.posicao === undefined ? (tipo === 'foto' ? 'frente' : null) : a.posicao,
    arquivo_path: caminho,
    formato: a.formato ?? (tipo === 'foto' ? 'jpg' : 'pdf'),
    bytes: 10,
    concordancia_em: (a.concordancia ?? tipo === 'foto') ? '2000-01-01T00:00:00Z' : null,
    concordancia_por: a.concordanciaPor === undefined ? null : a.concordanciaPor,
    criado_por: a.criadoPor ?? randomUUID(),
    ...(a.createdAt ? { created_at: a.createdAt } : {}),
  };
  return sql`insert into anthropometry_files (${colunas(Object.keys(v))}) values (${lista(Object.values(v))}) returning *`;
};

const versaoSql = (C: Cenario, avaliacao: unknown, versao: number, extra: { justificativa?: string; dados?: string; tenant?: string; paciente?: string } = {}) =>
  sql`insert into anthropometry_versoes (tenant_id, patient_id, anthropometry_id, versao, dados, justificativa, alterado_por, alterado_em)
      values (${extra.tenant ?? C.tenantId}, ${extra.paciente ?? C.p}, ${avaliacao}, ${versao}, ${extra.dados ?? '{"peso_kg": 70}'},
              ${extra.justificativa ?? 'Correção do peso'}, ${randomUUID()}, '2000-01-01T00:00:00Z') returning *`;

const bloquear = (C: Cenario, anonimizarApos: string, paciente = C.p) =>
  em(worker(C), sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = ${anonimizarApos} where id = ${paciente}`);
const lerAvaliacao = async (id: unknown) => (await owner.pool.query('select * from anthropometry where id = $1', [id])).rows[0] as Row;
/** updated_at como texto, com os microssegundos (o `execute` do Drizzle devolve timestamptz como texto; o pg puro, como Date). */
const instante = async (id: unknown) => (await owner.pool.query('select updated_at::text as t from anthropometry where id = $1', [id])).rows[0].t as string;
const depoisDe = async (a: unknown, b: unknown) => (await owner.pool.query('select $1::timestamptz > $2::timestamptz as d', [a, b])).rows[0].d as boolean;

/** Transação do owner (superusuário no CI), desfeita no fim: DDL e `session_replication_role` só valem dentro dela. */
async function comoOwnerDesfeito(fn: (q: (texto: string, params?: unknown[]) => Promise<Row[]>) => Promise<void>) {
  const c = await owner.pool.connect();
  try {
    await c.query('begin');
    await fn(async (texto, params) => (await c.query(texto, params)).rows as Row[]);
  } finally {
    await c.query('rollback').catch(() => undefined);
    c.release();
  }
}

describe('Plano 21 — anthropometry: colunas novas e CHECKs (§9.1, AF-D62)', () => {
  it('linha antiga continua válida: o INSERT só com as colunas de hoje passa, com método e fase nulos e os defaults', async () => {
    const C = await cenario();
    const a = await avaliar(C, { circunferencias: '{"cintura": 80}', dobras_mm: '{}', protocolo: 'nenhum' });
    expect(a).toMatchObject({
      metodo_composicao: null,
      fase: null,
      idade_gestacional_dias: null,
      peso_pre_gestacional_kg: null,
      diametros_cm: {},
      bioimpedancia: {},
      weltman_cm: {},
      altura_joelho_cm: null,
      altura_estimada: false,
      peso_estimado: false,
      observacao: null,
      versao_formulas: 1,
    });
    // a linha antiga com dobras (jp3, densidade e %G) também passa: os CHECKs novos começam com `metodo_composicao is null or …`
    await avaliar(C, { dobras_mm: '{"triceps": 10}', protocolo: 'jp3', densidade: 1.05, perc_gordura: 21.4 });
  });

  it('o protocolo aceita os seis de dobras e nenhum; recusa o resto', async () => {
    const C = await cenario();
    for (const protocolo of ['jp3', 'jp7', 'guedes3', 'durnin4', 'petroski4'])
      await avaliar(C, { metodo_composicao: 'dobras', fase: 'adulto', protocolo, dobras_mm: '{"triceps": 10}', densidade: 1.05, perc_gordura: 20 });
    await avaliar(C, { metodo_composicao: 'dobras', fase: 'adulto', protocolo: 'faulkner4', dobras_mm: '{"triceps": 10}', perc_gordura: 20 });
    await expect(avaliar(C, { protocolo: 'pollock9' })).rejects.toSatisfy(checkViolado('anthropometry_protocolo_valido'));
  });

  it('CHECKs de exclusividade e faixas: cada caso viola o CHECK com o nome da AF-D62', async () => {
    const C = await cenario();
    const casos: [string, Record<string, unknown>][] = [
      ['anthropometry_jsonb_objetos', { diametros_cm: '[]' }],
      ['anthropometry_jsonb_objetos', { bioimpedancia: '"x"' }],
      ['anthropometry_jsonb_objetos', { weltman_cm: '1' }],
      ['anthropometry_metodo_valido', { metodo_composicao: 'dexa', fase: 'adulto' }],
      // método × protocolo
      ['anthropometry_metodo_protocolo', { ...NOVA, protocolo: 'jp3' }],
      ['anthropometry_metodo_protocolo', { metodo_composicao: 'dobras', fase: 'adulto', protocolo: 'nenhum', perc_gordura: 20 }],
      // dados de outro método
      ['anthropometry_so_dobras', { metodo_composicao: 'bioimpedancia', fase: 'adulto', perc_gordura: 20, dobras_mm: '{"triceps": 10}' }],
      ['anthropometry_so_dobras', { metodo_composicao: 'weltman', fase: 'adulto', perc_gordura: 20, densidade: 1.05 }],
      ['anthropometry_so_bioimpedancia', { ...NOVA, bioimpedancia: '{"equipamento": "X"}' }],
      ['anthropometry_so_weltman', { ...NOVA, weltman_cm: '{"abdome_1": 80}' }],
      ['anthropometry_nenhum_sem_gordura', { ...NOVA, perc_gordura: 20 }],
      ['anthropometry_bia_com_gordura', { metodo_composicao: 'bioimpedancia', fase: 'adulto', bioimpedancia: '{"jejum": true}' }],
      ['anthropometry_faulkner_sem_densidade', { metodo_composicao: 'dobras', fase: 'adulto', protocolo: 'faulkner4', dobras_mm: '{"triceps": 10}', densidade: 1.05, perc_gordura: 20 }],
      ['anthropometry_fase_valida', { metodo_composicao: 'nenhum', fase: 'crianca' }],
      // fase sem método e método sem fase
      ['anthropometry_fase_e_metodo', { fase: 'adulto' }],
      ['anthropometry_fase_e_metodo', { metodo_composicao: 'nenhum' }],
      // gestação
      ['anthropometry_gestacao_ig', { ...GESTANTE, idade_gestacional_dias: null, peso_pre_gestacional_kg: null }],
      ['anthropometry_gestacao_ig', { ...NOVA, idade_gestacional_dias: 140, peso_pre_gestacional_kg: 62 }],
      ['anthropometry_gestacao_peso_pre', { ...GESTANTE, peso_pre_gestacional_kg: null }],
      ['anthropometry_gestante_metodo', { ...GESTANTE, metodo_composicao: 'dobras', protocolo: 'jp3', dobras_mm: '{"triceps": 10}', densidade: 1.05, perc_gordura: 20 }],
      ['anthropometry_gestante_metodo', { ...GESTANTE, metodo_composicao: 'weltman', weltman_cm: '{"abdome_1": 80, "abdome_2": 82}', perc_gordura: 30 }],
      // faixas
      ['anthropometry_ig_faixa', { ...GESTANTE, idade_gestacional_dias: 6 }],
      ['anthropometry_ig_faixa', { ...GESTANTE, idade_gestacional_dias: 301 }],
      ['anthropometry_peso_pre_faixa', { ...GESTANTE, peso_pre_gestacional_kg: 29 }],
      ['anthropometry_joelho_faixa', { ...NOVA, altura_joelho_cm: 29.9 }],
      ['anthropometry_joelho_faixa', { ...NOVA, altura_joelho_cm: 70.1 }],
      ['anthropometry_observacao_tamanho', { ...NOVA, observacao: '' }],
      ['anthropometry_observacao_tamanho', { ...NOVA, observacao: 'x'.repeat(2001) }],
      ['anthropometry_versao_formulas_valida', { ...NOVA, versao_formulas: 0 }],
    ];
    for (const [nome, extra] of casos) await expect(avaliar(C, extra), `${nome} ${JSON.stringify(extra)}`).rejects.toSatisfy(checkViolado(nome));
    // os válidos dos mesmos grupos passam
    await avaliar(C, { ...GESTANTE });
    await avaliar(C, { ...GESTANTE, metodo_composicao: 'bioimpedancia', bioimpedancia: '{"jejum": true}', perc_gordura: 31 });
    await avaliar(C, { metodo_composicao: 'weltman', fase: 'idoso', weltman_cm: '{"abdome_1": 80, "abdome_2": 82}', perc_gordura: 25, altura_joelho_cm: 50, altura_estimada: true });
    await avaliar(C, { ...NOVA, observacao: 'x'.repeat(2000), diametros_cm: '{"punho": 5.5}', versao_formulas: 2 });
  });

  it('gestante com método nulo: anthropometry_gestante_metodo recusa sozinho (sem NULL no OR, AF-D47)', async () => {
    const C = await cenario();
    // com fase e método juntos, o fase_e_metodo recusa antes (ordem alfabética dos CHECKs): sem ele, o gestante_metodo
    // continua recusando o método nulo
    await expect(avaliar(C, { ...GESTANTE, metodo_composicao: null })).rejects.toSatisfy(checkViolado('anthropometry_fase_e_metodo'));
    await comoOwnerDesfeito(async (q) => {
      await q('alter table anthropometry drop constraint anthropometry_fase_e_metodo');
      await expect(
        q(
          `insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm, fase, idade_gestacional_dias, peso_pre_gestacional_kg)
           values ($1, $2, '2026-11-01', 70, 170, 'gestante', 140, 62)`,
          [C.tenantId, C.p],
        ),
      ).rejects.toSatisfy(checkViolado('anthropometry_gestante_metodo'));
    });
  });

  it('COLUNAS_DA_VERSAO: as 20 colunas clínicas, com o nome do banco e a chave do Drizzle; = todas menos as fixas e as técnicas', async () => {
    const doBanco = (
      await owner.pool.query<{ c: string }>(`select column_name as c from information_schema.columns where table_schema = 'public' and table_name = 'anthropometry'`)
    ).rows.map((r) => r.c);
    const drizzle = getTableColumns(anthropometry) as Record<string, { name: string }>;
    expect(COLUNAS_DA_VERSAO).toHaveLength(20);
    for (const { coluna, campo } of COLUNAS_DA_VERSAO) {
      expect(doBanco, coluna).toContain(coluna);
      expect(drizzle[campo]?.name, campo).toBe(coluna);
    }
    const fora = ['id', 'tenant_id', 'patient_id', 'consultation_id', 'created_at', 'updated_at', 'imc'];
    expect(COLUNAS_DA_VERSAO.map((c) => c.coluna).sort()).toEqual(doBanco.filter((c) => !fora.includes(c)).sort());
  });
});

describe('Plano 21 — gatilho anthropometry_colunas_fixas (§9.1, AF-D57)', () => {
  it('colunas fixas: tenant_id, patient_id, consultation_id e created_at → 42501; o UPDATE sem efeito passa e não muda updated_at', async () => {
    const C = await cenario();
    const outro = await cenario();
    const outroPaciente = (await novoPaciente(app.db, C.ctx)).id;
    const a = await avaliar(C, NOVA);
    const [consulta] = await em(C.ctx, sql`insert into consultations (tenant_id, patient_id, data) values (${C.tenantId}, ${C.p}, '2026-11-01') returning id`);
    const mudar = (set: SQL) => em(C.ctx, sql`update anthropometry set ${set} where id = ${a.id} returning *`);
    await expect(mudar(sql`tenant_id = ${outro.tenantId}`)).rejects.toSatisfy(doGatilho());
    await expect(mudar(sql`patient_id = ${outroPaciente}`)).rejects.toSatisfy(doGatilho());
    await expect(mudar(sql`consultation_id = ${consulta.id}`)).rejects.toSatisfy(doGatilho());
    await expect(mudar(sql`created_at = now() - interval '1 day'`)).rejects.toSatisfy(doGatilho());
    const [igual] = await mudar(sql`tenant_id = tenant_id`);
    expect(igual.updated_at).toBe(a.updated_at);
    expect(await instante(a.id)).toBe(a.updated_at);
  });

  it('versão exigida: sem a versão desta transação → 42501; com a versão max + 1 antes → passa e updated_at é do relógio do banco', async () => {
    const C = await cenario();
    const a = await avaliar(C, NOVA);
    await expect(em(C.ctx, sql`update anthropometry set peso_kg = 71 where id = ${a.id}`)).rejects.toSatisfy(doGatilho(/versão/));
    const mandado = new Date('2001-01-01T00:00:00Z');
    const [editada] = await naTransacao(C.ctx, [
      versaoSql(C, a.id, 1),
      sql`update anthropometry set peso_kg = 71, updated_at = ${mandado.toISOString()} where id = ${a.id} returning *`,
    ]);
    expect(editada.peso_kg).toBe('71.00');
    expect(await depoisDe(editada.updated_at, a.updated_at)).toBe(true);
    expect(await depoisDe(editada.updated_at, mandado.toISOString())).toBe(true);
    expect(await instante(a.id)).toBe(editada.updated_at);
    // a versão de OUTRA transação não serve
    await em(C.ctx, versaoSql(C, a.id, 2));
    await expect(em(C.ctx, sql`update anthropometry set peso_kg = 72 where id = ${a.id}`)).rejects.toSatisfy(doGatilho(/versão/));
    // a versão desta transação que não é a máxima também não
    await em(C.ctx, versaoSql(C, a.id, 9));
    await expect(naTransacao(C.ctx, [versaoSql(C, a.id, 3), sql`update anthropometry set peso_kg = 72 where id = ${a.id}`])).rejects.toSatisfy(doGatilho(/versão/));
    // a versão de outra avaliação também não
    const b = await avaliar(C, NOVA);
    await expect(naTransacao(C.ctx, [versaoSql(C, b.id, 1), sql`update anthropometry set peso_kg = 72 where id = ${a.id}`])).rejects.toSatisfy(doGatilho(/versão/));
    expect((await lerAvaliacao(a.id)).peso_kg).toBe('71.00');
  });

  it('revisão da T1a: a nutri não grava versão nem edita a avaliação de titular bloqueado ou anonimizado (42501 do gatilho); ativo passa', async () => {
    const editar = (C: Cenario, id: unknown, versao: number) =>
      naTransacao(C.ctx, [versaoSql(C, id, versao), sql`update anthropometry set peso_kg = 72 where id = ${id} returning id`]);
    const ativo = await cenario();
    const a = await avaliar(ativo, NOVA);
    expect(await editar(ativo, a.id, 1)).toHaveLength(1);

    const bloqueado = await cenario();
    const b = await avaliar(bloqueado, NOVA);
    await bloquear(bloqueado, '2046-01-01');
    await expect(em(bloqueado.ctx, versaoSql(bloqueado, b.id, 1))).rejects.toSatisfy(doGatilho(/bloqueado ou anonimizado/));
    // o UPDATE confere o titular sozinho: mesmo com a versão desta transação (gravada sem o gatilho dela), recusa
    await comoOwnerDesfeito(async (q) => {
      await q(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'nutri', true), set_config('app.user_id', $2, true)`, [bloqueado.tenantId, bloqueado.nutriId]);
      await q('set local session_replication_role = replica'); // a versão entra sem o gatilho dela; o da avaliação…
      await q(`insert into anthropometry_versoes (tenant_id, patient_id, anthropometry_id, versao, dados, justificativa, alterado_por, alterado_em)
               values ($1, $2, $3, 1, '{}', 'Correção do peso', $4, clock_timestamp())`, [bloqueado.tenantId, bloqueado.p, b.id, bloqueado.nutriId]);
      await q('set local session_replication_role = origin'); // …roda de novo e recusa o titular bloqueado
      await expect(q('update anthropometry set peso_kg = 72 where id = $1', [b.id])).rejects.toSatisfy(doGatilho(/bloqueado ou anonimizado/));
    });

    const anonimizado = await cenario();
    const c = await avaliar(anonimizado, NOVA);
    await em(worker(anonimizado), sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01', anonimizado_em = now() where id = ${anonimizado.p}`);
    await expect(em(anonimizado.ctx, versaoSql(anonimizado, c.id, 1))).rejects.toSatisfy(doGatilho(/bloqueado ou anonimizado/));
    await expect(editar(anonimizado, c.id, 1)).rejects.toSatisfy(doGatilho(/bloqueado ou anonimizado/));
    // arquivado continua editável (só bloqueado e anonimizado são recusados)
    await em(ativo.ctx, sql`update patients set status = 'arquivado' where id = ${ativo.p}`);
    expect(await editar(ativo, a.id, 2)).toHaveLength(1);
  });

  it('detecção por diferença: uma coluna fora de COLUNAS_DA_VERSAO (criada depois) também exige a versão', async () => {
    const C = await cenario();
    const a = await avaliar(C, NOVA);
    await comoOwnerDesfeito(async (q) => {
      await q('alter table anthropometry add column coluna_futura integer');
      await q(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'nutri', true), set_config('app.user_id', $2, true)`, [C.tenantId, C.nutriId]);
      await expect(q('update anthropometry set coluna_futura = 1 where id = $1', [a.id])).rejects.toSatisfy(doGatilho(/versão/));
    });
    expect(Object.keys(await lerAvaliacao(a.id))).not.toContain('coluna_futura');
  });
});

describe('Plano 21 — anthropometry_files (§9.2)', () => {
  it('autoria, created_at e concordância pelo banco, mesmo se o INSERT mandar outros', async () => {
    const C = await cenario();
    const a = await avaliar(C, NOVA);
    const [f] = await em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto'), { criadoPor: randomUUID(), concordanciaPor: randomUUID(), createdAt: '2000-01-01T00:00:00Z' }));
    expect(f.criado_por).toBe(C.nutriId);
    expect(f.concordancia_por).toBe(C.nutriId);
    expect(new Date(f.created_at as string).getFullYear()).toBeGreaterThan(2020);
    expect(new Date(f.concordancia_em as string).getFullYear()).toBeGreaterThan(2020);
    const [anexo] = await em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_anexo'), { tipo: 'anexo' }));
    expect(anexo).toMatchObject({ criado_por: C.nutriId, concordancia_em: null, concordancia_por: null, posicao: null });
  });

  it('CHECKs: concordância só na foto, concordância inteira, foto em jpg; índices: uma foto por posição e um laudo', async () => {
    const C = await cenario();
    const a = await avaliar(C, NOVA);
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto'), { concordancia: false }))).rejects.toSatisfy(
      checkViolado('anthropometry_files_concordancia_so_foto'),
    );
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_anexo'), { tipo: 'anexo', concordancia: true }))).rejects.toSatisfy(
      checkViolado('anthropometry_files_concordancia_so_foto'),
    );
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto'), { formato: 'pdf' }))).rejects.toSatisfy(checkViolado('anthropometry_files_foto_jpg'));
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto'), { posicao: null }))).rejects.toSatisfy(checkViolado('anthropometry_files_posicao_so_foto'));
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto'), { posicao: 'perfil' }))).rejects.toSatisfy(checkViolado('anthropometry_files_posicao_valida'));
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_anexo'), { tipo: 'anexo', posicao: 'frente' }))).rejects.toSatisfy(
      checkViolado('anthropometry_files_posicao_so_foto'),
    );
    // meia concordância num anexo: só o concordancia_par a recusa (o gatilho é pulado para mandar o par quebrado)
    const caminho = await guardar(C, 'avaliacao_anexo');
    await comoOwnerDesfeito(async (q) => {
      await q('set local session_replication_role = replica');
      await expect(
        q(
          `insert into anthropometry_files (tenant_id, patient_id, anthropometry_id, tipo, arquivo_path, formato, bytes, concordancia_por, criado_por)
           values ($1, $2, $3, 'anexo', $4, 'pdf', 10, $5, $5)`,
          [C.tenantId, C.p, a.id, caminho, C.nutriId],
        ),
      ).rejects.toSatisfy(checkViolado('anthropometry_files_concordancia_par'));
    });
    await em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto'), { posicao: 'costas' }));
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto'), { posicao: 'costas' }))).rejects.toSatisfy(unicoViolado('anthropometry_files_posicao_unica'));
    await em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_anexo'), { tipo: 'laudo_equipamento' }));
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_anexo'), { tipo: 'laudo_equipamento' }))).rejects.toSatisfy(
      unicoViolado('anthropometry_files_laudo_unico'),
    );
  });

  it('o arquivo apontado é do mesmo paciente e do tipo certo; titular bloqueado; worker e contexto vazio → 42501 do gatilho', async () => {
    const C = await cenario();
    const outro = (await novoPaciente(app.db, C.ctx)).id;
    const a = await avaliar(C, NOVA);
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto', outro)))).rejects.toSatisfy(doGatilho(/arquivo/));
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_anexo')))).rejects.toSatisfy(doGatilho(/arquivo/));
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto'), { tipo: 'anexo' }))).rejects.toSatisfy(doGatilho(/arquivo/));
    await expect(em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'exame'), { tipo: 'anexo' }))).rejects.toSatisfy(doGatilho(/arquivo/));
    const foto = await guardar(C, 'avaliacao_foto');
    await expect(em(worker(C), arquivoSql(C, a.id, foto))).rejects.toSatisfy(doGatilho());
    await expect(owner.pool.query(`insert into anthropometry_files (tenant_id, patient_id, anthropometry_id, tipo, posicao, arquivo_path, formato, bytes, concordancia_em, criado_por)
      values ($1, $2, $3, 'foto', 'frente', $4, 'jpg', 10, now(), $5)`, [C.tenantId, C.p, a.id, foto, C.nutriId])).rejects.toSatisfy(doGatilho());
    await bloquear(C, '2046-01-01');
    await expect(em(C.ctx, arquivoSql(C, a.id, foto))).rejects.toSatisfy(doGatilho(/bloqueado/));
    expect((await owner.pool.query('select count(*)::int as n from anthropometry_files where tenant_id = $1', [C.tenantId])).rows[0].n).toBe(0);
  });

  it('sem UPDATE (anthropometry_files_imutavel): qualquer mudança → 42501; o UPDATE sem efeito passa; a avaliação com arquivo não se apaga (23503)', async () => {
    const C = await cenario();
    const a = await avaliar(C, NOVA);
    const [f] = await em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto')));
    for (const set of [sql`bytes = 11`, sql`posicao = 'livre'`, sql`criado_por = ${randomUUID()}`, sql`concordancia_em = now()`])
      await expect(em(C.ctx, sql`update anthropometry_files set ${set} where id = ${f.id}`)).rejects.toSatisfy(doGatilho());
    await expect(em(worker(C), sql`update anthropometry_files set bytes = 11 where id = ${f.id}`)).rejects.toSatisfy(doGatilho());
    expect(await em(C.ctx, sql`update anthropometry_files set tenant_id = tenant_id, bytes = bytes where id = ${f.id} returning id`)).toHaveLength(1);
    await expect(em(C.ctx, sql`delete from anthropometry where id = ${a.id}`)).rejects.toSatisfy(comCodigo('23503'));
  });

  it('anthropometry_files_sem_apagar (AF-D62): a nutri com o paciente ativo ou arquivado; o worker com o titular vencido ou anonimizado', async () => {
    const C = await cenario();
    const a = await avaliar(C, NOVA);
    const novo = async () => (await em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_anexo'), { tipo: 'anexo' })))[0].id;
    const apagar = (ctx: TenantContext, id: unknown) => em(ctx, sql`delete from anthropometry_files where id = ${id} returning id`);
    expect(await apagar(C.ctx, await novo())).toHaveLength(1);
    const arquivado = await novo();
    await em(C.ctx, sql`update patients set status = 'arquivado' where id = ${C.p}`);
    expect(await apagar(C.ctx, arquivado)).toHaveLength(1);
    await em(C.ctx, sql`update patients set status = 'ativo' where id = ${C.p}`);
    const [x, y] = [await novo(), await novo()];
    await bloquear(C, '2046-01-01');
    await expect(apagar(C.ctx, x)).rejects.toSatisfy(doGatilho());
    await expect(apagar(worker(C), x)).rejects.toSatisfy(doGatilho()); // antes do prazo
    await expect(owner.pool.query('delete from anthropometry_files where id = $1', [x])).rejects.toSatisfy(doGatilho()); // contexto vazio
    await em(worker(C), sql`update patients set anonimizar_apos = '2026-01-01' where id = ${C.p}`);
    expect(await apagar(worker(C), x)).toHaveLength(1);
    await expect(apagar(C.ctx, y)).rejects.toSatisfy(doGatilho()); // bloqueado, mesmo vencido, não é da nutri
    await em(worker(C), sql`update patients set anonimizado_em = now(), anonimizar_apos = '2046-01-01' where id = ${C.p}`);
    expect(await apagar(worker(C), y)).toHaveLength(1);
  });
});

describe('Plano 21 — anthropometry_versoes (§9.3)', () => {
  it('autoria pelo banco; DELETE e UPDATE diretos → 42501 de permissão; a exclusão da avaliação leva as versões; justificativa 5–500', async () => {
    const C = await cenario();
    const a = await avaliar(C, NOVA);
    const [v] = await em(C.ctx, versaoSql(C, a.id, 1));
    expect(v.alterado_por).toBe(C.nutriId);
    expect(new Date(v.alterado_em as string).getFullYear()).toBeGreaterThan(2020);
    await expect(em(C.ctx, sql`delete from anthropometry_versoes where id = ${v.id}`)).rejects.toSatisfy(permissaoNegada);
    await expect(em(C.ctx, sql`update anthropometry_versoes set justificativa = 'Outra justificativa' where id = ${v.id}`)).rejects.toSatisfy(permissaoNegada);
    await expect(em(C.ctx, versaoSql(C, a.id, 2, { justificativa: 'abcd' }))).rejects.toSatisfy(checkViolado('anthropometry_versoes_justificativa_tamanho'));
    await expect(em(C.ctx, versaoSql(C, a.id, 2, { justificativa: 'x'.repeat(501) }))).rejects.toSatisfy(checkViolado('anthropometry_versoes_justificativa_tamanho'));
    await expect(em(C.ctx, versaoSql(C, a.id, 2, { dados: '[]' }))).rejects.toSatisfy(checkViolado('anthropometry_versoes_dados_objeto'));
    await expect(em(C.ctx, versaoSql(C, a.id, 0))).rejects.toSatisfy(checkViolado('anthropometry_versoes_versao_valida'));
    await expect(em(C.ctx, versaoSql(C, a.id, 1))).rejects.toSatisfy(unicoViolado('anthropometry_versoes_versao_unique'));
    await em(C.ctx, versaoSql(C, a.id, 2));
    // a cascata roda como dono da tabela, sem o REVOKE: com o papel do app, a exclusão da avaliação não deixa versão
    expect(await em(C.ctx, sql`delete from anthropometry where id = ${a.id} returning id`)).toHaveLength(1);
    expect((await owner.pool.query('select count(*)::int as n from anthropometry_versoes where anthropometry_id = $1', [a.id])).rows[0].n).toBe(0);
  });
});

describe('Plano 21 — políticas das tabelas novas e de stored_files (RNF-333 b, AF-D58)', () => {
  it('fora de COM_MAE: o tenant B apontando para a avaliação de A, com o tenant_id de A → recusa da RLS da própria tabela, não do gatilho', async () => {
    const A = await cenario();
    const B = await cenario();
    const a = await avaliar(A, NOVA);
    const foto = await guardar(A, 'avaliacao_foto');
    await expect(em(B.ctx, arquivoSql(A, a.id, foto))).rejects.toSatisfy(rlsDe('anthropometry_files'));
    await expect(em(B.ctx, versaoSql(A, a.id, 1))).rejects.toSatisfy(rlsDe('anthropometry_versoes'));
    // a sessão de paciente (P2) não grava nem a própria linha (staff_only) e não lê nenhuma das duas
    const P2 = ctxPaciente(A.tenantId, A.p);
    await expect(em(P2, arquivoSql(A, a.id, foto))).rejects.toSatisfy(rlsDe('anthropometry_files'));
    await expect(em(P2, versaoSql(A, a.id, 1))).rejects.toSatisfy(rlsDe('anthropometry_versoes'));
    await em(A.ctx, arquivoSql(A, a.id, foto));
    await em(A.ctx, versaoSql(A, a.id, 1));
    for (const t of ['anthropometry_files', 'anthropometry_versoes']) {
      expect(await em(A.ctx, sql`select 1 from ${sql.identifier(t)}`), t).toHaveLength(1);
      expect(await em(P2, sql`select 1 from ${sql.identifier(t)}`), t).toEqual([]);
      expect(await em(B.ctx, sql`select 1 from ${sql.identifier(t)}`), t).toEqual([]);
      expect(await em({ tenantId: A.tenantId, role: 'publico' }, sql`select 1 from ${sql.identifier(t)}`), t).toEqual([]);
      expect((await withConta(randomUUID(), (tx) => tx.execute(sql`select 1 from ${sql.identifier(t)}`), app.db)).rows, t).toEqual([]);
    }
  });

  it('stored_files sem as fotos e os anexos da avaliação para o paciente (AF-D58): a P2 lê o exame dela e nenhum dos dois tipos', async () => {
    const C = await cenario();
    const exame = await guardar(C, 'exame');
    const foto = await guardar(C, 'avaliacao_foto');
    const anexo = await guardar(C, 'avaliacao_anexo');
    const vistos = (await em(ctxPaciente(C.tenantId, C.p), sql`select caminho from stored_files where patient_id = ${C.p}`)).map((r) => r.caminho);
    expect(vistos).toContain(exame);
    expect(vistos).not.toContain(foto);
    expect(vistos).not.toContain(anexo);
    expect((await em(C.ctx, sql`select caminho from stored_files where patient_id = ${C.p}`)).map((r) => r.caminho).sort()).toEqual([anexo, exame, foto].sort());
    const { rows } = await owner.pool.query(`select permissive, qual from pg_policies where tablename = 'stored_files' and policyname = 'paciente_arquivos'`);
    expect(rows).toHaveLength(1);
    expect(rows[0].permissive).toBe('RESTRICTIVE');
    expect(rows[0].qual).toContain('avaliacao_foto');
    expect(rows[0].qual).toContain('avaliacao_anexo');
    expect(rows[0].qual).toContain('exame_pagina');
  });

  it('escrita vira audit_log: antropometria_arquivos e antropometria_versoes, com o paciente', async () => {
    const C = await cenario();
    const a = await avaliar(C, NOVA);
    const [f] = await em(C.ctx, arquivoSql(C, a.id, await guardar(C, 'avaliacao_foto')));
    const [v] = await em(C.ctx, versaoSql(C, a.id, 1));
    const { rows } = await owner.pool.query(
      `select entidade, entidade_id, acao, patient_id, actor_user_id from audit_log where tenant_id = $1 and entidade in ('antropometria_arquivos', 'antropometria_versoes') order by entidade`,
      [C.tenantId],
    );
    expect(rows).toEqual([
      { entidade: 'antropometria_arquivos', entidade_id: f.id, acao: 'criar', patient_id: C.p, actor_user_id: C.nutriId },
      { entidade: 'antropometria_versoes', entidade_id: v.id, acao: 'criar', patient_id: C.p, actor_user_id: C.nutriId },
    ]);
  });
});

describe('Plano 21 — app_anonimizar_avaliacoes (AF-D48)', () => {
  const MARCADOR = 'Texto removido na anonimização.';
  async function avaliacaoComVersao(C: Cenario) {
    const a = await avaliar(C, { ...NOVA, observacao: 'A Maria pediu para pesar sem sapato' });
    await naTransacao(C.ctx, [
      versaoSql(C, a.id, 1, { justificativa: 'A Maria corrigiu o peso', dados: '{"peso_kg": 70, "observacao": "A Maria pediu"}' }),
      sql`update anthropometry set peso_kg = 71 where id = ${a.id}`,
    ]);
    return a;
  }
  const anonimizar = (ctx: TenantContext, p: string) => em(ctx, sql`select app_anonimizar_avaliacoes(${p})`);

  it('fora do worker, titular não bloqueado ou antes do prazo → 42501', async () => {
    const C = await cenario();
    await avaliacaoComVersao(C);
    await expect(anonimizar(C.ctx, C.p)).rejects.toSatisfy(comCodigo('42501'));
    await expect(anonimizar(worker(C), C.p)).rejects.toSatisfy(comCodigo('42501'));
    await bloquear(C, '2046-01-01');
    await expect(anonimizar(worker(C), C.p)).rejects.toSatisfy(comCodigo('42501'));
    await em(worker(C), sql`update patients set anonimizar_apos = '2026-01-01' where id = ${C.p}`);
    await expect(anonimizar(C.ctx, C.p)).rejects.toSatisfy(comCodigo('42501'));
    // outro tenant: o paciente não é deste contexto
    const outro = await cenario();
    await expect(anonimizar(worker(outro), C.p)).rejects.toSatisfy(comCodigo('42501'));
  });

  it('no worker, com o titular vencido: justificativa vira o marcador, dados sem observacao, observacao nula, valores clínicos iguais; o marcador desliga', async () => {
    const C = await cenario();
    const a = await avaliacaoComVersao(C);
    const sem = await avaliar(C, NOVA);
    await bloquear(C, '2026-01-01');
    const [depois] = await naTransacao(worker(C), [
      sql`select app_anonimizar_avaliacoes(${C.p})`,
      sql`select coalesce(current_setting('app.avaliacao_anonimizando', true), '') as marcador`,
    ]);
    expect(depois.marcador).toBe('');
    const av = await lerAvaliacao(a.id);
    expect(av).toMatchObject({ observacao: null, peso_kg: '71.00', altura_cm: '170.0', metodo_composicao: 'nenhum', fase: 'adulto' });
    expect(await instante(sem.id)).toBe(sem.updated_at); // sem observação: nem tocada
    const { rows } = await owner.pool.query('select justificativa, dados from anthropometry_versoes where anthropometry_id = $1', [a.id]);
    expect(rows).toEqual([{ justificativa: MARCADOR, dados: { peso_kg: 70 } }]);
    // de novo: nada a fazer, sem erro
    await anonimizar(worker(C), C.p);
  });

  it('o marcador sozinho não basta: nutri → versão exigida; worker mudando peso_kg ou com o titular não vencido → 42501', async () => {
    const C = await cenario();
    const a = await avaliar(C, { ...NOVA, observacao: 'Texto livre' });
    const marcar = sql`select set_config('app.avaliacao_anonimizando', '1', true)`;
    await expect(naTransacao(C.ctx, [marcar, sql`update anthropometry set observacao = null where id = ${a.id}`])).rejects.toSatisfy(doGatilho(/versão/));
    await bloquear(C, '2046-01-01');
    await expect(naTransacao(worker(C), [marcar, sql`update anthropometry set observacao = null where id = ${a.id}`])).rejects.toSatisfy(doGatilho());
    await em(worker(C), sql`update patients set anonimizar_apos = '2026-01-01' where id = ${C.p}`);
    await expect(naTransacao(worker(C), [marcar, sql`update anthropometry set observacao = null, peso_kg = 72 where id = ${a.id}`])).rejects.toSatisfy(doGatilho());
    await expect(naTransacao(worker(C), [marcar, sql`update anthropometry set observacao = 'Outro texto' where id = ${a.id}`])).rejects.toSatisfy(doGatilho());
    await expect(em(worker(C), sql`update anthropometry set observacao = null where id = ${a.id}`)).rejects.toSatisfy(doGatilho()); // sem o marcador
    expect((await lerAvaliacao(a.id)).observacao).toBe('Texto livre');
    // com tudo junto (worker, marcador, titular vencido, só a observação a nula), o gatilho deixa passar
    await naTransacao(worker(C), [marcar, sql`update anthropometry set observacao = null where id = ${a.id}`]);
    expect((await lerAvaliacao(a.id)).observacao).toBeNull();
  });
});
