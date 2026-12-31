import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aprovadoComCodigo, carregarBiblioteca, planoFicticioA } from '../../../test/biblioteca';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { mealItems, mealPlans, meals, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { salvarCalculo } from '@/modules/pacientes/gasto-energetico';
import { totalDoDia } from '@/modules/plano-alimentar/calculo';
import { carregarPlano } from '@/modules/plano-alimentar/carregar';
import { MSG_PLANO } from '@/modules/plano-alimentar/constantes';
import { PlanoError } from '@/modules/plano-alimentar/erros';
import { contextoDoPaciente } from '@/modules/plano-alimentar/meta';
import { criarRascunho, salvarRascunho } from '@/modules/plano-alimentar/rascunho';
import { previaDaBiblioteca } from './consulta';
import { MSG_BIBLIOTECA } from './ficha';
import { copiarParaModelos, usarNoPaciente } from './usar';

// Banco próprio (clone): o contador é por plano e os testes retiram planos.
const owner = bancoProprioParaDdl();
const app = makeDb(owner.appUrl);
afterAll(() => app.pool.end());
const AGORA = new Date('2026-10-02T01:00:00Z'); // ainda 01/10 em Brasília
const deps = { db: app.db, now: AGORA };
const FUSO = 'America/Sao_Paulo';

const comMedida = () => {
  const p = planoFicticioA();
  // 2 colheres cheias de arroz = 50 g (o gerador não confere a medida: isso é do `conferirPlano`)
  p.refeicoes[0].observacao = 'Observação fictícia.';
  p.refeicoes[0].itens[0].medida = { nome: 'colher', plural: 'colheres', gramas: 25, qtd: 2 };
  return p;
};
const CODIGO = 'uso-a';

let T: TenantDeTeste;
beforeAll(async () => {
  T = await novoTenant(app.db);
  await carregarBiblioteca(owner.pool, [aprovadoComCodigo(comMedida(), CODIGO), aprovadoComCodigo(planoFicticioA(), 'uso-retirado'), aprovadoComCodigo(comMedida(), 'uso-muda')]);
});

const usos = async (codigo: string) =>
  (await owner.pool.query(`select u.dia::text, u.acao, u.total from biblioteca_usos u join biblioteca_planos p on p.id = u.plano_id where p.codigo = $1 order by u.acao`, [codigo])).rows;
const planosDe = (patientId: string) => withTenant(T.ctx, (tx) => tx.select().from(mealPlans).where(eq(mealPlans.patientId, patientId)), app.db);
const paciente = () => novoPaciente(app.db, T.ctx);
/** O conteúdo copiado, sem os ids (que são novos a cada cópia). */
const retrato = async (planId: string) => {
  const p = (await carregarPlano(T.ctx, planId, app.db))!;
  return p.refeicoes.map((r) => ({
    nome: r.nome,
    horario: r.horario,
    observacao: r.observacao,
    itens: r.itens.map((i) => [i.foodId, i.quantidadeG, i.medidaCaseiraTxt, i.substituiItemId === null ? null : r.itens.findIndex((x) => x.id === i.substituiItemId)]),
  }));
};

describe('usar no paciente', () => {
  it('cria o rascunho com refeições, itens, medidas, substituições religadas e orientações, o selo, a origem e conta o uso', async () => {
    const p = await paciente();
    const { id } = await usarNoPaciente(T.ctx, CODIGO, p.id, FUSO, deps);
    const plano = (await carregarPlano(T.ctx, id, app.db))!;
    expect(plano).toMatchObject({
      patientId: p.id, status: 'rascunho', versao: 1, modo: 'calculado', titulo: 'PLANO FICTÍCIO DE TESTE A (não usar)', orientacoes: 'Texto fictício de teste.',
      metaKcal: null, energyCalcId: null, mostrarCalorias: false, iaOrigemEm: AGORA.toISOString(),
      biblioteca: { codigo: CODIGO, titulo: 'PLANO FICTÍCIO DE TESTE A (não usar)', versao: 1 },
    });
    const fonte = comMedida();
    expect(plano.refeicoes.map((r) => [r.nome, r.horario, r.observacao])).toEqual(fonte.refeicoes.map((r) => [r.nome, r.horario, r.observacao]));
    const cafe = plano.refeicoes[0].itens;
    expect(cafe[0]).toMatchObject({ quantidadeG: 50, medidaCaseiraTxt: '2 colheres', medida: { nome: 'colher', plural: 'colheres', gramas: 25, qtd: 2 }, substituiItemId: null });
    expect(cafe.filter((i) => i.substituiItemId === cafe[0].id).map((i) => i.quantidadeG)).toEqual([150]);
    expect(plano.refeicoes.flatMap((r) => r.itens)).toHaveLength(fonte.refeicoes.flatMap((r) => r.itens.flatMap((i) => [i, ...i.substituicoes])).length);
    const previa = (await previaDaBiblioteca(CODIGO, app.db))!;
    expect(totalDoDia(plano.refeicoes)).toEqual(previa.totais);
    expect((await withTenant(T.ctx, (tx) => tx.select({ v: mealPlans.bibliotecaVersao }).from(mealPlans).where(eq(mealPlans.id, id)), app.db))[0].v).toBe(1);
    expect(await usos(CODIGO)).toEqual([{ dia: '2026-10-01', acao: 'paciente', total: 1 }]);
    // as linhas levam o paciente (RLS do portal)
    const linhas = await withTenant(T.ctx, (tx) => tx.select({ p: mealItems.patientId }).from(mealItems).where(eq(mealItems.planId, id)), app.db);
    expect(new Set(linhas.map((l) => l.p))).toEqual(new Set([p.id]));
  });

  it('a meta e o cálculo vêm do cálculo mais recente do paciente, nunca da energia de referência', async () => {
    const p = await paciente();
    await salvarCalculo(T.ctx, T.tenant, p.id, { formula: 'mifflin', pesoKg: '90', alturaCm: '180', fator: '1,55' }, { db: app.db, now: new Date('2026-09-01T12:00:00Z') });
    const recente = await salvarCalculo(T.ctx, T.tenant, p.id, { formula: 'mifflin', pesoKg: '60', alturaCm: '165', fator: '1,55' }, { db: app.db });
    const [oferecido] = (await contextoDoPaciente(T.ctx, p.id, FUSO, app.db)).calculos;
    const { id } = await usarNoPaciente(T.ctx, CODIGO, p.id, FUSO, deps);
    expect(await carregarPlano(T.ctx, id, app.db)).toMatchObject({ energyCalcId: recente.id, metaKcal: oferecido.kcal });
    expect(oferecido.kcal).not.toBe(1320);
  });

  it('com objetivo no cálculo, a meta é a energia para o objetivo, não o gasto total', async () => {
    const p = await paciente();
    const calculo = await salvarCalculo(T.ctx, T.tenant, p.id, { formula: 'mifflin', pesoKg: '60', alturaCm: '165', fator: '1,55', objetivo: { pesoDesejadoKg: '55', prazoDias: '90' } }, { db: app.db });
    const [oferecido] = (await contextoDoPaciente(T.ctx, p.id, FUSO, app.db)).calculos;
    expect(oferecido.kcal).toBe(calculo.objetivo);
    expect(oferecido.kcal).not.toBe(calculo.get);
    const { id } = await usarNoPaciente(T.ctx, CODIGO, p.id, FUSO, deps);
    expect(await carregarPlano(T.ctx, id, app.db)).toMatchObject({ energyCalcId: calculo.id, metaKcal: oferecido.kcal });
  });

  it('com rascunho existente recusa e não conta', async () => {
    const p = await paciente();
    await criarRascunho(T.ctx, p.id, deps);
    const antes = await usos(CODIGO);
    await expect(usarNoPaciente(T.ctx, CODIGO, p.id, FUSO, deps)).rejects.toEqual(new PlanoError({ geral: MSG_PLANO.rascunhoExiste }));
    expect(await planosDe(p.id)).toHaveLength(1);
    expect(await usos(CODIGO)).toEqual(antes);
  });

  it('duas chamadas ao mesmo tempo: um rascunho e um uso', async () => {
    await carregarBiblioteca(owner.pool, [aprovadoComCodigo(comMedida(), 'uso-duplo')]);
    const p = await paciente();
    // o dono segura o paciente: as duas chamadas chegam à trava antes de qualquer uma criar o rascunho
    const trava = await owner.pool.connect();
    await trava.query('begin');
    await trava.query('select 1 from patients where id = $1 for update', [p.id]);
    const chamadas = [usarNoPaciente(T.ctx, 'uso-duplo', p.id, FUSO, deps), usarNoPaciente(T.ctx, 'uso-duplo', p.id, FUSO, deps)];
    const resultados = Promise.allSettled(chamadas);
    await expect.poll(async () => Number((await owner.pool.query(`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)).rows[0].n), { timeout: 15_000 }).toBe(2);
    await trava.query('commit');
    trava.release();
    const r = await resultados;
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(r.find((x) => x.status === 'rejected')).toMatchObject({ reason: new PlanoError({ geral: MSG_PLANO.rascunhoExiste }) });
    expect(await planosDe(p.id)).toHaveLength(1);
    expect(await usos('uso-duplo')).toEqual([{ dia: '2026-10-01', acao: 'paciente', total: 1 }]);
  });

  it('paciente bloqueado, de outro consultório ou id inválido: nada é criado nem contado', async () => {
    const p = await paciente();
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado' }).where(eq(patients.id, p.id)), app.db);
    const outro = await novoTenant(app.db);
    const alheio = await novoPaciente(app.db, outro.ctx);
    const antes = await usos(CODIGO);
    await expect(usarNoPaciente(T.ctx, CODIGO, p.id, FUSO, deps)).rejects.toBeInstanceOf(PacienteBloqueadoError);
    await expect(usarNoPaciente(T.ctx, CODIGO, alheio.id, FUSO, deps)).rejects.toBeInstanceOf(PacienteNaoEncontradoError);
    await expect(usarNoPaciente(T.ctx, CODIGO, 'x', FUSO, deps)).rejects.toBeInstanceOf(PacienteNaoEncontradoError);
    expect(await planosDe(p.id)).toEqual([]);
    expect(await usos(CODIGO)).toEqual(antes);
  });

  it('plano retirado entre a prévia e o clique (ou inexistente): mensagem clara, nada criado nem contado', async () => {
    const p = await paciente();
    expect(await previaDaBiblioteca('uso-retirado', app.db)).not.toBeNull();
    await owner.pool.query(`update biblioteca_planos set retirado_em = now() where codigo = 'uso-retirado'`);
    const saiu = new PlanoError({ geral: MSG_BIBLIOTECA.saiu });
    expect(MSG_BIBLIOTECA.saiu).toBe('Este plano saiu da biblioteca. Escolha outro.');
    const modelos = () => withTenant(T.ctx, (tx) => tx.execute(sql`select count(*)::int as n from meal_plans where is_template`), app.db).then((r) => r.rows[0].n);
    const antes = await modelos();
    for (const codigo of ['uso-retirado', 'nao-existe']) {
      await expect(usarNoPaciente(T.ctx, codigo, p.id, FUSO, deps)).rejects.toEqual(saiu);
      await expect(copiarParaModelos(T.ctx, codigo, deps)).rejects.toEqual(saiu);
    }
    expect(await planosDe(p.id)).toEqual([]);
    expect(await modelos()).toBe(antes);
    expect(await usos('uso-retirado')).toEqual([]);
  });

  it('falha ao contar o uso desfaz a cópia: não fica rascunho nem modelo', async () => {
    await carregarBiblioteca(owner.pool, [aprovadoComCodigo(comMedida(), 'uso-falha')]);
    const p = await paciente();
    const contar = async (tabela: string) => Number((await owner.pool.query(`select count(*)::int as n from ${tabela}`)).rows[0].n);
    const antes = [await contar('meal_plans'), await contar('meals'), await contar('meal_items')];
    await owner.pool.query(`create function falha_no_contador() returns trigger language plpgsql as $$ begin raise exception 'falha no contador'; end $$`);
    await owner.pool.query(`create trigger falha_no_contador before insert on biblioteca_usos for each row execute function falha_no_contador()`);
    try {
      const falha = { cause: { message: 'falha no contador' } };
      await expect(usarNoPaciente(T.ctx, 'uso-falha', p.id, FUSO, deps)).rejects.toMatchObject(falha);
      await expect(copiarParaModelos(T.ctx, 'uso-falha', deps)).rejects.toMatchObject(falha);
    } finally {
      await owner.pool.query(`drop trigger falha_no_contador on biblioteca_usos`);
      await owner.pool.query(`drop function falha_no_contador()`);
    }
    expect(await planosDe(p.id)).toEqual([]);
    expect([await contar('meal_plans'), await contar('meals'), await contar('meal_items')]).toEqual(antes);
    expect(await usos('uso-falha')).toEqual([]);
  });

  it('só a sessão nutri usa e copia', async () => {
    const p = await paciente();
    const outros: TenantContext[] = [
      ctxPaciente(T.tenantId, p.id),
      { tenantId: T.tenantId, role: 'recepcao', actorUserId: randomUUID() },
      { tenantId: T.tenantId, role: 'worker' },
      { tenantId: T.tenantId, role: 'publico' },
    ];
    for (const ctx of outros) {
      await expect(usarNoPaciente(ctx, CODIGO, p.id, FUSO, deps), ctx.role).rejects.toThrow('só a sessão nutri');
      await expect(copiarParaModelos(ctx, CODIGO, deps), ctx.role).rejects.toThrow('só a sessão nutri');
    }
    expect(await planosDe(p.id)).toEqual([]);
  });
});

describe('copiar para meus modelos', () => {
  it('modelo do consultório sem meta, com a origem, sem marca no modelo; mudar ou retirar o plano da biblioteca não altera as cópias', async () => {
    const p = await paciente();
    const { id: doPaciente } = await usarNoPaciente(T.ctx, 'uso-muda', p.id, FUSO, deps);
    const { id } = await copiarParaModelos(T.ctx, 'uso-muda', deps);
    const modelo = (await carregarPlano(T.ctx, id, app.db))!;
    expect(modelo).toMatchObject({ isTemplate: true, patientId: null, status: 'rascunho', metaKcal: null, iaOrigemEm: null, orientacoes: 'Texto fictício de teste.', biblioteca: { codigo: 'uso-muda', versao: 1 } });
    expect(await retrato(id)).toEqual(await retrato(doPaciente));
    expect(await usos('uso-muda')).toEqual([{ dia: '2026-10-01', acao: 'modelo', total: 1 }, { dia: '2026-10-01', acao: 'paciente', total: 1 }]);

    const antes = [await retrato(id), await retrato(doPaciente)];
    const v2 = comMedida();
    await carregarBiblioteca(owner.pool, [aprovadoComCodigo({ ...v2, versao: 2, titulo: 'Mudou', orientacoes: 'Outras.', refeicoes: v2.refeicoes.slice(0, 2) }, 'uso-muda')]);
    await owner.pool.query(`update biblioteca_planos set retirado_em = now() where codigo = 'uso-muda'`);
    expect([await retrato(id), await retrato(doPaciente)]).toEqual(antes);
    expect(await carregarPlano(T.ctx, id, app.db)).toMatchObject({ orientacoes: 'Texto fictício de teste.', biblioteca: { versao: 1 } });
    // a cópia é independente e editável
    await salvarRascunho(T.ctx, id, { revisao: 0, envio: randomUUID(), titulo: 'Meu', metaKcal: '', mostrarCalorias: false, orientacoes: '', refeicoes: [] }, deps);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(meals).where(eq(meals.planId, id)), app.db)).toEqual([]);
  });
});
