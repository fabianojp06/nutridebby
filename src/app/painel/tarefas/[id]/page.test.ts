import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { makeDb } from '../../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../test/pacientes';

/**
 * Plano 29, T3 (US-600, US-601, RN-601, RN-604, §7): "Nova tarefa" e a tela da tarefa com o banco de verdade — ajudas
 * ligadas por aria-describedby, o seletor com todos os ativos e arquivados (sem teto, sem bloqueados), o `?paciente=` da
 * ficha, e a tarefa invisível com "Tarefa não encontrada." na própria página.
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));

const { default: NovaTarefa } = await import('../nova/page');
const { default: TelaDaTarefa } = await import('./page');
const { closeDb } = await import('@/db/client');
const { withTenant } = await import('@/db/tenant');
const { patients } = await import('@/db/schema');
const { MSG_TAREFAS: M } = await import('@/modules/tarefas/constantes');
const { concluirTarefa, criarTarefa } = await import('@/modules/tarefas/tarefas');
const { LIMITE_LISTA } = await import('@/modules/pacientes/pacientes');
const { formatarData, hojeNoFuso } = await import('@/modules/pacientes/datas');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

async function tenant(): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant } };
  return T;
}
const nova = async (sp: Record<string, string> = {}) => renderToStaticMarkup(await NovaTarefa({ searchParams: Promise.resolve(sp) } as never));
const tela = async (id: string, sp: Record<string, string> = {}) =>
  renderToStaticMarkup(await TelaDaTarefa({ params: Promise.resolve({ id }), searchParams: Promise.resolve(sp) } as never));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/[ \t\n]+/g, ' ');
/** A tag de abertura do elemento com este id (atributos em qualquer ordem). */
const tag = (h: string, nome: string, id: string) => new RegExp(`<${nome} ([^>]*\\bid="${id}"[^>]*)>`).exec(h)?.[1] ?? '';
const opcoes = (h: string) => [...(/<select [^>]*name="paciente"[^>]*>([\s\S]*?)<\/select>/.exec(h)?.[1] ?? '').matchAll(/<option ([^>]*)>([^<]*)<\/option>/g)].map((m) => ({ attrs: m[1], nome: m[2] }));
/** A opção escolhida; "sem seleção" é a opção vazia ("Nenhum") marcada. */
const escolhida = (h: string) => opcoes(h).filter((o) => /\bselected=""/.test(o.attrs)).map((o) => o.nome);
const SEM = ['Nenhum'];
const mudarStatus = (T: TenantDeTeste, p: string, status: 'bloqueado' | 'arquivado') =>
  withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) =>
      status === 'bloqueado'
        ? tx.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p}`)
        : tx.execute(sql`update patients set status = 'arquivado' where id = ${p}`),
    app.db,
  );
const auditorias = async (T: TenantDeTeste, id: string) =>
  (await owner.pool.query(`select acao from audit_log where tenant_id = $1 and entidade = 'tarefas' and entidade_id = $2 and acao = 'ler'`, [T.tenantId, id])).rowCount;

describe('/painel/tarefas/nova (US-600, US-601)', () => {
  it('h1 "Nova tarefa"; os campos com os rótulos, os limites e as ajudas ligadas por aria-describedby; "Salvar tarefa"', async () => {
    await tenant();
    const h = await nova();
    expect(h).toMatch(/<h1 [^>]*>Nova tarefa<\/h1>/);
    const titulo = tag(h, 'input', 'titulo');
    expect(titulo).toContain('name="titulo"');
    expect(titulo).toContain('maxLength="200"');
    expect(titulo).toContain('aria-describedby="titulo-dica titulo-paciente-dica"');
    expect(h).toMatch(new RegExp(`<p id="titulo-dica"[^>]*>${M.ajudaTitulo}</p>`));
    // M2 da revisão normativa da T5a (RN-601): escolher o paciente em vez de escrever o nome
    expect(h).toMatch(new RegExp(`<p id="titulo-paciente-dica"[^>]*>${escapar(M.ajudaTituloPaciente)}</p>`));
    expect(h).toMatch(new RegExp(`<label for="titulo"[^>]*>${M.campoTitulo}</label>`));
    const detalhes = tag(h, 'textarea', 'detalhes');
    expect(detalhes).toContain('name="detalhes"');
    expect(detalhes).toContain('maxLength="2000"');
    expect(detalhes).toContain('aria-describedby="detalhes-dica"');
    expect(h).toMatch(new RegExp(`<p id="detalhes-dica"[^>]*>${M.ajudaDetalhes}</p>`));
    expect(h).toMatch(new RegExp(`<label for="detalhes"[^>]*>${escapar(M.campoDetalhes)}</label>`));
    expect(tag(h, 'input', 'prazo')).toContain('type="date"');
    expect(h).toMatch(new RegExp(`<label for="prazo"[^>]*>${escapar(M.campoPrazo)}</label>`));
    const paciente = tag(h, 'select', 'paciente');
    expect(paciente).toContain('name="paciente"');
    expect(paciente).toContain('aria-describedby="paciente-dica"');
    expect(h).toMatch(new RegExp(`<p id="paciente-dica"[^>]*>${escapar(M.ajudaPaciente)}</p>`));
    expect(h).toMatch(new RegExp(`<label for="paciente"[^>]*>${escapar(M.campoPaciente)}</label>`));
    expect(h).toMatch(new RegExp(`<button [^>]*type="submit"[^>]*>${M.salvar}</button>`));
    // sem "Concluir" nem "Excluir" na tarefa nova
    expect(h).not.toContain(M.acoes.excluir);
    expect(h).not.toContain('>Concluir<');
  });

  it('o seletor tem todos os ativos e arquivados (sem teto), sem os bloqueados e sem os de outro consultório', async () => {
    const T = await tenant();
    await withTenant(
      T.ctx,
      (tx) =>
        tx.insert(patients).values(
          Array.from({ length: LIMITE_LISTA + 1 }, (_, i) => ({
            tenantId: T.tenantId,
            nome: `Paciente ${String(i).padStart(3, '0')}`,
            dataNascimento: '1990-01-01',
            sexo: 'F' as const,
            email: `p${i}-${randomUUID().slice(0, 8)}@ex.com`,
          })),
        ),
      app.db,
    );
    const arquivada = await novoPaciente(app.db, T.ctx, { nome: 'Arquivada Lima' });
    await mudarStatus(T, arquivada.id, 'arquivado');
    const bloqueada = await novoPaciente(app.db, T.ctx, { nome: 'Bloqueada Rocha' });
    await mudarStatus(T, bloqueada.id, 'bloqueado');
    const outro = await novoTenant(app.db);
    await novoPaciente(app.db, outro.ctx, { nome: 'De Fora' });
    sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant } };
    const nomes = opcoes(await nova()).map((o) => o.nome);
    expect(nomes[0]).toBe('Nenhum');
    expect(nomes).toHaveLength(LIMITE_LISTA + 1 + 1 + 1); // os 501, a arquivada e a opção vazia
    expect(nomes).toContain('Arquivada Lima');
    expect(nomes).not.toContain('Bloqueada Rocha');
    expect(nomes).not.toContain('De Fora');
  });

  it('?paciente= da ficha vem escolhido; inválido, bloqueado ou de outro consultório fica sem seleção', async () => {
    const T = await tenant();
    const carla = await novoPaciente(app.db, T.ctx, { nome: 'Carla Souza' });
    expect(escolhida(await nova({ paciente: carla.id }))).toEqual(['Carla Souza']);
    const b = await novoPaciente(app.db, T.ctx, { nome: 'Bloqueada Rocha' });
    await mudarStatus(T, b.id, 'bloqueado');
    const outro = await novoTenant(app.db);
    const deFora = await novoPaciente(app.db, outro.ctx);
    for (const paciente of ['nao-e-uuid', b.id, deFora.id, randomUUID()]) expect(escolhida(await nova({ paciente })), paciente).toEqual(SEM);
    expect(escolhida(await nova())).toEqual(SEM);
  });
});

describe('/painel/tarefas/[id] (US-600, US-601, RN-604, RN-607)', () => {
  it('h1 "Tarefa"; o formulário com os valores gravados, "Criada em", "Concluir" e "Excluir tarefa"; abrir com paciente audita', async () => {
    const T = await tenant();
    const carla = await novoPaciente(app.db, T.ctx, { nome: 'Carla Souza' });
    const { id } = await criarTarefa(T.ctx, { titulo: 'Ligar para a Carla', detalhes: 'Confirmar o horário', prazo: '2026-11-30', paciente: carla.id });
    const h = await tela(id);
    expect(h).toMatch(/<h1 id="titulo-tarefa" tabindex="-1"[^>]*>Tarefa<\/h1>/);
    expect(tag(h, 'input', 'titulo')).toContain('value="Ligar para a Carla"');
    expect(h).toMatch(/<textarea [^>]*id="detalhes"[^>]*>Confirmar o horário<\/textarea>/);
    expect(tag(h, 'input', 'prazo')).toContain('value="2026-11-30"');
    expect(escolhida(h)).toEqual(['Carla Souza']);
    expect(h).toContain(`<input type="hidden" name="id" value="${id}"/>`);
    expect(texto(h)).toContain(M.criadaEm(formatarData(hojeNoFuso(T.tenant.fuso))));
    expect(h).toMatch(/<button [^>]*aria-label="Concluir: Ligar para a Carla"[^>]*>Concluir<\/button>/);
    expect(h).toMatch(new RegExp(`<button [^>]*>${M.acoes.excluir}</button>`));
    expect(h).toMatch(/<p role="status" tabindex="-1"[^>]*><\/p>/);
    expect(await auditorias(T, id)).toBe(1);
  });

  it('concluída: "Reabrir"; ?ok=concluida mostra a mensagem na região que recebe o foco', async () => {
    const T = await tenant();
    const { id } = await criarTarefa(T.ctx, { titulo: 'Enviar o recibo' });
    await concluirTarefa(T.ctx, id);
    const h = await tela(id, { ok: 'concluida' });
    expect(h).toMatch(/<button [^>]*aria-label="Reabrir: Enviar o recibo"[^>]*>Reabrir<\/button>/);
    expect(h).toMatch(new RegExp(`<p role="status" tabindex="-1"[^>]*>${escapar(M.ok.concluida)}</p>`));
    expect(escolhida(h)).toEqual(SEM);
    expect(await auditorias(T, id)).toBe(0); // sem paciente, sem auditRead
  });

  it('tarefa invisível (titular bloqueado), de outro consultório, inexistente ou id inválido: "Tarefa não encontrada." e "Voltar para Tarefas", sem o formulário', async () => {
    const T = await tenant();
    const carla = await novoPaciente(app.db, T.ctx);
    const { id: daBloqueada } = await criarTarefa(T.ctx, { titulo: 'Ligar', paciente: carla.id });
    await mudarStatus(T, carla.id, 'bloqueado');
    const outro = await novoTenant(app.db);
    sessao.atual = { ctx: outro.ctx, tenant: { id: outro.tenantId, ...outro.tenant } };
    const { id: deFora } = await criarTarefa(outro.ctx, { titulo: 'De fora' });
    sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant } };
    for (const id of [daBloqueada, deFora, randomUUID(), 'nao-e-uuid']) {
      const h = await tela(id);
      expect(texto(h), id).toContain(M.naoEncontrada);
      expect(h, id).toMatch(new RegExp(`<a [^>]*href="/painel/tarefas"[^>]*>${M.voltar}</a>`));
      expect(h, id).not.toContain('name="titulo"');
      expect(h, id).not.toContain('Ligar');
    }
  });
});

function escapar(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
