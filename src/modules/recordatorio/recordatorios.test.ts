import { randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { planoPublicado } from '../../../test/plano';
import type { Db } from '@/db/client';
import { auditLog, energyCalcs, foods, recordatorioItens, recordatorios } from '@/db/schema';
import { closeDb } from '@/db/client';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { AlimentoError, criarAlimento, editarAlimento, excluirAlimento } from '@/modules/alimentos/alimentos';
import { MSG_ALIMENTO } from '@/modules/alimentos/alimentos-constantes';
import { idTaco } from '@/modules/alimentos/taco';
import { PacienteBloqueadoError } from '@/modules/pacientes/base';
import { formatarData, hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { totalDosItens } from '@/modules/plano-alimentar/calculo';
import { lerCongelados } from '@/modules/plano-alimentar/congelados';
import { itensParaCalculo, abrirRecordatorio, listarRecordatorios, RecordatorioError, salvarRecordatorio } from './recordatorios';
import { totalDoRecordatorio } from './calculo';
import { MSG_RECORDATORIO as M } from './constantes';

/**
 * Plano 27, Tarefa 9a (US-526, RN-540 a RN-544, CS-522): gravar, listar e abrir o recordatório, com o banco de verdade.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const FUSO = 'America/Sao_Paulo';
const TENANT = { fuso: FUSO };
const NOW = new Date('2026-12-01T15:00:00Z'); // 12h em Brasília
const deps = { db: app.db, now: NOW };
const hoje = hojeNoFuso(FUSO, NOW);
const ontem = somarDias(hoje, -1);
/** Um banco que recusa qualquer uso: prova que a validação recusa antes de abrir a transação. */
const semBanco = new Proxy({}, { get: () => { throw new Error('chegou ao banco'); } }) as Db;

const item = (foodId: string, g: number | string = 100, x: Record<string, unknown> = {}) => ({ id: randomUUID(), foodId, quantidadeG: String(g), medida: null, ...x });
const semCadastro = (descricao: string, x: Record<string, unknown> = {}) => ({ id: randomUUID(), foodId: null, descricao, ...x });
const cafe = (itens: unknown[], x: Record<string, unknown> = {}) => ({ refeicao: 'Café da manhã', horario: '07:30', itens, ...x });
const corpo = (refeicoes: unknown[], x: Record<string, unknown> = {}) => ({ diaRelatado: ontem, diaAtipico: false, observacao: '', refeicoes, ...x });

const erros = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RecordatorioError) return e.erros;
    throw e;
  }
  throw new Error('esperava RecordatorioError');
};
const salvar = (T: TenantDeTeste, patientId: string, id: string | null, c: unknown, d: Parameters<typeof salvarRecordatorio>[5] = deps) => salvarRecordatorio(T.ctx, patientId, id, c, TENANT, d);
const itensDe = (id: string) => owner.db.select().from(recordatorioItens).where(eq(recordatorioItens.recordatorioId, id)).orderBy(asc(recordatorioItens.ordem));
const auditorias = (patientId: string, entidade: string, acao: string) =>
  owner.db.select({ entidadeId: auditLog.entidadeId }).from(auditLog).where(and(eq(auditLog.patientId, patientId), eq(auditLog.entidade, entidade), eq(auditLog.acao, acao as 'ler')));

async function cenario() {
  const T = await novoTenant(app.db);
  const p = await novoPaciente(app.db, T.ctx);
  return { T, p };
}

describe('salvarRecordatorio: gravação e congelamento (RN-540, RN-541)', () => {
  it('grava a mãe e os itens, com criado_por pelo gatilho e os valores por 100 g congelados no formato do Plano 19', async () => {
    const { T, p } = await cenario();
    const { id } = await salvar(T, p.id, null, corpo([cafe([item(idTaco(3), 50, { preparo: 'na chapa' }), semCadastro('Bolo da vizinha, 1 fatia')])], { diaAtipico: true, observacao: 'Dia de festa.' }));
    const [mae] = await owner.db.select().from(recordatorios).where(eq(recordatorios.id, id));
    expect(mae).toMatchObject({ patientId: p.id, diaRelatado: ontem, diaAtipico: true, observacao: 'Dia de festa.', criadoPor: T.nutriId });
    const [alimento, sem] = await itensDe(id);
    expect(alimento).toMatchObject({ foodId: idTaco(3), quantidadeG: 50, descricao: 'na chapa', ordem: 0, refeicao: 'Café da manhã' });
    expect(alimento.horario?.slice(0, 5)).toBe('07:30');
    const [f] = await owner.db.select().from(foods).where(eq(foods.id, idTaco(3)));
    expect(alimento.alimentoNome).toBe(f.nome);
    expect(lerCongelados(alimento.nutrientes)).toMatchObject({ nome: f.nome, fonte: 'taco', kcal: f.kcal, proteinaG: f.proteinaG });
    expect(sem).toMatchObject({ foodId: null, alimentoNome: null, quantidadeG: null, nutrientes: null, descricao: 'Bolo da vizinha, 1 fatia', ordem: 1 });
  });

  it('CS-522: os mesmos itens e gramas dão o mesmo Nutrientes do plano; o item sem cadastro fica fora e é contado', async () => {
    const { T, p } = await cenario();
    const { id } = await salvar(T, p.id, null, corpo([cafe([item(idTaco(3), 50), item(idTaco(5), 33.3)]), { refeicao: 'Almoço', itens: [item(idTaco(8), 150.55), semCadastro('Suco de caixinha')] }]));
    const a = await abrirRecordatorio(T.ctx, p.id, id, TENANT, deps);
    const todos = a!.refeicoes.flatMap((r) => r.itens);
    const t = totalDoRecordatorio(itensParaCalculo(todos));
    expect(t.semCalculo).toBe(1);
    const doPlano = totalDosItens(
      todos.filter((i) => i.congelado).map((i) => ({ id: i.id, quantidadeG: i.quantidadeG, porCem: { kcal: i.congelado!.kcal, proteinaG: i.congelado!.proteinaG, carboidratoG: i.congelado!.carboidratoG, lipidioG: i.congelado!.lipidioG, fibraG: i.congelado!.fibraG }, substituiItemId: null })),
    );
    expect(t.total).toEqual(doPlano);
    expect(t.total.kcal).toBeGreaterThan(0);
  });

  it('editar o "Meu alimento" depois não muda o recordatório salvo; editar só a quantidade do pão recongela só o pão', async () => {
    const { T, p } = await cenario();
    const dados = { grupo: 'Cereais e derivados', kcal: '300', proteinaG: '10', carboidratoG: '50', lipidioG: '5', fibraG: '3' };
    const { id: granola } = await criarAlimento(T.ctx, { nome: 'Granola da casa', ...dados }, { db: app.db });
    const pao = item(idTaco(3), 50);
    const gr = item(granola, 40);
    const { id } = await salvar(T, p.id, null, corpo([cafe([pao, gr])]));
    await editarAlimento(T.ctx, granola, { nome: 'Granola da casa', ...dados, kcal: '999' }, { db: app.db });
    await editarAlimento(T.ctx, granola, { nome: 'Granola da casa', ...dados, kcal: '999' }, { db: app.db });
    const antes = await itensDe(id);
    expect(lerCongelados(antes.find((i) => i.id === gr.id)!.nutrientes).kcal).toBe(300);
    // só a quantidade do pão muda: a granola mantém o congelado (o "Meu alimento" agora vale 999) e o pão é recongelado
    await salvar(T, p.id, id, corpo([cafe([{ ...pao, quantidadeG: '80' }, gr])]));
    const depois = await itensDe(id);
    const g = depois.find((i) => i.id === gr.id)!;
    expect(lerCongelados(g.nutrientes).kcal).toBe(300);
    expect(g.updatedAt).toEqual(antes.find((i) => i.id === gr.id)!.updatedAt);
    expect(depois.find((i) => i.id === pao.id)).toMatchObject({ quantidadeG: 80 });
    // trocar o alimento recongela com o valor de agora
    await salvar(T, p.id, id, corpo([cafe([{ ...pao, quantidadeG: '80' }, { ...gr, quantidadeG: '41' }])]));
    expect(lerCongelados((await itensDe(id)).find((i) => i.id === gr.id)!.nutrientes).kcal).toBe(999);
  });

  it('id de item de outro recordatório do tenant vindo do cliente: recusado pela PK, nada do outro muda', async () => {
    const { T, p } = await cenario();
    const outro = item(idTaco(3), 70);
    const { id: idOutro } = await salvar(T, p.id, null, corpo([cafe([outro])]));
    const antes = await itensDe(idOutro);
    expect(await erros(salvar(T, p.id, null, corpo([cafe([{ ...outro, quantidadeG: '10' }])])))).toEqual({ geral: M.erro.invalido });
    // editando um terceiro recordatório com o id do item alheio: o mesmo (PK), nada do outro muda
    const { id: terceiro } = await salvar(T, p.id, null, corpo([cafe([item(idTaco(5), 20)])]));
    expect(await erros(salvar(T, p.id, terceiro, corpo([cafe([{ ...outro, quantidadeG: '10' }])])))).toEqual({ geral: M.erro.invalido });
    expect(await itensDe(idOutro)).toEqual(antes);
    const [mae] = await owner.db.select({ n: sql<number>`count(*)::int` }).from(recordatorios).where(eq(recordatorios.patientId, p.id));
    expect(mae.n).toBe(2); // as tentativas não deixaram recordatório novo (o primeiro e o terceiro)
  });

  it('food_id de um "Meu alimento" de outro tenant: "Escolha um alimento da lista", nada gravado nem congelado (RN-541)', async () => {
    const { T, p } = await cenario();
    const T2 = await novoTenant(app.db);
    const { id: alheio } = await criarAlimento(T2.ctx, { nome: 'Alimento do vizinho', grupo: 'Cereais e derivados', kcal: '100', proteinaG: '1', carboidratoG: '1', lipidioG: '1', fibraG: '1' }, { db: app.db });
    const it1 = item(alheio, 50);
    expect(await erros(salvar(T, p.id, null, corpo([cafe([it1])])))).toEqual({ [`item:${it1.id}:foodId`]: M.erro.alimento });
    expect(await owner.db.select().from(recordatorios).where(eq(recordatorios.patientId, p.id))).toEqual([]);
    expect(await owner.db.select().from(recordatorioItens).where(eq(recordatorioItens.id, it1.id))).toEqual([]);
  });

  it('remover um item não gera "Excluiu" no Histórico: um "Alterou" da mãe por salvamento', async () => {
    const { T, p } = await cenario();
    const a = item(idTaco(3), 50);
    const b = item(idTaco(5), 60);
    const { id } = await salvar(T, p.id, null, corpo([cafe([a, b])]));
    expect((await auditorias(p.id, 'recordatorio', 'criar')).length).toBe(1);
    await salvar(T, p.id, id, corpo([cafe([a])]));
    expect((await itensDe(id)).map((i) => i.id)).toEqual([a.id]);
    expect((await auditorias(p.id, 'recordatorio', 'alterar')).length).toBe(1);
    expect((await auditorias(p.id, 'recordatorio', 'excluir')).length).toBe(0);
    await salvar(T, p.id, id, corpo([cafe([a])])); // sem mudança nenhuma: ainda um "Alterou" (updated_at)
    expect((await auditorias(p.id, 'recordatorio', 'alterar')).length).toBe(2);
  });

  it('o recordatório de outro paciente, de outro consultório ou com id inválido não se edita nem abre', async () => {
    const { T, p } = await cenario();
    const p2 = await novoPaciente(app.db, T.ctx);
    const { id } = await salvar(T, p.id, null, corpo([cafe([item(idTaco(3), 50)])]));
    await expect(salvar(T, p2.id, id, corpo([cafe([item(idTaco(3), 50)])]))).rejects.toThrow('Recordatório não encontrado');
    await expect(salvar(T, p.id, 'x', corpo([]), semBanco as never)).rejects.toThrow('Recordatório não encontrado');
    expect(await abrirRecordatorio(T.ctx, p2.id, id, TENANT, deps)).toBeNull();
    const T2 = await novoTenant(app.db);
    expect(await abrirRecordatorio(T2.ctx, p.id, id, TENANT, deps)).toBeNull();
  });
});

describe('salvarRecordatorio: validação antes do banco (RN-540)', () => {
  const recusa = (c: unknown) => erros(salvar({ ctx: { tenantId: 'x', role: 'nutri' } } as TenantDeTeste, randomUUID(), null, c, { db: semBanco, now: NOW }));

  it('dia relatado: de hoje a 30 dias atrás; às 22h BRT (01h UTC) "hoje" é o dia do Brasil', async () => {
    const itens = [cafe([item(idTaco(3))])]; // só a validação lê estes (ids repetidos são recusados pela PK nos que gravam)
    const novos = () => [cafe([item(idTaco(3))])];
    const desde = somarDias(hoje, -30);
    const msg = { diaRelatado: M.erro.dia(formatarData(desde)) };
    expect(await recusa(corpo(itens, { diaRelatado: somarDias(hoje, 1) }))).toEqual(msg);
    expect(await recusa(corpo(itens, { diaRelatado: somarDias(hoje, -31) }))).toEqual(msg);
    expect(await recusa(corpo(itens, { diaRelatado: 'ontem' }))).toEqual(msg);
    const { T, p } = await cenario();
    const noite = new Date('2026-12-02T01:00:00Z'); // 22h de 01/12 em Brasília
    await expect(salvarRecordatorio(T.ctx, p.id, null, corpo(novos(), { diaRelatado: '2026-12-01' }), TENANT, { db: app.db, now: noite })).resolves.toBeDefined();
    await expect(salvarRecordatorio(T.ctx, p.id, null, corpo(itens, { diaRelatado: '2026-12-02' }), TENANT, { db: app.db, now: noite })).rejects.toBeInstanceOf(RecordatorioError);
    await expect(salvarRecordatorio(T.ctx, p.id, null, corpo(itens, { diaRelatado: '2026-10-31' }), TENANT, { db: app.db, now: noite })).rejects.toBeInstanceOf(RecordatorioError);
    await expect(salvarRecordatorio(T.ctx, p.id, null, corpo(novos(), { diaRelatado: '2026-11-01' }), TENANT, { db: app.db, now: noite })).resolves.toBeDefined();
  });

  it('erros por campo com os textos da spec, todos juntos', async () => {
    const a = randomUUID();
    const b = randomUUID();
    const c = randomUUID();
    const e = await recusa(
      corpo(
        [
          { refeicao: 'Brunch', horario: '25:00', local: 'x', itens: [{ id: a, foodId: randomUUID(), quantidadeG: '0' }] },
          { refeicao: 'Outro', refeicaoNome: 'a', itens: [{ id: b, foodId: null, descricao: 'x' }, { id: c, foodId: randomUUID(), quantidadeG: '10', preparo: 'p'.repeat(201) }] },
          { refeicao: 'Ceia', itens: [] },
        ],
        { observacao: 'o'.repeat(2001) },
      ),
    );
    expect(e).toMatchObject({
      observacao: M.erro.observacao,
      'refeicao:0:refeicao': M.erro.refeicao,
      'refeicao:0:horario': M.erro.horario,
      'refeicao:0:local': M.erro.local,
      [`item:${a}:quantidadeG`]: M.erro.quantidade,
      'refeicao:1:refeicaoNome': M.erro.refeicaoNome,
      [`item:${b}:descricao`]: M.erro.semCadastro,
      [`item:${c}:preparo`]: M.erro.preparo,
      'refeicao:2': M.erro.refeicaoVazia,
    });
  });

  it('13 refeições ou 81 itens: recusado; sem nenhum item: recusado', async () => {
    const um = () => cafe([item(idTaco(3))]);
    expect(await recusa(corpo(Array.from({ length: 13 }, um)))).toEqual({ geral: M.erro.limite });
    expect(await recusa(corpo([cafe(Array.from({ length: 81 }, () => item(idTaco(3))))]))).toEqual({ geral: M.erro.limite });
    expect(await recusa(corpo([]))).toEqual({ geral: M.erro.semItens });
    expect(await recusa({ refeicoes: 'x' })).toEqual({ geral: M.erro.invalido });
  });

  it('quantidade pela medida caseira: os gramas são a quantidade vezes os gramas da medida', async () => {
    const { T, p } = await cenario();
    const m = { nome: 'unidade', plural: 'unidades', gramas: 50, qtd: 2 };
    const { id } = await salvar(T, p.id, null, corpo([cafe([{ id: randomUUID(), foodId: idTaco(3), quantidadeG: null, medida: m }])]));
    expect(await itensDe(id)).toMatchObject([{ quantidadeG: 100, medida: m, medidaCaseiraTxt: '2 unidades' }]);
  });
});

describe('salvarRecordatorio: papéis e estados do paciente (RN-540)', () => {
  it('só a sessão nutri; arquivado grava; bloqueado é recusado', async () => {
    const { T, p } = await cenario();
    await expect(salvarRecordatorio({ ...T.ctx, role: 'paciente' }, p.id, null, corpo([]), TENANT, { db: semBanco })).rejects.toThrow('recordatorio: só a sessão nutri');
    await expect(listarRecordatorios({ ...T.ctx, role: 'worker' }, p.id, { db: semBanco })).rejects.toThrow('recordatorio: só a sessão nutri');
    await owner.db.execute(sql`update patients set status = 'arquivado' where id = ${p.id}`);
    await expect(salvar(T, p.id, null, corpo([cafe([item(idTaco(3), 50)])]))).resolves.toBeDefined();
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p.id}`);
    await expect(salvar(T, p.id, null, corpo([cafe([item(idTaco(3), 50)])]))).rejects.toBeInstanceOf(PacienteBloqueadoError);
  });
});

describe('listar e abrir (RN-543, RN-544)', () => {
  it('a lista grava UM auditRead com linhas e nenhum sem linhas; abrir grava com o id', async () => {
    const { T, p } = await cenario();
    expect(await listarRecordatorios(T.ctx, p.id, deps)).toEqual([]);
    expect(await auditorias(p.id, 'recordatorio', 'ler')).toEqual([]);
    const { id } = await salvar(T, p.id, null, corpo([cafe([item(idTaco(3), 50), semCadastro('Bolo')])]));
    const outro = await salvar(T, p.id, null, corpo([cafe([semCadastro('Só o bolo')])], { diaRelatado: somarDias(hoje, -2) }));
    const lista = await listarRecordatorios(T.ctx, p.id, deps);
    expect(lista.map((l) => [l.id, l.itens])).toEqual([[id, 2], [outro.id, 1]]);
    expect(lista[0].kcal).toBeGreaterThan(0);
    expect(lista[1].kcal).toBeNull();
    expect(await auditorias(p.id, 'recordatorio', 'ler')).toEqual([{ entidadeId: null }]);
    await abrirRecordatorio(T.ctx, p.id, id, TENANT, deps);
    expect((await auditorias(p.id, 'recordatorio', 'ler')).map((a) => a.entidadeId).sort()).toEqual([id, null].sort());
  });

  it('a comparação: meta do plano publicado e último gasto energético; some sem eles', async () => {
    const { T, p } = await cenario();
    const { id } = await salvar(T, p.id, null, corpo([cafe([item(idTaco(3), 100)])]));
    expect(await abrirRecordatorio(T.ctx, p.id, id, TENANT, deps)).toMatchObject({ metaKcal: null, getKcal: null, comparacao: { meta: null, get: null } });
    await planoPublicado(app.db, T, p.id);
    await owner.db.execute(sql`update meal_plans set meta_kcal = 1800 where patient_id = ${p.id}`);
    await withTenant(
      T.ctx,
      (tx) => tx.insert(energyCalcs).values({ tenantId: T.tenantId, patientId: p.id, formula: 'mifflin', pesoKg: 70, alturaCm: 165, idade: 35, sexo: 'F', fatorAtividade: 1.5, tmb: 1400.5, get: 2050 }),
      app.db,
    );
    const a = await abrirRecordatorio(T.ctx, p.id, id, TENANT, deps);
    expect(a).toMatchObject({ metaKcal: 1800, getKcal: 2050, pesoKg: null });
    expect(a!.comparacao.meta).toMatch(/^Meta do plano: 1800 kcal · .+ \(−?\d/);
    expect(a!.comparacao.get).toMatch(/^Último gasto energético: 2050 kcal \(−\d+ kcal\)$/);
  });
});

describe('excluir "Meu alimento" usado (QP-D38)', () => {
  it('em uso por um recordatório: "em uso"', async () => {
    const { T, p } = await cenario();
    const { id: food } = await criarAlimento(T.ctx, { nome: 'Granola usada', grupo: 'Cereais e derivados', kcal: '300', proteinaG: '10', carboidratoG: '50', lipidioG: '5', fibraG: '3' }, { db: app.db });
    await salvar(T, p.id, null, corpo([cafe([item(food, 40)])]));
    await expect(excluirAlimento(T.ctx, food, { db: app.db })).rejects.toBeInstanceOf(AlimentoError);
    await expect(excluirAlimento(T.ctx, food, { db: app.db })).rejects.toMatchObject({ erros: { geral: MSG_ALIMENTO.emUso } });
  });
});
