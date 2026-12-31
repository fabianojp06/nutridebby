import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { aprovadoComCodigo, carregarBiblioteca, planoFicticioA } from '../../../test/biblioteca';
import { geracaoNoBanco } from '../../../test/ia';
import { makeDb } from '../../../test/db';
import { textoDoPdf } from '../../../test/pdf';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { estadoInicial, paraEnvio, reduzir } from '@/app/painel/planos/editor/estado';
import { mealPlans, patients, refeicoesModelo, refeicoesModeloItens } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { copiarParaModelos, usarNoPaciente } from '@/modules/biblioteca/usar';
import { planoDoPaciente } from '@/modules/portal/plano';
import { MSG_ALIMENTO } from '@/modules/alimentos/alimentos-constantes';
import { AlimentoError, criarAlimento, editarAlimento, excluirAlimento } from '@/modules/alimentos/alimentos';
import { idTaco } from '@/modules/alimentos/taco';
import { MAX_ITENS_MINHA_REFEICAO, MAX_MINHAS_REFEICOES, MSG_MINHAS_REFEICOES } from './biblioteca-constantes';
import { itensComoTexto, totalDosItens } from './calculo';
import { carregarPlano, paraCliente } from './carregar';
import { MAX_ITENS, MAX_REFEICOES, MSG_PLANO } from './constantes';
import { TODOS_OS_DIAS } from './dias';
import { travarConsultorio } from './biblioteca';
import { aprovarModeloPlano, criarDeModelo, criarModelo, salvarComoModelo } from './modelos';
import { publicarPlano } from './publicacao';
import { criarRascunho, criarRascunhoTx, salvarRascunho } from './rascunho';
import { renderizarPlano } from './plano-pdf';
import {
  alterarMinhaRefeicao, carregarMinhaRefeicao, excluirMinhaRefeicao, listarMinhasRefeicoes, RefeicaoModeloError, refeicaoParaPlano, salvarComoMinhaRefeicao,
} from './refeicoes-modelo';

// Plano 19, Tarefa 8 (P19-08, US-237, RN-250/RN-258): minhas refeições — salvar do editor, carregar no plano, limites.
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});
const owner = makeDb(inject('ownerDatabaseUrl'));
const deps = { db: app.db };

/** Um modelo por consultório, para os testes em que o plano de origem ou de destino não importa. */
const modelos = new Map<string, Promise<string>>();
const modeloDe = (ctx: TenantContext) => {
  if (!modelos.has(ctx.tenantId)) modelos.set(ctx.tenantId, criarModelo(ctx, 'Base', deps).then((m) => m.id));
  return modelos.get(ctx.tenantId)!;
};
const salvar = async (ctx: TenantContext, entrada: object, d: typeof deps) => salvarComoMinhaRefeicao(ctx, { planId: await modeloDe(ctx), ...entrada }, d);
/** A contagem da tela de um plano vazio. */
const VAZIO = { refeicoes: 0, itens: 0 };
const carregarNoPlano = async (ctx: TenantContext, id: string, modo: 'calculado' | 'livre', db: typeof app.db) => (await refeicaoParaPlano(ctx, id, modo, await modeloDe(ctx), VAZIO, db)).refeicao;

const erros = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RefeicaoModeloError) return e.erros;
    throw e;
  }
  throw new Error('esperava RefeicaoModeloError');
};

const COLHER = { nome: 'colher de sopa cheia', plural: 'colheres de sopa cheias', gramas: 25, qtd: 4 };
const PAO = { nome: 'Pão de fermentação natural', grupo: 'Cereais e derivados', kcal: '250', proteinaG: '9', carboidratoG: '48', lipidioG: '2', fibraG: '3' };

/** O Almoço da tela do editor: arroz (4 colheres) com o pão como substituição e o feijão em gramas. */
function almoco(o: { observacao?: string; incluirObservacao?: boolean; pao?: string } = {}) {
  const arroz = randomUUID();
  return {
    nome: 'Almoço leve',
    tipo: 'Almoço',
    horario: '12:30',
    observacao: o.observacao ?? 'Ana Souza (11 98888-7777): sem lactose',
    ...(o.incluirObservacao !== undefined ? { incluirObservacao: o.incluirObservacao } : {}),
    modo: 'calculado' as const,
    descricaoLivre: null,
    itens: [
      { id: arroz, foodId: idTaco(3), quantidadeG: '100', medida: COLHER, substituiItemId: null },
      ...(o.pao ? [{ id: randomUUID(), foodId: o.pao, quantidadeG: '50', medida: null, substituiItemId: arroz }] : []),
      { id: randomUUID(), foodId: idTaco(53), quantidadeG: '80', medida: null, substituiItemId: null },
    ],
  };
}

const linhas = (T: TenantDeTeste) => withTenant(T.ctx, (tx) => tx.select().from(refeicoesModelo), app.db);


/**
 * Sem TOCTOU: com o consultório travado por outra transação (como um salvamento em curso), `acao` espera a trava antes
 * de contar — continua pendente até a trava sair. Devolve se terminou antes de soltar e o resultado.
 */
async function esperaATravaDoConsultorio<R>(T: TenantDeTeste, acao: () => Promise<R>): Promise<{ antes: boolean; resultado: R }> {
  let soltar!: () => void;
  const solto = new Promise<void>((r) => (soltar = r));
  let travou!: () => void;
  const travado = new Promise<void>((r) => (travou = r));
  const trava = withTenant(T.ctx, async (tx) => {
    await travarConsultorio(tx, T.tenantId);
    travou();
    await solto;
  }, app.db);
  await travado;
  let terminou = false;
  const p = acao().finally(() => (terminou = true));
  await new Promise((r) => setTimeout(r, 300));
  const antes = terminou;
  soltar();
  await trava;
  return { antes, resultado: await p };
}

describe('salvar como minha refeição (US-237 "Salvar do editor", RN-250)', () => {
  it('sem "Incluir a observação" a observação não vai (LGPD, art. 6º, III); marcada, vai; nome, tipo, horário e itens ficam', async () => {
    const T = await novoTenant(app.db);
    const sem = await salvar(T.ctx, almoco(), deps);
    expect(sem).toMatchObject({ nome: 'Almoço leve', tipo: 'Almoço', horario: '12:30', modo: 'calculado' });
    const r = await carregarMinhaRefeicao(T.ctx, sem.id, app.db);
    expect(r).toMatchObject({ nome: 'Almoço leve', tipo: 'Almoço', horario: '12:30', observacao: '' });
    expect(r!.itens.map((i) => [i.foodId, i.quantidadeG, i.medida, i.medidaCaseiraTxt])).toEqual([
      [idTaco(3), 100, COLHER, '4 colheres de sopa cheias'],
      [idTaco(53), 80, null, null],
    ]);
    const texto = await salvar(T.ctx, { ...almoco(), incluirObservacao: 'sim' }, deps); // só `true` inclui
    expect((await carregarMinhaRefeicao(T.ctx, texto.id, app.db))!.observacao).toBe('');
    const naoMarcada = await salvar(T.ctx, almoco({ incluirObservacao: false }), deps);
    expect((await carregarMinhaRefeicao(T.ctx, naoMarcada.id, app.db))!.observacao).toBe('');
    const com = await salvar(T.ctx, almoco({ incluirObservacao: true }), deps);
    expect((await carregarMinhaRefeicao(T.ctx, com.id, app.db))!.observacao).toBe('Ana Souza (11 98888-7777): sem lactose');
    // a kcal da lista é a dos itens principais com os valores de hoje (a substituição não conta, RN-02)
    expect(sem.kcal).toBe(totalDosItens(r!.itens).kcal);
  });

  it('a substituição fica ligada ao principal (ids novos na biblioteca); refeição em texto livre guarda o texto e nenhum item', async () => {
    const T = await novoTenant(app.db);
    const { id: pao } = await criarAlimento(T.ctx, PAO, deps);
    const entrada = almoco({ pao });
    const { id } = await salvar(T.ctx, entrada, deps);
    const r = (await carregarMinhaRefeicao(T.ctx, id, app.db))!;
    const [arroz, sub, feijao] = r.itens;
    expect(sub).toMatchObject({ foodId: pao, substituiItemId: arroz.id });
    expect(feijao.substituiItemId).toBeNull();
    expect(r.itens.map((i) => i.id)).not.toContain(entrada.itens[0].id); // a tela não escolhe o id gravado

    const livre = await salvar(T.ctx, { nome: 'Jantar', tipo: 'Jantar', horario: '', observacao: '', modo: 'livre', descricaoLivre: '  Sopa de legumes  ', itens: [] }, deps);
    expect(livre.kcal).toBeNull();
    expect(await carregarMinhaRefeicao(T.ctx, livre.id, app.db)).toMatchObject({ modo: 'livre', descricaoLivre: 'Sopa de legumes', horario: '', itens: [] });
  });

  it('erros por campo (nome, tipo, quantidade, substituição, refeição vazia) e nada é gravado', async () => {
    const T = await novoTenant(app.db);
    const e = almoco();
    expect(await erros(salvar(T.ctx, { ...e, nome: ' ', tipo: 'Brunch' }, deps))).toEqual({ nome: MSG_MINHAS_REFEICOES.nome, tipo: MSG_MINHAS_REFEICOES.tipo });
    const ruim = { ...e, itens: [{ ...e.itens[0], quantidadeG: '0', medida: null }, { ...e.itens[1], substituiItemId: randomUUID() }] };
    expect(await erros(salvar(T.ctx, ruim, deps))).toEqual({
      [`item:${e.itens[0].id}:quantidadeG`]: MSG_PLANO.quantidade,
      [`item:${e.itens[1].id}:substituiItemId`]: MSG_PLANO.substituicao,
    });
    expect(await erros(salvar(T.ctx, { ...e, itens: [] }, deps))).toEqual({ geral: MSG_MINHAS_REFEICOES.vazia });
    expect(await erros(salvar(T.ctx, { ...e, modo: 'livre', descricaoLivre: '', itens: [] }, deps))).toEqual({ descricaoLivre: MSG_MINHAS_REFEICOES.vazia });
    expect(await linhas(T)).toEqual([]);
  });

  it('41º item recusado ("A refeição pode ter até 40 itens."); 40 passam', async () => {
    const T = await novoTenant(app.db);
    const item = () => ({ id: randomUUID(), foodId: idTaco(3), quantidadeG: '10', medida: null, substituiItemId: null });
    const com = (n: number) => ({ ...almoco(), itens: Array.from({ length: n }, item) });
    expect(MSG_MINHAS_REFEICOES.limiteItens).toBe('A refeição pode ter até 40 itens.');
    expect(await erros(salvar(T.ctx, com(MAX_ITENS_MINHA_REFEICAO + 1), deps))).toEqual({ geral: MSG_MINHAS_REFEICOES.limiteItens });
    expect(await linhas(T)).toEqual([]);
    const { id } = await salvar(T.ctx, com(MAX_ITENS_MINHA_REFEICAO), deps);
    expect((await carregarMinhaRefeicao(T.ctx, id, app.db))!.itens).toHaveLength(40);
  });

  it('201ª refeição recusada, também com dois salvamentos ao mesmo tempo no limite (tenant travado, sem TOCTOU)', async () => {
    const T = await novoTenant(app.db);
    await withTenant(T.ctx, (tx) => tx.insert(refeicoesModelo).values(Array.from({ length: MAX_MINHAS_REFEICOES - 1 }, (_, k) => ({ tenantId: T.tenantId, nome: `R${k}`, tipo: 'Almoço' }))), app.db);
    const resultados = await Promise.allSettled([salvar(T.ctx, almoco(), deps), salvar(T.ctx, almoco(), deps)]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const recusada = resultados.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(recusada.reason).toBeInstanceOf(RefeicaoModeloError);
    expect(recusada.reason.erros).toEqual({ geral: MSG_MINHAS_REFEICOES.limiteConsultorio });
    expect(await linhas(T)).toHaveLength(MAX_MINHAS_REFEICOES);
    expect(await erros(salvar(T.ctx, almoco(), deps))).toEqual({ geral: MSG_MINHAS_REFEICOES.limiteConsultorio });
    // a contagem espera a trava do consultório: com ele travado por outra transação, o salvamento fica pendente
    const B0 = await novoTenant(app.db);
    const { antes, resultado } = await esperaATravaDoConsultorio(B0, () => salvar(B0.ctx, almoco(), deps));
    expect(antes).toBe(false);
    expect(resultado.nome).toBe('Almoço leve');
    // o limite é do consultório: outro consultório salva normalmente
    const B = await novoTenant(app.db);
    await salvar(B.ctx, almoco(), deps);
  });

  it('RN-258: "Meu alimento" de outro consultório → erro no campo do item e nada gravado (a FK não passa pela RLS)', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const { id: doB } = await criarAlimento(B.ctx, PAO, deps);
    const e = almoco();
    const intruso = { id: randomUUID(), foodId: doB, quantidadeG: '50', medida: null, substituiItemId: null };
    expect(await erros(salvar(A.ctx, { ...e, itens: [...e.itens, intruso] }, deps))).toEqual({ [`item:${intruso.id}:foodId`]: MSG_PLANO.alimento });
    expect(await linhas(A)).toEqual([]);
    expect(await withTenant(B.ctx, (tx) => tx.select().from(refeicoesModeloItens), app.db)).toEqual([]);
    await excluirAlimento(B.ctx, doB, deps); // a exclusão do dono não ficou presa
  });

  it('RN-258: o "Meu alimento" usado numa minha refeição não é excluído, com a mensagem nova; excluída a refeição, sai', async () => {
    const T = await novoTenant(app.db);
    const { id: pao } = await criarAlimento(T.ctx, PAO, deps);
    const { id } = await salvar(T.ctx, almoco({ pao }), deps);
    const recusa = await excluirAlimento(T.ctx, pao, deps).then(
      () => null,
      (e: unknown) => e,
    );
    expect(recusa).toBeInstanceOf(AlimentoError);
    expect((recusa as AlimentoError).erros).toEqual({ geral: 'Este alimento está em uso (plano, receita, minha refeição, lista de substituição ou recordatório) e não pode ser excluído.' });
    expect(MSG_ALIMENTO.emUso).toBe('Este alimento está em uso (plano, receita, minha refeição, lista de substituição ou recordatório) e não pode ser excluído.');
    await excluirMinhaRefeicao(T.ctx, id, deps);
    await excluirAlimento(T.ctx, pao, deps);
  });
});

describe('carregar minha refeição (US-237 "Carregar" e "Modo do plano")', () => {
  it('ids novos, os 7 dias, o horário e a observação salvos e os valores de hoje dos alimentos (sem cópia congelada)', async () => {
    const T = await novoTenant(app.db);
    const { id: pao } = await criarAlimento(T.ctx, PAO, deps);
    const { id } = await salvar(T.ctx, almoco({ pao, incluirObservacao: true }), deps);
    const salva = (await carregarMinhaRefeicao(T.ctx, id, app.db))!;
    await editarAlimento(T.ctx, pao, { ...PAO, kcal: '270' }, deps); // o alimento mudou depois de salvar a refeição
    const r = await carregarNoPlano(T.ctx, id, 'calculado', app.db);
    expect(r).toMatchObject({ nome: 'Almoço leve', horario: '12:30', observacao: 'Ana Souza (11 98888-7777): sem lactose', diasSemana: [...TODOS_OS_DIAS], descricaoLivre: null });
    expect(r.id).not.toBe(id);
    const idsSalvos = new Set(salva.itens.map((i) => i.id));
    expect(r.itens.every((i) => !idsSalvos.has(i.id))).toBe(true);
    expect(new Set(r.itens.map((i) => i.id)).size).toBe(3);
    expect(r.itens[1]).toMatchObject({ foodId: pao, substituiItemId: r.itens[0].id, porCem: { kcal: 270 } });
    expect(r.itens[0]).toMatchObject({ medida: COLHER, medidaCaseiraTxt: '4 colheres de sopa cheias', fonte: 'taco', origem: 'TACO' });
    expect(r.itens[0].medidas.length).toBeGreaterThan(0); // para trocar a medida no editor
    // carregar de novo dá outros ids (cada carga é uma refeição nova no plano)
    const outra = await carregarNoPlano(T.ctx, id, 'calculado', app.db);
    expect(outra.id).not.toBe(r.id);
    expect(outra.itens[0].id).not.toBe(r.itens[0].id);
  });

  it('num plano em texto livre os alimentos entram como texto (itensComoTexto, RN-245); a refeição de texto livre não entra num plano com alimentos', async () => {
    const T = await novoTenant(app.db);
    const { id: pao } = await criarAlimento(T.ctx, PAO, deps);
    const { id } = await salvar(T.ctx, almoco({ pao }), deps);
    const salva = (await carregarMinhaRefeicao(T.ctx, id, app.db))!;
    const r = await carregarNoPlano(T.ctx, id, 'livre', app.db);
    expect(r.itens).toEqual([]);
    expect(r.descricaoLivre).toBe(itensComoTexto(salva.itens));
    expect(r.descricaoLivre).toMatch(/— 4 colheres de sopa cheias \(100 g\) \(ou Pão de fermentação natural — 50 g\); .+ — 80 g$/);
    expect(r.diasSemana).toEqual([...TODOS_OS_DIAS]);

    const { id: sopa } = await salvar(T.ctx, { nome: 'Jantar', tipo: 'Jantar', horario: '19:00', observacao: '', modo: 'livre', descricaoLivre: 'Sopa de legumes', itens: [] }, deps);
    expect(await carregarNoPlano(T.ctx, sopa, 'livre', app.db)).toMatchObject({ descricaoLivre: 'Sopa de legumes', itens: [], horario: '19:00' });
    expect(await erros(carregarNoPlano(T.ctx, sopa, 'calculado', app.db))).toEqual({ geral: MSG_MINHAS_REFEICOES.soNoLivre });
  });

  it('pelo editor: a refeição carregada vai no PUT do salvamento automático e o rascunho grava com os ids novos e os 7 dias', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id: planId } = await criarRascunho(T.ctx, p.id, deps);
    const { id } = await salvarComoMinhaRefeicao(T.ctx, { ...almoco(), planId }, deps);
    const plano = paraCliente((await carregarPlano(T.ctx, planId, app.db))!);
    const { refeicao } = await refeicaoParaPlano(T.ctx, id, 'calculado', planId, VAZIO, app.db);
    const estado = reduzir(estadoInicial(plano), { tipo: 'carregarRefeicao', refeicao });
    await salvarRascunho(T.ctx, planId, { ...paraEnvio(estado, plano.revisao), envio: randomUUID() }, deps);
    const gravado = (await carregarPlano(T.ctx, planId, app.db))!;
    expect(gravado.refeicoes).toHaveLength(1);
    expect(gravado.refeicoes[0]).toMatchObject({ id: refeicao.id, nome: 'Almoço leve', horario: '12:30', observacao: '', diasSemana: [...TODOS_OS_DIAS] });
    expect(gravado.refeicoes[0].itens.map((i) => i.id)).toEqual(refeicao.itens.map((i) => i.id));
    // o reducer não carrega duas vezes a mesma refeição nem passa do limite do plano no modo livre
    expect(reduzir(estado, { tipo: 'carregarRefeicao', refeicao })).toBe(estado);
    expect(reduzir({ ...estado, modo: 'livre' }, { tipo: 'carregarRefeicao', refeicao: { ...refeicao, id: randomUUID() } })).toMatchObject({ refeicoes: estado.refeicoes });
  });
});

describe('tela de cadastro (US-237) e isolamento', () => {
  it('lista com nome, tipo e kcal, na ordem do dia e filtrável pelo tipo; alterar e excluir; outro consultório não vê nem altera', async () => {
    const T = await novoTenant(app.db);
    const almocoSalvo = await salvar(T.ctx, almoco(), deps);
    const cafe = await salvar(T.ctx, { ...almoco(), nome: 'Café reforçado', tipo: 'Café da manhã' }, deps);
    const lista = await listarMinhasRefeicoes(T.ctx, {}, app.db);
    expect(lista.map((r) => r.nome)).toEqual(['Café reforçado', 'Almoço leve']);
    expect(lista[1]).toEqual(almocoSalvo);
    expect(await listarMinhasRefeicoes(T.ctx, { tipo: 'Almoço' }, app.db)).toEqual([almocoSalvo]);
    expect(MSG_MINHAS_REFEICOES.kcal('450')).toBe('Cerca de 450 kcal');

    const B = await novoTenant(app.db);
    expect(await listarMinhasRefeicoes(B.ctx, {}, app.db)).toEqual([]);
    expect(await carregarMinhaRefeicao(B.ctx, cafe.id, app.db)).toBeNull();
    expect(await erros(alterarMinhaRefeicao(B.ctx, cafe.id, almoco(), deps))).toEqual({ geral: MSG_MINHAS_REFEICOES.naoEncontrada });
    expect(await erros(excluirMinhaRefeicao(B.ctx, cafe.id, deps))).toEqual({ geral: MSG_MINHAS_REFEICOES.naoEncontrada });
    expect(await erros(carregarNoPlano(B.ctx, cafe.id, 'calculado', app.db))).toEqual({ geral: MSG_MINHAS_REFEICOES.naoEncontrada });

    const atual = (await carregarMinhaRefeicao(T.ctx, cafe.id, app.db))!;
    await alterarMinhaRefeicao(
      T.ctx,
      cafe.id,
      { nome: 'Café leve', tipo: 'Café da manhã', horario: '07:00', observacao: 'Sem açúcar', modo: 'calculado', descricaoLivre: null, itens: [{ id: atual.itens[0].id, foodId: idTaco(3), quantidadeG: '60', medida: null, substituiItemId: null }] },
      deps,
    );
    expect(await carregarMinhaRefeicao(T.ctx, cafe.id, app.db)).toMatchObject({ nome: 'Café leve', horario: '07:00', observacao: 'Sem açúcar', itens: [{ foodId: idTaco(3), quantidadeG: 60 }] });
    await excluirMinhaRefeicao(T.ctx, cafe.id, deps);
    expect((await listarMinhasRefeicoes(T.ctx, {}, app.db)).map((r) => r.id)).toEqual([almocoSalvo.id]);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(refeicoesModeloItens).where(eq(refeicoesModeloItens.refeicaoId, cafe.id)), app.db)).toEqual([]);
  });

  it('staff_only: a sessão do paciente do consultório lê zero linhas das minhas refeições e dos itens (a guarda da Tarefa 1)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await salvar(T.ctx, almoco({ incluirObservacao: true }), deps);
    const paciente = ctxPaciente(T.tenantId, p.id);
    for (const t of ['refeicoes_modelo', 'refeicoes_modelo_itens']) {
      expect((await withTenant(T.ctx, (tx) => tx.execute(sql`select 1 from ${sql.identifier(t)}`), app.db)).rows.length, t).toBeGreaterThan(0);
      expect((await withTenant(paciente, (tx) => tx.execute(sql`select 1 from ${sql.identifier(t)}`), app.db)).rows, t).toEqual([]);
    }
    expect(await listarMinhasRefeicoes(paciente, {}, app.db)).toEqual([]);
  });
});

describe('selo de IA nas refeições salvas (BB-17, spec §7)', () => {
  const CODIGO = 'ficticio-selo-refeicao';
  const marcaDaRefeicao = async (T: TenantDeTeste, id: string) =>
    (await linhas(T)).find((r) => r.id === id)!.comApoioIa;
  const marcas = async (T: TenantDeTeste, id: string) =>
    (await withTenant(T.ctx, (tx) => tx.select({ ia: mealPlans.iaOrigemEm, apoio: mealPlans.comApoioIa, revisao: mealPlans.revisao }).from(mealPlans).where(eq(mealPlans.id, id)), app.db))[0];
  const salvarDe = async (T: TenantDeTeste, planId: string) => (await salvarComoMinhaRefeicao(T.ctx, { ...almoco(), planId }, deps)).id;
  const carregarEm = async (T: TenantDeTeste, id: string, planId: string) => (await refeicaoParaPlano(T.ctx, id, 'calculado', planId, VAZIO, app.db)).refeicao;

  async function rascunhoDe(T: TenantDeTeste, iaOrigemEm: Date | null = null) {
    const p = await novoPaciente(app.db, T.ctx);
    const id = await withTenant(T.ctx, (tx) => criarRascunhoTx(tx, T.tenantId, p.id, { iaOrigemEm }), app.db);
    return { p, id };
  }
  async function daBiblioteca(T: TenantDeTeste) {
    await carregarBiblioteca(owner.pool, [aprovadoComCodigo(planoFicticioA(), CODIGO)]);
    const p = await novoPaciente(app.db, T.ctx);
    return (await usarNoPaciente(T.ctx, CODIGO, p.id, T.tenant.fuso, deps)).id;
  }
  /** O salvamento automático do editor, com a refeição carregada no fim do rascunho. */
  async function gravarNoRascunho(T: TenantDeTeste, planId: string, refeicao: Awaited<ReturnType<typeof carregarEm>>, revisao?: number) {
    const plano = (await carregarPlano(T.ctx, planId, app.db))!;
    const estado = reduzir(estadoInicial(paraCliente(plano)), { tipo: 'carregarRefeicao', refeicao });
    return salvarRascunho(T.ctx, planId, { ...paraEnvio(estado, revisao ?? plano.revisao), envio: randomUUID() }, deps);
  }

  it('a refeição salva de plano da biblioteca (paciente ou modelo), com a marca de IA ou de modelo com apoio fica marcada; de plano feito à mão, não; alterar mantém', async () => {
    const T = await novoTenant(app.db);
    const rascunhoBiblioteca = await daBiblioteca(T);
    const modeloBiblioteca = (await copiarParaModelos(T.ctx, CODIGO, deps)).id;
    const { id: comIa } = await rascunhoDe(T, new Date('2026-10-14T12:00:00Z'));
    const doRascunho = await salvarDe(T, rascunhoBiblioteca);
    expect(await marcaDaRefeicao(T, doRascunho)).toBe(true);
    expect(await marcaDaRefeicao(T, await salvarDe(T, modeloBiblioteca))).toBe(true);
    expect(await marcaDaRefeicao(T, await salvarDe(T, comIa))).toBe(true);
    const { id: modelo } = await criarModelo(T.ctx, 'Recebe a marcada', deps);
    await carregarEm(T, doRascunho, modelo);
    expect(await marcaDaRefeicao(T, await salvarDe(T, modelo))).toBe(true);
    const manual = await salvarDe(T, (await rascunhoDe(T)).id);
    expect(await marcaDaRefeicao(T, manual)).toBe(false);
    for (const [id, esperado] of [[doRascunho, true], [manual, false]] as const) {
      await alterarMinhaRefeicao(T.ctx, id, { ...almoco(), nome: 'Alterada' }, deps);
      expect(await marcaDaRefeicao(T, id)).toBe(esperado);
    }
  });

  it('carregar refeição marcada no rascunho de outro paciente marca o plano (mantendo a marca que já havia), sem conflito no salvamento; o selo sai no app e no PDF', async () => {
    const T = await novoTenant(app.db);
    const marcada = await salvarDe(T, await daBiblioteca(T));
    const p = await pacienteComConta(app.db, T);
    const { id } = await criarRascunho(T.ctx, p.paciente.id, deps);
    const antes = await marcas(T, id);
    expect(antes.ia).toBeNull();
    const refeicao = await carregarEm(T, marcada, id);
    const depois = await marcas(T, id);
    expect(depois.ia).not.toBeNull();
    expect(depois.revisao).toBe(antes.revisao);
    await carregarEm(T, marcada, id);
    expect((await marcas(T, id)).ia).toEqual(depois.ia);
    await expect(gravarNoRascunho(T, id, refeicao, antes.revisao)).resolves.toEqual({ revisao: antes.revisao + 1 });
    expect((await marcas(T, id)).ia).toEqual(depois.ia);
    await publicarPlano(T.ctx, p.paciente.id, id, deps);
    expect(await planoDoPaciente({ ...ctxPaciente(T.tenantId, p.paciente.id), actorUserId: p.userId }, T.tenant.fuso, { db: app.db })).toMatchObject({ seloIa: true });
    const plano = (await carregarPlano(T.ctx, id, app.db))!;
    const pdf = await renderizarPlano({ plano, nutricionista: { nome: 'Debby Silva', crn: null }, paciente: 'Ana Souza', data: '01/10/2026', cor: '#047857', logo: null });
    expect(textoDoPdf(pdf)).toContain('apoio de IA');
  });

  it('refeição sem marca não muda nada no plano de destino', async () => {
    const T = await novoTenant(app.db);
    const semMarca = await salvarDe(T, (await rascunhoDe(T)).id);
    const { id } = await rascunhoDe(T);
    const { id: modelo } = await criarModelo(T.ctx, 'Sem marca', deps);
    await carregarEm(T, semMarca, id);
    await carregarEm(T, semMarca, modelo);
    expect(await marcas(T, id)).toEqual({ ia: null, apoio: false, revisao: 0 });
    expect(await marcas(T, modelo)).toEqual({ ia: null, apoio: false, revisao: 0 });
  });

  it('em modelo a marca vai em com_apoio_ia; o paciente criado dele, direto ou depois de salvo de novo como modelo, ganha o selo', async () => {
    const T = await novoTenant(app.db);
    const marcada = await salvarDe(T, (await rascunhoDe(T, new Date('2026-10-14T12:00:00Z'))).id);
    const { id: modelo } = await criarModelo(T.ctx, 'Com a refeição marcada', deps);
    const refeicao = await carregarEm(T, marcada, modelo);
    await gravarNoRascunho(T, modelo, refeicao, 0);
    expect(await marcas(T, modelo)).toMatchObject({ ia: null, apoio: true });
    const { id: copia } = await salvarComoModelo(T.ctx, modelo, 'Cópia do modelo', deps);
    for (const origem of [modelo, copia]) {
      const p = await novoPaciente(app.db, T.ctx);
      const { id } = await criarDeModelo(T.ctx, origem, p.id, deps);
      expect((await marcas(T, id)).ia).not.toBeNull();
      const { id: denovo } = await salvarComoModelo(T.ctx, id, 'Do paciente', deps);
      expect(await marcas(T, denovo)).toMatchObject({ ia: null, apoio: true });
    }
  });

  it('de modelo sugerido pela IA, ainda não aprovado ou aprovado, a refeição salva fica marcada e leva o selo ao paciente', async () => {
    const T = await novoTenant(app.db);
    const g = await geracaoNoBanco(app.db, T.ctx, { status: 'pronta' });
    const [sugerido] = await withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => tx.insert(mealPlans).values({ tenantId: T.tenantId, isTemplate: true, titulo: 'Sugestão', iaGeracaoId: g }).returning({ id: mealPlans.id }), app.db);
    const antes = await salvarDe(T, sugerido.id); // o editor deixa salvar a refeição da sugestão ainda não aprovada
    expect(await marcaDaRefeicao(T, antes)).toBe(true);
    await aprovarModeloPlano(T.ctx, sugerido.id, deps);
    expect(await marcaDaRefeicao(T, await salvarDe(T, sugerido.id))).toBe(true);
    const { id } = await rascunhoDe(T);
    await carregarEm(T, antes, id);
    expect((await marcas(T, id)).ia).not.toBeNull();
  });

  it('plano ausente, inválido ou de outro consultório: recusa, nada gravado; plano publicado ou arquivado nunca é alterado; paciente bloqueado, nada', async () => {
    const T = await novoTenant(app.db);
    const O = await novoTenant(app.db);
    const marcada = await salvarDe(T, (await rascunhoDe(T, new Date('2026-10-14T12:00:00Z'))).id);
    const total = (await linhas(T)).length;
    const { id: alheio } = await criarModelo(O.ctx, 'De outro', deps);
    const nada = { geral: MSG_PLANO.naoEncontrado };
    for (const planId of ['x', '', randomUUID(), alheio]) {
      expect(await erros(salvarComoMinhaRefeicao(T.ctx, { ...almoco(), planId }, deps))).toEqual(nada);
      expect(await erros(refeicaoParaPlano(T.ctx, marcada, 'calculado', planId, VAZIO, app.db))).toEqual(nada);
    }
    // aba aberta antes da publicação desta versão: não manda o plano (nem a contagem da tela)
    const atualize = { geral: MSG_PLANO.atualizePagina };
    expect(MSG_PLANO.atualizePagina).toBe('Atualize a página e tente de novo.');
    for (const planId of [undefined, null]) {
      expect(await erros(salvarComoMinhaRefeicao(T.ctx, { ...almoco(), planId }, deps))).toEqual(atualize);
      expect(await erros(refeicaoParaPlano(T.ctx, marcada, 'calculado', planId as unknown as string, undefined as never, app.db))).toEqual(atualize);
    }
    expect(await linhas(T)).toHaveLength(total);
    expect(await marcas(O, alheio)).toMatchObject({ ia: null, apoio: false });

    const { p, id: v1 } = await rascunhoDe(T);
    await gravarNoRascunho(T, v1, await carregarEm(T, await salvarDe(T, v1), v1));
    await publicarPlano(T.ctx, p.id, v1, deps);
    const naoEditavel = { geral: MSG_PLANO.naoEditavel };
    expect(await erros(carregarEm(T, marcada, v1))).toEqual(naoEditavel);
    await withTenant(T.ctx, (tx) => tx.update(mealPlans).set({ status: 'arquivado' }).where(eq(mealPlans.id, v1)), app.db);
    expect(await erros(carregarEm(T, marcada, v1))).toEqual(naoEditavel);
    expect(await marcas(T, v1)).toMatchObject({ ia: null, apoio: false });

    const bloqueado = await rascunhoDe(T);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado' }).where(eq(patients.id, bloqueado.p.id)), app.db);
    await expect(carregarEm(T, marcada, bloqueado.id)).rejects.toThrow(RefeicaoModeloError);
    expect((await marcas(T, bloqueado.id)).ia).toBeNull();
  });

  it('a refeição que não cabe na tela é recusada antes de marcar o plano; no texto livre os itens não contam', async () => {
    const T = await novoTenant(app.db);
    const marcada = await salvarDe(T, (await rascunhoDe(T, new Date('2026-10-14T12:00:00Z'))).id);
    const { id } = await rascunhoDe(T);
    const carregar = (tela: { refeicoes: number; itens: number }, modo: 'calculado' | 'livre' = 'calculado') => refeicaoParaPlano(T.ctx, marcada, modo, id, tela, app.db);
    for (const tela of [{ refeicoes: MAX_REFEICOES, itens: 0 }, { refeicoes: 0, itens: MAX_ITENS - 1 }])
      expect(await erros(carregar(tela))).toEqual({ geral: MSG_PLANO.limite });
    for (const tela of [undefined, { refeicoes: -1, itens: 0 }, { refeicoes: 0, itens: 1.5 }])
      expect(await erros(carregar(tela as never))).toEqual({ geral: MSG_PLANO.invalido });
    expect((await marcas(T, id)).ia).toBeNull();
    expect(await carregar({ refeicoes: MAX_REFEICOES - 1, itens: MAX_ITENS - 2 })).toMatchObject({ marcaIa: true });
    expect(await carregar({ refeicoes: 0, itens: MAX_ITENS }, 'livre')).toMatchObject({ refeicao: { itens: [] } });
  });

  it('diz se o plano de paciente ficou marcado; em modelo e com refeição sem marca, não', async () => {
    const T = await novoTenant(app.db);
    const marcada = await salvarDe(T, (await rascunhoDe(T, new Date('2026-10-14T12:00:00Z'))).id);
    const semMarca = await salvarDe(T, (await rascunhoDe(T)).id);
    const { id } = await rascunhoDe(T);
    const { id: modelo } = await criarModelo(T.ctx, 'Sem linha de marca', deps);
    const carregar = (refeicao: string, planId: string) => refeicaoParaPlano(T.ctx, refeicao, 'calculado', planId, VAZIO, app.db);
    expect(await carregar(semMarca, id)).toMatchObject({ marcaIa: false });
    expect(await carregar(marcada, id)).toMatchObject({ marcaIa: true });
    expect(await carregar(marcada, modelo)).toMatchObject({ marcaIa: false });
  });

  it('refeição em texto livre recusada num plano com alimentos não marca o destino', async () => {
    const T = await novoTenant(app.db);
    const { id: origem } = await rascunhoDe(T, new Date('2026-10-14T12:00:00Z'));
    const { id: sopa } = await salvarComoMinhaRefeicao(T.ctx, { planId: origem, nome: 'Sopa', tipo: 'Jantar', horario: '', observacao: '', modo: 'livre', descricaoLivre: 'Sopa', itens: [] }, deps);
    const { id } = await rascunhoDe(T);
    expect(await erros(carregarEm(T, sopa, id))).toEqual({ geral: MSG_MINHAS_REFEICOES.soNoLivre });
    expect((await marcas(T, id)).ia).toBeNull();
  });

  const esperandoTrava = () =>
    expect.poll(async () => Number((await owner.pool.query(`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)).rows[0].n), { timeout: 10_000 });

  it('carregar enquanto publica: o "Carregar" espera a trava do paciente, vem depois da publicação e é recusado sem marcar', async () => {
    const T = await novoTenant(app.db);
    const marcada = await salvarDe(T, (await rascunhoDe(T, new Date('2026-10-14T12:00:00Z'))).id);
    const { p, id } = await rascunhoDe(T);
    await gravarNoRascunho(T, id, await carregarEm(T, await salvarDe(T, id), id));
    const trava = await owner.pool.connect();
    let resultados: Promise<PromiseSettledResult<unknown>[]>;
    try {
      await trava.query('begin');
      await trava.query('select 1 from patients where id = $1 for update', [p.id]);
      const publicacao = publicarPlano(T.ctx, p.id, id, deps);
      await esperandoTrava().toBe(1);
      const carga = carregarEm(T, marcada, id);
      resultados = Promise.allSettled([publicacao, carga]);
      await esperandoTrava().toBe(2);
    } finally {
      await trava.query('commit');
      trava.release();
    }
    const [publicacao, carga] = await resultados;
    expect(publicacao.status).toBe('fulfilled');
    expect(carga).toMatchObject({ status: 'rejected', reason: { erros: { geral: MSG_PLANO.naoEditavel } } });
    expect((await marcas(T, id)).ia).toBeNull();
  });

  it('o plano que deixa de ser rascunho enquanto o "Carregar" espera a linha dele não é marcado', async () => {
    const T = await novoTenant(app.db);
    const marcada = await salvarDe(T, (await rascunhoDe(T, new Date('2026-10-14T12:00:00Z'))).id);
    const { id } = await rascunhoDe(T);
    const trava = await owner.pool.connect();
    let carga: Promise<PromiseSettledResult<unknown>[]>;
    try {
      await trava.query('begin');
      await trava.query(`update meal_plans set status = 'arquivado' where id = $1`, [id]);
      carga = Promise.allSettled([carregarEm(T, marcada, id)]);
      await esperandoTrava().toBe(1);
    } finally {
      await trava.query('commit');
      trava.release();
    }
    expect((await carga)[0]).toMatchObject({ status: 'rejected', reason: { erros: { geral: MSG_PLANO.naoEditavel } } });
    expect((await marcas(T, id)).ia).toBeNull();
  });
});
