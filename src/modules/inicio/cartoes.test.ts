import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { consultorioDoChat, mensagemDoDono, pacienteDoChat } from '../../../test/mensagens';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import type { Db } from '@/db/client';
import { auditLog } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { CartaoMensagens } from '@/app/painel/inicio/mensagens';
import { CartaoTarefas } from '@/app/painel/inicio/tarefas';
import { criarTarefa, concluirTarefa } from '@/modules/tarefas/tarefas';
import { tenants } from '@/db/schema';
import { count } from 'drizzle-orm';
import { eq } from 'drizzle-orm';
import { MAPA_DE_CARTOES } from '@/app/painel/inicio/mapa';
import { lerInicio } from '@/modules/agenda/inicio';
import { CARTOES_DO_INICIO, type CartaoDoInicio } from './cartoes';
import { MSG_INICIO_CARTOES, MSG_INICIO_OUTROS } from './textos';

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(() => Promise.all([app.pool.end(), owner.pool.end()]));
const agora = new Date('2026-10-20T15:00:00Z');

const dado = (r: Awaited<ReturnType<typeof lerInicio>>, id: string) => r.cartoes.find((c) => c.id === id)?.dados;
async function inicioDe(T: Awaited<ReturnType<typeof novoTenant>>) {
  const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  return lerInicio(T.ctx, tenant, agora, { whatsappLigado: false }, app.db);
}

describe('registro de cartões do Início (Plano 28, T1, RN-583)', () => {
  it('ids únicos, na ordem de hoje (spec §4.3, com os cartões do Plano 23 depois dos critérios), só da nutricionista', () => {
    const ids = CARTOES_DO_INICIO.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      'proxima', 'hoje', 'diarios', 'agenda-dia', 'app-semana', 'agenda-resumo', 'criterios',
      'solicitacoes', 'aniversariantes', 'tarefas', 'mensagens', 'opinioes-novas', 'pedidos-titular', 'documentos-aguardando', 'atalhos',
    ]);
    for (const c of CARTOES_DO_INICIO) expect(c.papeis, c.id).toEqual(['nutri']);
  });

  it('todo id do registro tem componente no mapa e vice-versa', () => {
    expect(Object.keys(MAPA_DE_CARTOES).sort()).toEqual(CARTOES_DO_INICIO.map((c) => c.id).sort());
  });

  it('todo `guia` declarado aparece literal (data-guia="…") no .tsx do cartão (o manual guiado aponta para ele)', () => {
    for (const c of CARTOES_DO_INICIO.filter((x) => x.guia)) {
      const arquivo = readFileSync(`src/app/painel/inicio/${c.id}.tsx`, 'utf8');
      expect(arquivo, c.id).toContain(`data-guia="${c.guia}"`);
    }
  });

  it('os títulos dos cartões são os de antes da refatoração (US-570: "Cartões de hoje sem mudança")', () => {
    expect(MSG_INICIO_CARTOES).toEqual({
      proxima: 'Próxima consulta',
      hoje: 'Hoje',
      diarios: 'Diários para ver',
      agendaDoDia: 'Agenda do dia',
      appSemana: 'Pacientes no app esta semana',
      agendaResumo: 'Agenda',
      criterios: 'Critérios de sucesso',
      pedidosTitular: 'Pedidos do titular',
      documentosAguardando: 'Documentos aguardando assinatura',
      atalhos: 'Atalhos',
    });
  });

  it('RN-584: "Diários para ver" não aparece sem paciente ativo com conta e sem registro novo; aparece com paciente ativo com conta', async () => {
    const T = await novoTenant(app.db);
    await novoPaciente(app.db, T.ctx); // sem conta no app
    expect(dado(await inicioDe(T), 'diarios')).toBeUndefined();
    await pacienteComConta(app.db, T);
    expect(dado(await inicioDe(T), 'diarios')).toBe(0);
  });

  it('um `ler` que lança derruba o Início (RN-586), e o cartão novo entra no fim com uma linha', async () => {
    const T = await novoTenant(app.db);
    const lista = CARTOES_DO_INICIO as CartaoDoInicio[];
    const ok: CartaoDoInicio = { id: 'teste-ok', papeis: ['nutri'], aparece: () => true, ler: async () => 7 };
    lista.push(ok);
    try {
      expect(dado(await inicioDe(T), 'teste-ok')).toBe(7);
      lista.pop();
      lista.push({ id: 'teste-quebrado', papeis: ['nutri'], aparece: () => true, ler: async () => { throw new Error('falhou'); } });
      await expect(inicioDe(T)).rejects.toThrow('falhou');
    } finally {
      while (lista.some((c) => c.id.startsWith('teste-'))) lista.pop();
    }
  });
});

/** Conta as transações abertas no `db` (o `lerInicio` abre uma só, RN-586). */
function contandoTransacoes(db: Db): { db: Db; n: () => number } {
  let n = 0;
  const contado = new Proxy(db, {
    get(alvo, chave, rec) {
      if (chave === 'transaction') return (...a: Parameters<Db['transaction']>) => (n++, alvo.transaction(...a));
      return Reflect.get(alvo, chave, rec);
    },
  });
  return { db: contado, n: () => n };
}

describe('cartões "Tarefas de hoje" (29) e "Mensagens" (25) pelo registro (Plano 28, T10c, RN-585)', () => {
  const criadaEm = new Date('2026-10-10T12:00:00Z');
  const tarefa = (T: Awaited<ReturnType<typeof novoTenant>>, titulo: string, prazo: string | null, extra: Record<string, unknown> = {}) =>
    criarTarefa(T.ctx, { titulo, ...(prazo ? { prazo } : {}), ...extra }, { db: app.db, agora: criadaEm });
  const html = (c: (p: never) => unknown, dados: unknown) => renderToStaticMarkup(createElement(c as never, { dados, fuso: 'America/Sao_Paulo' } as never));

  it('tarefas: só os números (atrasadas e de hoje); título e paciente nunca saem do `ler`; a concluída e a de outro dia não contam', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { nome: 'Maria Sigilosa' });
    await tarefa(T, 'Ligar para Maria Sigilosa', '2026-10-20', { patientId: p.id });
    await tarefa(T, 'Comprar fita métrica', '2026-10-20');
    await tarefa(T, 'Enviar relatório atrasado', '2026-10-18');
    await tarefa(T, 'Revisar planos', '2026-10-25'); // futura
    await tarefa(T, 'Sem prazo', null);
    const feita = await tarefa(T, 'Já feita', '2026-10-19');
    await concluirTarefa(T.ctx, feita.id, { db: app.db, agora: criadaEm });
    const r = await inicioDe(T);
    expect(dado(r, 'tarefas')).toEqual({ atrasadas: 1, hoje: 2 });
    expect(JSON.stringify(r.cartoes)).not.toMatch(/Sigilosa|fita m|relat[óo]rio atrasado|Revisar/);
  });

  it('tarefas: sem tarefa para hoje nem atrasada o cartão não aparece', async () => {
    const T = await novoTenant(app.db);
    expect(dado(await inicioDe(T), 'tarefas')).toBeUndefined();
    await tarefa(T, 'Futura', '2026-10-30');
    expect(dado(await inicioDe(T), 'tarefas')).toBeUndefined();
  });

  it('tarefas: plurais da §6.2 ("2 para hoje · 1 atrasada", "1 para hoje · 3 atrasadas", "Nenhuma para hoje · 1 atrasada", sem atrasada a parte some) e o link "Ver tarefas"', () => {
    const texto = (d: { atrasadas: number; hoje: number }) => html(CartaoTarefas, d).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    expect(texto({ hoje: 2, atrasadas: 1 })).toContain('2 para hoje · 1 atrasada');
    expect(texto({ hoje: 1, atrasadas: 3 })).toContain('1 para hoje · 3 atrasadas');
    expect(texto({ hoje: 0, atrasadas: 1 })).toContain('Nenhuma para hoje · 1 atrasada');
    expect(texto({ hoje: 2, atrasadas: 0 })).toMatch(/2 para hoje Ver tarefas$/);
    expect(html(CartaoTarefas, { hoje: 1, atrasadas: 0 })).toMatch(/<h2[^>]*>Tarefas de hoje<\/h2>/);
    expect(html(CartaoTarefas, { hoje: 1, atrasadas: 0 })).toMatch(/href="\/painel\/tarefas"[^>]*>Ver tarefas</);
    expect(MSG_INICIO_OUTROS.tarefas.atrasadas(0)).toBe('');
  });

  it('mensagens: só o número de conversas com mensagem do paciente não lida (sem nome nem texto); liberada sem não lida mostra 0; sem conversa liberada nem não lida, nada', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    expect(dado(await inicioDe(T), 'mensagens')).toBeUndefined();
    const a = await pacienteDoChat(app.db, T, { nome: 'Ana Reservada' });
    expect(dado(await inicioDe(T), 'mensagens')).toBe(0); // liberada, nada não lido
    for (const [c, texto] of [[a, 'segredo da Ana'], [await pacienteDoChat(app.db, T, { nome: 'Bia Reservada' }), 'segredo da Bia'], [await pacienteDoChat(app.db, T, { nome: 'Cris Reservada' }), 'segredo da Cris']] as const) {
      await mensagemDoDono(owner.pool, T, c, { texto });
    }
    await mensagemDoDono(owner.pool, T, a, { texto: 'outra da Ana' }); // a mesma conversa conta uma vez
    const r = await inicioDe(T);
    expect(dado(r, 'mensagens')).toBe(3);
    expect(JSON.stringify(r.cartoes)).not.toMatch(/Reservada|segredo|outra da Ana/);
  });

  it('mensagens: plurais e o link "Abrir Mensagens"', () => {
    const texto = (n: number) => html(CartaoMensagens, n).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    expect(texto(1)).toContain('1 conversa com mensagem não lida');
    expect(texto(3)).toContain('3 conversas com mensagem não lida');
    expect(texto(0)).toContain('Nenhuma conversa com mensagem não lida');
    expect(html(CartaoMensagens, 3)).toMatch(/<h2[^>]*>Mensagens<\/h2>/);
    expect(html(CartaoMensagens, 3)).toMatch(/href="\/painel\/mensagens"[^>]*>Abrir Mensagens</);
  });

  it('continua uma transação só no lerInicio, com os dois cartões, e nenhuma linha no audit_log', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    const c = await pacienteDoChat(app.db, T);
    await mensagemDoDono(owner.pool, T, c);
    await tarefa(T, 'Hoje', '2026-10-20');
    const noAudit = async () => (await withTenant(T.ctx, (tx) => tx.select({ n: count() }).from(auditLog), app.db))[0].n;
    const antes = await noAudit();
    const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    const t = contandoTransacoes(app.db);
    const r = await lerInicio(T.ctx, tenant, agora, { whatsappLigado: false }, t.db);
    expect(t.n()).toBe(1);
    expect([dado(r, 'tarefas'), dado(r, 'mensagens')]).toEqual([{ atrasadas: 0, hoje: 1 }, 1]);
    expect(await noAudit()).toBe(antes);
  });

  it('a recepção e o paciente nunca recebem os cartões (papéis só `nutri`)', () => {
    for (const id of ['tarefas', 'mensagens']) expect(CARTOES_DO_INICIO.find((c) => c.id === id)?.papeis).toEqual(['nutri']);
  });
});
