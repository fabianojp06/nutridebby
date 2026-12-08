import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import { makeDb } from '../../test/db';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../test/pacientes';
import { tarefaNoBanco } from '../../test/ia';
import { withTenant, type TenantContext } from '@/db/tenant';
import { CAMPOS_LIDOS_PELA_IA } from '@/modules/pacientes/antropometria-constantes';

/**
 * Plano 21B (spec §9, T1): o banco da leitura do relatório da balança — o ponteiro `ia_tarefas.laudo_path` (um dono só,
 * RN-644), a origem por valor de `anthropometry` (RN-651), o tipo `avaliacao_laudo` de `stored_files` e a política
 * `paciente_arquivos`. SQL cru com o papel do app: é o que o banco garante sozinho, sem o módulo.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

type Row = Record<string, unknown>;
const em = async (ctx: TenantContext, q: SQL): Promise<Row[]> => (await withTenant(ctx, (tx) => tx.execute(q), app.db)).rows as Row[];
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
const semContexto = async (q: SQL) => (await app.db.execute(q)).rows as Row[];

const erro = (e: unknown) => {
  const x = e as { code?: string; constraint?: string; message?: string; cause?: { code?: string; constraint?: string; message?: string } };
  return { code: x.code ?? x.cause?.code, constraint: x.constraint ?? x.cause?.constraint, message: x.cause?.message ?? x.message ?? '' };
};
const checkViolado = (nome: string) => (e: unknown) => erro(e).code === '23514' && erro(e).constraint === nome;
const unicoViolado = (nome: string) => (e: unknown) => erro(e).code === '23505' && erro(e).constraint === nome;
/** 42501 do gatilho (mensagem própria), não da RLS nem da permissão. */
const doGatilho = (trecho?: RegExp) => (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && !/row-level security|permission denied/.test(message) && (!trecho || trecho.test(message));
};
const recusaDaRls = (e: unknown) => erro(e).code === '42501' && /row-level security/.test(erro(e).message);

const lista = (vals: unknown[]) => sql.join(vals.map((v) => sql`${v}`), sql`, `);
const colunas = (nomes: string[]) => sql.join(nomes.map((n) => sql.identifier(n)), sql`, `);

type Cenario = TenantDeTeste & { p: string };
async function cenario(): Promise<Cenario> {
  const T = await novoTenant(app.db);
  return { ...T, p: (await novoPaciente(app.db, T.ctx)).id };
}

const guardar = async (C: Cenario, tipo: 'avaliacao_laudo' | 'avaliacao_foto' | 'avaliacao_anexo', paciente = C.p, tenant = C.tenantId, ctx = C.ctx) => {
  const caminho = `${tenant}/${tipo}/${randomUUID()}.pdf`;
  await em(
    ctx,
    sql`insert into stored_files (tenant_id, patient_id, tipo, caminho, bytes, mime) values (${tenant}, ${paciente}, ${tipo}, ${caminho}, 10, 'application/pdf')`,
  );
  return caminho;
};

const tarefa = (C: Cenario, laudo: string | null, o: Record<string, unknown> = {}) =>
  tarefaNoBanco(app.db, C.ctx, C.p, null, { tipo: 'leitura_bioimpedancia', status: 'na_fila', laudoPath: laudo, ...o } as never);

const setTarefa = (C: Cenario, id: string, set: string, params: unknown[] = []) =>
  em(C.ctx, sql.raw(`update ia_tarefas set ${set} where id = '${id}'`.replace(/\$(\d)/g, (_, i) => `'${String(params[Number(i) - 1])}'`)));

const BIA = { metodo_composicao: 'bioimpedancia', fase: 'adulto', perc_gordura: 22.5 };
const avaliacaoSql = (C: Cenario, extra: Record<string, unknown> = {}, paciente = C.p) => {
  const v: Record<string, unknown> = { tenant_id: C.tenantId, patient_id: paciente, data: '2026-11-01', peso_kg: 70, altura_cm: 170, ...extra };
  return sql`insert into anthropometry (${colunas(Object.keys(v))}) values (${lista(Object.values(v))}) returning *`;
};
const bioimpedancia = (o: Record<string, unknown>) => JSON.stringify({ perc_gordura: 22.5, massa_gorda_kg: 15.8, ...o });
const comOrigem = (tarefaId: string, campos: string[], extra: Record<string, unknown> = {}) => ({
  ...BIA,
  bioimpedancia: bioimpedancia({}),
  bia_ia_tarefa_id: tarefaId,
  bia_ia_campos: `{${campos.join(',')}}`,
  bia_ia_conferido_por: randomUUID(),
  bia_ia_conferido_em: '2000-01-01T00:00:00Z',
  ...extra,
});

describe('ia_tarefas.laudo_path (CHECKs e índice)', () => {
  it('relatório em tarefa de leitura de exame → 23514', async () => {
    const C = await cenario();
    const f = await guardar(C, 'avaliacao_laudo');
    await expect(tarefaNoBanco(app.db, C.ctx, C.p, null, { laudoPath: f })).rejects.toSatisfy(checkViolado('ia_tarefas_laudo_so_bia'));
  });

  it.each(['na_fila', 'processando', 'pronta'] as const)('leitura_bioimpedancia %s sem ponteiro → 23514', async (status) => {
    const C = await cenario();
    await expect(tarefa(C, null, { status })).rejects.toSatisfy(checkViolado('ia_tarefas_bia_com_laudo'));
  });

  it('aplicada com ponteiro → 23514; aplicada sem ponteiro passa', async () => {
    const C = await cenario();
    const f = await guardar(C, 'avaliacao_laudo');
    await expect(tarefa(C, f, { status: 'aplicada', linhasAplicadas: 3 })).rejects.toSatisfy(checkViolado('ia_tarefas_aplicada_sem_laudo'));
    await expect(tarefa(C, null, { status: 'aplicada', linhasAplicadas: 3 })).resolves.toBeTruthy();
  });

  it('dois pendentes do mesmo paciente → 23505; de outro paciente passa', async () => {
    const C = await cenario();
    await tarefa(C, await guardar(C, 'avaliacao_laudo'));
    await expect(tarefa(C, await guardar(C, 'avaliacao_laudo'), { status: 'falhou', erro: 'x' })).rejects.toSatisfy(unicoViolado('ia_tarefas_um_relatorio_pendente_idx'));
    const outro = (await novoPaciente(app.db, C.ctx)).id;
    const f2 = await guardar(C, 'avaliacao_laudo', outro);
    await expect(tarefaNoBanco(app.db, C.ctx, outro, null, { tipo: 'leitura_bioimpedancia', laudoPath: f2 } as never)).resolves.toBeTruthy();
  });

  it('o mesmo caminho em duas tarefas → 23505 (UNIQUE)', async () => {
    const C = await cenario();
    const f = await guardar(C, 'avaliacao_laudo');
    await tarefa(C, f);
    const outro = (await novoPaciente(app.db, C.ctx)).id;
    await expect(tarefaNoBanco(app.db, C.ctx, outro, null, { tipo: 'leitura_bioimpedancia', laudoPath: f } as never)).rejects.toSatisfy((e) => erro(e).code === '23505' || doGatilho()(e));
  });
});

describe('gatilho ia_tarefas_laudo', () => {
  it('ponteiro para avaliacao_foto, avaliacao_anexo, outro paciente ou outro tenant → 42501', async () => {
    const C = await cenario();
    await expect(tarefa(C, await guardar(C, 'avaliacao_foto'))).rejects.toSatisfy(doGatilho());
    await expect(tarefa(C, await guardar(C, 'avaliacao_anexo'))).rejects.toSatisfy(doGatilho());
    const outro = (await novoPaciente(app.db, C.ctx)).id;
    await expect(tarefa(C, await guardar(C, 'avaliacao_laudo', outro))).rejects.toSatisfy(doGatilho());
    const D = await cenario();
    await expect(tarefa(C, await guardar(D, 'avaliacao_laudo'))).rejects.toSatisfy((e) => erro(e).code === '42501');
  });

  it('ponteiro para um caminho que já está em anthropometry_files → 42501', async () => {
    const C = await cenario();
    const av = (await em(C.ctx, avaliacaoSql(C, { metodo_composicao: 'nenhum', fase: 'adulto' })))[0];
    const f = await guardar(C, 'avaliacao_laudo');
    await em(
      C.ctx,
      sql`insert into anthropometry_files (tenant_id, patient_id, anthropometry_id, tipo, arquivo_path, formato, bytes, criado_por)
          values (${C.tenantId}, ${C.p}, ${av.id}, 'laudo_equipamento', ${f}, 'pdf', 10, ${randomUUID()})`,
    );
    await expect(tarefa(C, f)).rejects.toSatisfy(doGatilho(/já é laudo/));
  });

  it('troca de ponteiro (não nulo → outro) → 42501; ir a nulo nos estados finais passa', async () => {
    const C = await cenario();
    const f1 = await guardar(C, 'avaliacao_laudo');
    const id = await tarefa(C, f1);
    const f2 = await guardar(C, 'avaliacao_laudo');
    await expect(setTarefa(C, id, `laudo_path = '${f2}'`)).rejects.toSatisfy(doGatilho(/não muda de relatório/));
    for (const status of ['cancelada', 'descartada', 'expirada'] as const) {
      const D = await cenario();
      const t = await tarefa(D, await guardar(D, 'avaliacao_laudo'), { status });
      await expect(setTarefa(D, t, 'laudo_path = null')).resolves.toBeDefined();
    }
    const E = await cenario();
    const t = await tarefa(E, await guardar(E, 'avaliacao_laudo'), { status: 'falhou', erro: 'x' });
    await expect(setTarefa(E, t, 'laudo_path = null')).resolves.toBeDefined();
  });

  it('contexto vazio e worker inserindo com ponteiro → 42501; o UPDATE sem efeito passa', async () => {
    const C = await cenario();
    const f = await guardar(C, 'avaliacao_laudo');
    const ins = (id = randomUUID()) =>
      sql`insert into ia_tarefas (id, tenant_id, patient_id, tipo, status, pedido_por, modelo, prompt_versao, reserva_micro_usd, laudo_path)
          values (${id}, ${C.tenantId}, ${C.p}, 'leitura_bioimpedancia', 'na_fila', ${randomUUID()}, 'm', 'p', 0, ${f})`;
    await expect(semContexto(ins())).rejects.toSatisfy(doGatilho());
    await expect(em(worker(C), ins())).rejects.toSatisfy(doGatilho());
    const id = await tarefa(C, f);
    await expect(setTarefa(C, id, `laudo_path = '${f}'`)).resolves.toBeDefined();
  });

  it('paciente → recusa da RLS (não a do gatilho)', async () => {
    const C = await cenario();
    const f = await guardar(C, 'avaliacao_laudo');
    const ctxP = ctxPaciente(C.tenantId, C.p);
    await expect(
      em(
        ctxP,
        sql`insert into ia_tarefas (tenant_id, patient_id, tipo, status, pedido_por, modelo, prompt_versao, reserva_micro_usd, laudo_path)
            values (${C.tenantId}, ${C.p}, 'leitura_bioimpedancia', 'na_fila', ${randomUUID()}, 'm', 'p', 0, ${f})`,
      ),
    ).rejects.toSatisfy(recusaDaRls);
  });
});

describe('ia_tarefas_sem_apagar', () => {
  async function anonimizar(C: Cenario) {
    await owner.pool.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2000-01-01' where id = $1`, [C.p]);
    await owner.pool.query(`update patients set anonimizado_em = now() where id = $1`, [C.p]);
  }

  it('worker com titular anonimizado apaga a tarefa SEM ponteiro (como hoje)', async () => {
    const C = await cenario();
    const id = await tarefa(C, null, { status: 'falhou', erro: 'x' });
    await anonimizar(C);
    await em(worker(C), sql`delete from ia_tarefas where id = ${id}`);
    expect((await owner.pool.query('select 1 from ia_tarefas where id = $1', [id])).rowCount).toBe(0);
  });

  it('com ponteiro → 42501 para todo papel, e o DELETE por paciente desfaz a transação', async () => {
    const C = await cenario();
    const f = await guardar(C, 'avaliacao_laudo');
    const id = await tarefa(C, f, { status: 'falhou', erro: 'x' });
    await anonimizar(C);
    await expect(em(worker(C), sql`delete from ia_tarefas where id = ${id}`)).rejects.toSatisfy(doGatilho(/relatório pendente/));
    await expect(em(C.ctx, sql`delete from ia_tarefas where id = ${id}`)).rejects.toSatisfy((e) => erro(e).code === '42501');
    // a imagem anterior: o DELETE por paciente depois de outras escritas na mesma transação
    await expect(
      naTransacao(worker(C), [sql`update patients set updated_at = now() where id = ${C.p}`, sql`delete from ia_tarefas where patient_id = ${C.p}`]),
    ).rejects.toSatisfy(doGatilho());
    expect((await owner.pool.query('select 1 from ia_tarefas where id = $1', [id])).rowCount).toBe(1);
  });
});

describe('anthropometry_files_regras (um dono só)', () => {
  const arquivo = (C: Cenario, av: unknown, caminho: string, tipo: 'laudo_equipamento' | 'foto' | 'anexo') =>
    sql`insert into anthropometry_files (tenant_id, patient_id, anthropometry_id, tipo, posicao, arquivo_path, formato, bytes, concordancia_em, criado_por)
        values (${C.tenantId}, ${C.p}, ${av}, ${tipo}, ${tipo === 'foto' ? 'frente' : null}, ${caminho}, ${tipo === 'foto' ? 'jpg' : 'pdf'}, 10,
                ${tipo === 'foto' ? '2000-01-01T00:00:00Z' : null}, ${randomUUID()}) returning *`;

  it('laudo com avaliacao_laudo e com avaliacao_anexo passam; anexo comum só com avaliacao_anexo', async () => {
    const C = await cenario();
    const av = async () => (await em(C.ctx, avaliacaoSql(C, { metodo_composicao: 'nenhum', fase: 'adulto' })))[0].id;
    await expect(em(C.ctx, arquivo(C, await av(), await guardar(C, 'avaliacao_laudo'), 'laudo_equipamento'))).resolves.toBeDefined();
    await expect(em(C.ctx, arquivo(C, await av(), await guardar(C, 'avaliacao_anexo'), 'laudo_equipamento'))).resolves.toBeDefined();
    await expect(em(C.ctx, arquivo(C, await av(), await guardar(C, 'avaliacao_anexo'), 'anexo'))).resolves.toBeDefined();
    await expect(em(C.ctx, arquivo(C, await av(), await guardar(C, 'avaliacao_laudo'), 'anexo'))).rejects.toSatisfy(doGatilho());
    await expect(em(C.ctx, arquivo(C, await av(), await guardar(C, 'avaliacao_laudo'), 'foto'))).rejects.toSatisfy(doGatilho());
    await expect(em(C.ctx, arquivo(C, await av(), await guardar(C, 'avaliacao_foto'), 'foto'))).resolves.toBeDefined();
  });

  it('laudo cujo caminho ainda está em ia_tarefas.laudo_path → 42501', async () => {
    const C = await cenario();
    const f = await guardar(C, 'avaliacao_laudo');
    await tarefa(C, f);
    const av = (await em(C.ctx, avaliacaoSql(C, { metodo_composicao: 'nenhum', fase: 'adulto' })))[0].id;
    await expect(em(C.ctx, arquivo(C, av, f, 'laudo_equipamento'))).rejects.toSatisfy(doGatilho(/ainda é de uma tarefa/));
  });

  it('passagem do ponteiro: INSERT da avaliação → UPDATE da tarefa → INSERT do laudo passa; ordem invertida → 42501', async () => {
    const C = await cenario();
    const f = await guardar(C, 'avaliacao_laudo');
    const id = await tarefa(C, f, { status: 'pronta', resultado: SUGESTAO as never });
    const idAv = randomUUID();
    await naTransacao(C.ctx, [
      avaliacaoSql(C, { id: idAv, ...comOrigem(id, ['perc_gordura']) }),
      sql`update ia_tarefas set status = 'aplicada', linhas_aplicadas = 1, resultado = null, encerrado_em = now(), laudo_path = null where id = ${id}`,
      arquivo(C, idAv, f, 'laudo_equipamento'),
    ]);
    expect((await owner.pool.query('select 1 from anthropometry_files where arquivo_path = $1', [f])).rowCount).toBe(1);

    const D = await cenario();
    const g = await guardar(D, 'avaliacao_laudo');
    await tarefa(D, g);
    const idAv2 = randomUUID();
    await expect(
      naTransacao(D.ctx, [avaliacaoSql(D, { id: idAv2, metodo_composicao: 'nenhum', fase: 'adulto' }), arquivo(D, idAv2, g, 'laudo_equipamento')]),
    ).rejects.toSatisfy(doGatilho());
  });
});

/** A sugestão da tarefa `pronta` (PR 2, item 3 da revisão): as linhas `ok` dos valores que os testes gravam e o equipamento. */
const SUGESTAO = {
  tipo: 'bioimpedancia', versao: 1, equipamento: 'Modelo X1', dataMedicao: null,
  linhas: [
    { id: 'perc_gordura', situacao: 'ok', valor: 22.5, texto: '22,5', unidade: '%', pagina: 1 },
    { id: 'massa_gorda_kg', situacao: 'ok', valor: 15.8, texto: '15,8', unidade: 'kg', pagina: 1 },
    { id: 'peso_kg', situacao: 'ok', valor: 70, texto: '70', unidade: 'kg', pagina: 1 },
    { id: 'agua_kg', situacao: 'ambiguo', texto: '1.234', unidade: 'kg', pagina: 1 },
  ],
};
describe('gatilho anthropometry_origem_ia', () => {
  const pronta = async (C: Cenario, o: Record<string, unknown> = {}) => tarefa(C, await guardar(C, 'avaliacao_laudo'), { status: 'pronta', resultado: SUGESTAO, ...o });

  it('INSERT pela nutri com tarefa pronta do mesmo paciente: grava conferido_por/em da sessão e do relógio', async () => {
    const C = await cenario();
    const id = await pronta(C);
    const [a] = await em(C.ctx, avaliacaoSql(C, comOrigem(id, ['perc_gordura', 'massa_gorda_kg'])));
    expect(a.bia_ia_conferido_por).toBe(C.ctx.actorUserId);
    expect(a.bia_ia_conferido_por).not.toBeNull();
    expect(new Date(String(a.bia_ia_conferido_em)).getFullYear()).toBeGreaterThan(2020);
  });

  it('tarefa de outro paciente, não pronta ou vencida → 42501', async () => {
    const C = await cenario();
    const outro = (await novoPaciente(app.db, C.ctx)).id;
    const deOutro = await tarefaNoBanco(app.db, C.ctx, outro, null, { tipo: 'leitura_bioimpedancia', status: 'pronta', resultado: SUGESTAO, laudoPath: await guardar(C, 'avaliacao_laudo', outro) } as never);
    await expect(em(C.ctx, avaliacaoSql(C, comOrigem(deOutro, ['perc_gordura'])))).rejects.toSatisfy(doGatilho(/inválida/));
    const naFila = await tarefa(C, await guardar(C, 'avaliacao_laudo'), { status: 'processando' });
    const D = await cenario();
    await expect(em(D.ctx, avaliacaoSql(D, comOrigem(naFila, ['perc_gordura'])))).rejects.toSatisfy(doGatilho(/inválida/));
    const E = await cenario();
    const vencida = await pronta(E, { expiraEm: new Date(Date.now() - 60_000) });
    await expect(em(E.ctx, avaliacaoSql(E, comOrigem(vencida, ['perc_gordura'])))).rejects.toSatisfy(doGatilho(/inválida/));
    const F = await cenario();
    const outroTipo = await tarefaNoBanco(app.db, F.ctx, F.p, null, { status: 'pronta', resultado: SUGESTAO } as never);
    await expect(em(F.ctx, avaliacaoSql(F, comOrigem(outroTipo, ['perc_gordura'])))).rejects.toSatisfy(doGatilho(/inválida/));
  });

  it('id sem valor gravado → 42501; id fora da lista → 23514; método diferente de bioimpedancia → 23514', async () => {
    const C = await cenario();
    const id = await pronta(C);
    await expect(em(C.ctx, avaliacaoSql(C, comOrigem(id, ['agua_kg'])))).rejects.toSatisfy(doGatilho(/sem valor/));
    await expect(em(C.ctx, avaliacaoSql(C, comOrigem(id, ['jejum'], { bioimpedancia: bioimpedancia({ jejum: 'sim' }) })))).rejects.toSatisfy(checkViolado('anthropometry_bia_ia_campos'));
    await expect(
      em(C.ctx, avaliacaoSql(C, comOrigem(id, ['peso_kg'], { metodo_composicao: 'nenhum', perc_gordura: null, bioimpedancia: '{}' }))),
    ).rejects.toSatisfy(checkViolado('anthropometry_bia_ia_metodo'));
  });

  it('PR 2, item 3: só vale para o valor da sugestão — valor diferente, linha não `ok`, id sem linha e equipamento diferente → 42501', async () => {
    const C = await cenario();
    const id = await pronta(C);
    // o mesmo valor da sugestão passa (peso_kg e equipamento também)
    await expect(em(C.ctx, avaliacaoSql(C, comOrigem(id, ['perc_gordura', 'massa_gorda_kg'])))).resolves.toBeDefined();
    const D = await cenario();
    const t2 = await pronta(D);
    await expect(em(D.ctx, avaliacaoSql(D, comOrigem(t2, ['peso_kg', 'equipamento'], { bioimpedancia: bioimpedancia({ equipamento: 'Modelo X1' }) })))).resolves.toBeDefined();
    // valor digitado diferente do da sugestão, com a marca
    const E = await cenario();
    const t3 = await pronta(E);
    await expect(em(E.ctx, avaliacaoSql(E, comOrigem(t3, ['perc_gordura'], { perc_gordura: 23.1, bioimpedancia: bioimpedancia({ perc_gordura: 23.1 }) })))).rejects.toSatisfy(doGatilho(/não é o da sugestão/));
    // linha que não é `ok` (ambígua) e id sem linha na sugestão
    await expect(em(E.ctx, avaliacaoSql(E, comOrigem(t3, ['agua_kg'], { bioimpedancia: bioimpedancia({ agua_kg: 1234 }) })))).rejects.toSatisfy(doGatilho(/não é o da sugestão/));
    await expect(em(E.ctx, avaliacaoSql(E, comOrigem(t3, ['peso_osseo_kg'], { bioimpedancia: bioimpedancia({ peso_osseo_kg: 3 }) })))).rejects.toSatisfy(doGatilho(/não é o da sugestão/));
    // equipamento diferente do da sugestão
    await expect(em(E.ctx, avaliacaoSql(E, comOrigem(t3, ['equipamento'], { bioimpedancia: bioimpedancia({ equipamento: 'Outro modelo' }) })))).rejects.toSatisfy(doGatilho(/não é o da sugestão/));
    // tarefa sem sugestão (resultado vazio) nunca dá origem
    const F = await cenario();
    const vazia = await pronta(F, { resultado: {} });
    await expect(em(F.ctx, avaliacaoSql(F, comOrigem(vazia, ['perc_gordura'])))).rejects.toSatisfy(doGatilho(/não é o da sugestão/));
  });

  it('worker e contexto vazio com origem → 42501', async () => {
    const C = await cenario();
    const id = await pronta(C);
    await expect(em(worker(C), avaliacaoSql(C, comOrigem(id, ['perc_gordura'])))).rejects.toSatisfy(doGatilho());
    await expect(semContexto(avaliacaoSql(C, comOrigem(id, ['perc_gordura'])))).rejects.toSatisfy(doGatilho());
  });

  describe('UPDATE', () => {
    /** Uma avaliação com origem em perc_gordura e massa_gorda_kg; o UPDATE exige a versão na mesma transação (AF-D57). */
    async function comAvaliacao() {
      const C = await cenario();
      const id = await pronta(C);
      const [a] = await em(C.ctx, avaliacaoSql(C, comOrigem(id, ['perc_gordura', 'massa_gorda_kg'])));
      return { C, tarefaId: id, avId: a.id as string };
    }
    const versao = (C: Cenario, av: string, n: number) =>
      sql`insert into anthropometry_versoes (tenant_id, patient_id, anthropometry_id, versao, dados, justificativa, alterado_por, alterado_em)
          values (${C.tenantId}, ${C.p}, ${av}, ${n}, '{}', 'Correção', ${randomUUID()}, now())`;
    const editar = (C: Cenario, av: string, set: string, n = 1) => naTransacao(C.ctx, [versao(C, av, n), sql.raw(`update anthropometry set ${set} where id = '${av}'`)]);
    const origem = async (av: string) => (await owner.pool.query('select bia_ia_tarefa_id, bia_ia_campos, bia_ia_conferido_por, bia_ia_conferido_em from anthropometry where id = $1', [av])).rows[0] as Row;

    it('mudar perc_gordura tira o id sozinho; mudar o único id leva as 4 colunas a nulo', async () => {
      const { C, avId } = await comAvaliacao();
      await editar(C, avId, `perc_gordura = 23.1, bioimpedancia = '${bioimpedancia({ perc_gordura: 23.1 })}'`);
      expect((await origem(avId)).bia_ia_campos).toEqual(['massa_gorda_kg']);
      await editar(C, avId, `bioimpedancia = '${bioimpedancia({ perc_gordura: 23.1, massa_gorda_kg: 16.2 })}'`, 2);
      const o = await origem(avId);
      expect(o).toEqual({ bia_ia_tarefa_id: null, bia_ia_campos: null, bia_ia_conferido_por: null, bia_ia_conferido_em: null });
    });

    it('mudar valor de campo fora da lista mantém a origem; trocar o método a tira', async () => {
      const { C, avId } = await comAvaliacao();
      await editar(C, avId, `peso_kg = 71`);
      expect((await origem(avId)).bia_ia_campos).toEqual(['massa_gorda_kg', 'perc_gordura']);
      await editar(C, avId, `metodo_composicao = 'nenhum', perc_gordura = null, bioimpedancia = '{}'`, 2);
      expect((await origem(avId)).bia_ia_tarefa_id).toBeNull();
    });

    it('trocar o método para fora da bioimpedância com o peso (id da origem) igual não deixa origem de pé', async () => {
      const C = await cenario();
      const id = await pronta(C);
      const [a] = await em(C.ctx, avaliacaoSql(C, comOrigem(id, ['peso_kg'])));
      await editar(C, a.id as string, `metodo_composicao = 'nenhum', perc_gordura = null, bioimpedancia = '{}'`);
      expect((await origem(a.id as string)).bia_ia_tarefa_id).toBeNull();
    });

    it('acrescentar id, trocar a tarefa ou a conferência → 42501; a origem não nasce na edição', async () => {
      const { C, avId, tarefaId } = await comAvaliacao();
      await expect(editar(C, avId, `bia_ia_campos = '{perc_gordura,massa_gorda_kg,agua_kg}'`)).rejects.toSatisfy(doGatilho(/só pode encolher/));
      await expect(editar(C, avId, `bia_ia_tarefa_id = '${randomUUID()}'`)).rejects.toSatisfy(doGatilho(/só pode encolher/));
      await expect(editar(C, avId, `bia_ia_conferido_em = '2001-01-01'`)).rejects.toSatisfy(doGatilho(/só pode encolher/));
      expect(tarefaId).toBeTruthy();
      const D = await cenario();
      const t = await pronta(D);
      const [b] = await em(D.ctx, avaliacaoSql(D, { ...BIA, bioimpedancia: bioimpedancia({}) }));
      await expect(
        editar(D, b.id as string, `bia_ia_tarefa_id = '${t}', bia_ia_campos = '{perc_gordura}', bia_ia_conferido_por = '${randomUUID()}', bia_ia_conferido_em = now()`),
      ).rejects.toSatisfy(doGatilho(/não nasce na edição/));
    });

    it('UPDATE sem efeito passa', async () => {
      const { C, avId } = await comAvaliacao();
      await expect(em(C.ctx, sql.raw(`update anthropometry set peso_kg = peso_kg where id = '${avId}'`))).resolves.toBeDefined();
      expect((await origem(avId)).bia_ia_campos).toEqual(['massa_gorda_kg', 'perc_gordura']);
    });
  });
});

describe('paciente_arquivos e stored_files_tipo_valido', () => {
  it('a sessão de paciente lê 0 linhas de avaliacao_laudo e continua lendo os tipos de hoje', async () => {
    const C = await cenario();
    await guardar(C, 'avaliacao_laudo');
    const caminho = `${C.tenantId}/diario_foto/${randomUUID()}.jpg`;
    await em(C.ctx, sql`insert into stored_files (tenant_id, patient_id, tipo, caminho, bytes, mime) values (${C.tenantId}, ${C.p}, 'diario_foto', ${caminho}, 10, 'image/jpeg')`);
    const lidas = await em(ctxPaciente(C.tenantId, C.p), sql`select tipo from stored_files where patient_id = ${C.p}`);
    expect(lidas.map((l) => l.tipo)).toEqual(['diario_foto']);
    const logo = `${C.tenantId}/logo/${randomUUID()}.png`;
    await owner.pool.query(`insert into stored_files (tenant_id, tipo, caminho, bytes, mime) values ($1, 'logo', $2, 10, 'image/png')`, [C.tenantId, logo]);
    expect((await em(ctxPaciente(C.tenantId, C.p), sql`select 1 from stored_files where caminho = ${logo}`)).length).toBe(1);
  });

  it('o tipo novo passa e um tipo inventado → 23514', async () => {
    const C = await cenario();
    await expect(guardar(C, 'avaliacao_laudo')).resolves.toBeTruthy();
    await expect(
      em(C.ctx, sql`insert into stored_files (tenant_id, patient_id, tipo, caminho, bytes, mime) values (${C.tenantId}, ${C.p}, 'inventado', ${randomUUID()}, 10, 'x/y')`),
    ).rejects.toSatisfy(checkViolado('stored_files_tipo_valido'));
  });
});

describe('ia_autorizacoes_usos', () => {
  // pelo dono do banco (migração/seed): o app só grava por funções do módulo; aqui só o CHECK interessa
  const aut = (C: Cenario, usos: string[]) =>
    owner.pool.query(
      `insert into ia_autorizacoes (tenant_id, patient_id, evento, versao, usos, destino, canal, email_hmac)
       values ($1, $2, 'autorizou', '1.2', $3::text[], 'teste', 'link', 'hmac-de-teste')`,
      [C.tenantId, C.p, `{${usos.join(',')}}`],
    );
  it('os 4 usos passam, o uso inventado → 23514 e os 3 de hoje continuam válidos', async () => {
    const C = await cenario();
    await expect(aut(C, ['leitura_laudos', 'resumo_historico', 'rascunho_plano'])).resolves.toBeDefined();
    await expect(aut(C, ['leitura_laudos', 'resumo_historico', 'rascunho_plano', 'leitura_bioimpedancia'])).resolves.toBeDefined();
    await expect(aut(C, ['uso_inventado'])).rejects.toSatisfy(checkViolado('ia_autorizacoes_usos'));
  });
  it('PR 2, item 2 da revisão: o uso novo só nas versões 1.2 em diante — 0.1, 1.0 e 1.1 com ele → 23514 (ia_autorizacoes_bia_so_1_2)', async () => {
    const C = await cenario();
    const quatro = '{leitura_laudos,resumo_historico,rascunho_plano,leitura_bioimpedancia}';
    const com = (versao: string, usos: string) =>
      owner.pool.query(
        `insert into ia_autorizacoes (tenant_id, patient_id, evento, versao, usos, destino, canal, email_hmac) values ($1, $2, 'autorizou', $3, $4::text[], 'teste', 'link', 'hmac-de-teste')`,
        [C.tenantId, C.p, versao, usos],
      );
    for (const v of ['0.1-provisorio', '1.0', '1.1']) await expect(com(v, quatro), v).rejects.toSatisfy(checkViolado('ia_autorizacoes_bia_so_1_2'));
    await expect(com('1.2', quatro)).resolves.toBeDefined();
    await expect(com('1.1', '{leitura_laudos,resumo_historico,rascunho_plano}')).resolves.toBeDefined();
    await expect(com('1.3', quatro)).resolves.toBeDefined();
  });
});

describe('listas', () => {
  it('CAMPOS_LIDOS_PELA_IA é igual à lista do CHECK anthropometry_bia_ia_campos (lida da migration gerada)', () => {
    const sqlMig = readFileSync('drizzle/0158_leitura_bioimpedancia.sql', 'utf8');
    const m = /"anthropometry_bia_ia_campos" CHECK[^;]*?array\[([^\]]*)\]/.exec(sqlMig);
    expect(m).not.toBeNull();
    const doCheck = [...(m![1] ?? '').matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
    expect([...doCheck].sort()).toEqual([...CAMPOS_LIDOS_PELA_IA].sort());
    expect(doCheck.length).toBe(14);
  });
});
