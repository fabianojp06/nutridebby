import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../../../../../test/db';
import { novoPaciente, novoTenant } from '../../../../../../../test/pacientes';

/**
 * Plano 27, Tarefa 9b (US-526, RN-544; spec §6.2, §7): Anamnese › Recordatórios (navegação, lista em tabela e em cartões,
 * "Novo recordatório"), o editor novo e o de um recordatório salvo — os textos da §6.2 e o paciente bloqueado só em leitura —,
 * com o banco de verdade.
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown; paciente: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('../../prontuario', () => ({ carregarProntuario: vi.fn(async () => sessao.atual) }));
vi.mock('./actions', () => ({ salvarRecordatorioAction: vi.fn() }));

const { default: Lista } = await import('./page');
const { default: Novo } = await import('./novo/page');
const { default: Um } = await import('./[recordatorioId]/page');
const { closeDb } = await import('@/db/client');
const { patients } = await import('@/db/schema');
const { idTaco } = await import('@/modules/alimentos/taco');
const { hojeNoFuso, somarDias } = await import('@/modules/pacientes/datas');
const { MSG_RECORDATORIO: M } = await import('@/modules/recordatorio/constantes');
const { salvarRecordatorio } = await import('@/modules/recordatorio/recordatorios');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const FUSO = 'America/Sao_Paulo';

async function cenario() {
  const T = await novoTenant(app.db);
  const p = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' });
  const usar = async () => {
    const [atual] = await owner.db.select().from(patients).where(eq(patients.id, p.id));
    sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, fuso: FUSO, nomeExibicao: T.tenant.nomeExibicao }, paciente: { ...atual, nomeSocial: null } };
  };
  await usar();
  const salvar = (dia: string, itens: unknown[], x: Record<string, unknown> = {}) =>
    salvarRecordatorio(T.ctx, p.id, null, { diaRelatado: dia, diaAtipico: false, observacao: '', refeicoes: [{ refeicao: 'Café da manhã', horario: '07:30', itens }], ...x }, { fuso: FUSO }, { db: app.db });
  return { T, p, usar, salvar };
}
const render = async (Pagina: (p: never) => Promise<unknown>, params: Record<string, string>, sp: Record<string, string> = {}) =>
  renderToStaticMarkup((await Pagina({ params: Promise.resolve(params), searchParams: Promise.resolve(sp) } as never)) as never);
const navDe = (h: string) => /<nav aria-label="Seções da anamnese">[\s\S]*?<\/nav>/.exec(h)?.[0] ?? '';
const ontem = () => somarDias(hojeNoFuso(FUSO), -1);

describe('Anamnese › Recordatórios: a lista', () => {
  it('vazia: navegação com "Recordatórios" atual, o título, "Novo recordatório" e "Nenhum recordatório."', async () => {
    const { p } = await cenario();
    const h = await render(Lista as never, { id: p.id });
    expect(navDe(h)).toMatch(/<a [^>]*aria-current="page"[^>]*>Recordatórios<\/a>/);
    expect(navDe(h)).toContain('>Anamneses</a>');
    expect(h).toContain(M.titulo);
    expect(h).toContain(`href="/painel/pacientes/${p.id}/anamnese/recordatorios/novo"`);
    expect(h).toContain(M.novo);
    expect(h).toContain(M.vazio);
    expect(h).not.toContain('<table');
  });

  it('com recordatórios: tabela com caption e th scope, cartões a 360 px, "Fora do comum" em texto, "Sem cálculo" no que não tem valor; sem o alimento', async () => {
    const { p, salvar } = await cenario();
    await salvar(ontem(), [{ id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: null }]);
    await salvar(somarDias(ontem(), -1), [{ id: randomUUID(), foodId: null, descricao: 'Bolo MARCADOR-ALIMENTO' }], { diaAtipico: true });
    const h = await render(Lista as never, { id: p.id });
    expect(h).toContain(`<caption class="sr-only">${M.caption}</caption>`);
    for (const c of [M.colunas.dia, M.colunas.itens, M.colunas.energia]) expect(h).toContain(`<th scope="col" class="px-2 py-1">${c}</th>`);
    expect(h).toContain(`aria-label="${M.caption}"`); // a lista de cartões
    expect(h).toContain(M.foraDoComum);
    expect(h).toContain(M.semCalculo);
    expect(h).toMatch(/\d+ kcal/);
    expect(h).not.toContain('MARCADOR-ALIMENTO');
    expect(h).toMatch(/href="\/painel\/pacientes\/[^"]+\/anamnese\/recordatorios\/[0-9a-f-]{36}"/);
  });

  it('paciente bloqueado: só leitura, sem "Novo recordatório", com "Paciente bloqueado: só consulta."; arquivado ainda registra', async () => {
    const { p, usar } = await cenario();
    await owner.db.execute(sql`update patients set status = 'arquivado' where id = ${p.id}`);
    await usar();
    expect(await render(Lista as never, { id: p.id })).toContain(M.novo);
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p.id}`);
    await usar();
    const h = await render(Lista as never, { id: p.id });
    expect(h).toContain(M.bloqueado);
    expect(h).not.toContain(M.novo);
  });
});

describe('Anamnese › Recordatórios › Novo e o editor', () => {
  it('os textos da §6.2: dia relatado com a dica, "Dia fora do comum", "Incluir refeição", "Item sem cadastro", "Total do dia", "Ver todos os nutrientes", "Salvar recordatório"', async () => {
    const { p } = await cenario();
    const h = await render(Novo as never, { id: p.id });
    for (const t of [M.novo, M.diaRelatado, M.diaDica, M.diaForaDoComum, M.incluirRefeicao, M.itemSemCadastro, M.totalDoDia, M.verNutrientes, M.salvar, M.observacao]) expect(h, t).toContain(t);
    expect(h).toContain(`value="${ontem()}"`); // "Normalmente, o dia anterior à consulta."
    expect(h).toContain(`max="${hojeNoFuso(FUSO)}"`);
    expect(h).toContain(`min="${somarDias(hojeNoFuso(FUSO), -30)}"`);
    // a região viva do "salvo" existe vazia (antes do texto) e o total não é região viva
    expect(h).toMatch(/<p role="status"[^>]*class="sr-only"><\/p>/);
    const aside = /<aside[\s\S]*?<\/aside>/.exec(h)![0];
    expect(aside).not.toContain('aria-live');
    expect(aside).not.toContain('role="status"');
    expect(aside).toContain('data-guia="recordatorio-total"');
    expect(h).toContain('data-guia="recordatorio-incluir-refeicao"');
  });

  it('paciente bloqueado: só "Paciente bloqueado: só consulta.", sem editor', async () => {
    const { p, usar } = await cenario();
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p.id}`);
    await usar();
    const h = await render(Novo as never, { id: p.id });
    expect(h).toContain(M.bloqueado);
    expect(h).not.toContain(M.salvar);
  });
});

describe('Anamnese › Recordatórios › um recordatório', () => {
  it('abre com os itens, o total e "1 item sem cálculo"; um recordatório inexistente ou de outro paciente é 404', async () => {
    const { p, salvar } = await cenario();
    const { id } = await salvar(ontem(), [{ id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: null, preparo: 'na chapa' }, { id: randomUUID(), foodId: null, descricao: 'Bolo da vizinha' }], { observacao: 'Dia corrido.' });
    const h = await render(Um as never, { id: p.id, recordatorioId: id });
    expect(h).toContain(M.totalDoDia);
    expect(h).toContain(M.itensSemCalculo(1));
    expect(h).toContain(M.semCalculo);
    expect(h).toContain('value="na chapa"');
    expect(h).toContain('Bolo da vizinha');
    expect(h).toContain('Dia corrido.');
    expect(h).toContain(M.salvar);
    await expect(render(Um as never, { id: p.id, recordatorioId: randomUUID() })).rejects.toThrow('NEXT_NOT_FOUND');
    const outro = await novoPaciente(app.db, (await cenario()).T.ctx);
    await expect(render(Um as never, { id: outro.id, recordatorioId: id })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('bloqueado: o editor fica em leitura (sem "Salvar recordatório") com o aviso', async () => {
    const { p, salvar, usar } = await cenario();
    const { id } = await salvar(ontem(), [{ id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: null }]);
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p.id}`);
    await usar();
    const h = await render(Um as never, { id: p.id, recordatorioId: id });
    expect(h).toContain(M.bloqueado);
    expect(h).not.toContain(M.salvar);
    expect(h).toContain('<fieldset disabled');
  });
});
