import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../test/pacientes';
import { auditLog } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { concluirTarefa, criarTarefa } from '@/modules/tarefas/tarefas';
import { montarAdicionar } from '../adicionar';
import { secoesDoInicio, type SecaoNoInicio } from '../inicio';
import type { PacienteDaSecao, TenantDaSecao } from '../tipos';
import { SECOES_DA_FICHA } from '.';
import { secaoTarefas } from './tarefas';

// Plano 29 (RN-608, TN-D43, TN-D74): a seção "Tarefas" no Início da ficha, pelo registro do Plano 18 — abertas e visíveis do
// paciente (RN-604), até 3 com o rótulo genérico "Tarefa" (nunca o título), prazo e situação; "Ver todos" na lista filtrada;
// "Tarefa" no grupo "Outros" do Adicionar, com o paciente; sem `leitura` (nenhum auditRead pela seção).
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

const FUSO = 'America/Sao_Paulo';
const TENANT: TenantDaSecao = { fuso: FUSO, documentosLiberados: true, examesPacienteAtivadoEm: null };
const comoPaciente = (p: { id: string; status: string; anonimizadoEm: Date | null }): PacienteDaSecao => ({ id: p.id, status: p.status, anonimizadoEm: p.anonimizadoEm });
const daSecao = (r: SecaoNoInicio[]) => r.find((s) => s.id === 'tarefas');
const UUID = '0b6c3c9e-8a3f-4a1d-9a54-6f7c2a1e9d11';

/** Dia 'AAAA-MM-DD' a `dias` de hoje no fuso (a seção usa o relógio de verdade). */
function diaDaqui(dias: number): string {
  const d = new Date(`${hojeNoFuso(FUSO)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
const criar = async (T: TenantDeTeste, input: Record<string, unknown>) => (await criarTarefa(T.ctx, input, { db: app.db })).id;
const worker = (T: TenantDeTeste) => ({ tenantId: T.tenantId, role: 'worker' as const });
const bloquear = (T: TenantDeTeste, p: string) =>
  withTenant(worker(T), (tx) => tx.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p}`), app.db);
/** As leituras (`ler`) gravadas no consultório. */
const leituras = (T: TenantDeTeste) => withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.tenantId, T.tenantId), eq(auditLog.acao, 'ler'))), app.db);

describe('seção "Tarefas" no Início (RN-608)', () => {
  it('no registro: última linha, título "Tarefas", sempre disponível, sem leitura nem noApp; "Ver todos" na lista filtrada e "Tarefa" em "Outros" com o paciente', () => {
    expect(SECOES_DA_FICHA.at(-3)).toBe(secaoTarefas); // a última é a de Consultas (Plano 23)
    expect(secaoTarefas.id).toBe('tarefas');
    expect(secaoTarefas.titulo).toBe('Tarefas');
    expect(secaoTarefas.aba).toBe('');
    expect(secaoTarefas.leitura).toBeUndefined();
    expect(secaoTarefas.noApp).toBeUndefined(); // o paciente não vê as tarefas (RN-611)
    expect(secaoTarefas.verTodos?.(UUID)).toBe(`/painel/tarefas?paciente=${UUID}`);
    for (const status of ['ativo', 'arquivado', 'bloqueado'])
      for (const total of [0, 1, Number.POSITIVE_INFINITY]) expect(secaoTarefas.disponivel(TENANT, { id: UUID, status, anonimizadoEm: null }, total)).toBe(true);
    expect(secaoTarefas.adicionar).toHaveLength(1);
    expect(montarAdicionar(UUID, [{ id: 'tarefas', podeAdicionar: true }])).toEqual([
      { grupo: 'outros', titulo: 'Outros', itens: [{ rotulo: 'Tarefa', href: `/painel/tarefas/nova?paciente=${UUID}` }] },
    ]);
  });

  it('o arquivo da seção não grava trilha (nem auditRead nem recordAudit) e só usa tarefasDoPaciente do módulo', () => {
    const src = readFileSync(path.resolve('src/modules/ficha/secoes/tarefas.ts'), 'utf8');
    expect(src).not.toMatch(/auditRead|recordAudit/);
    expect(src).toMatch(/import \{ tarefasDoPaciente \} from '@\/modules\/tarefas\/tarefas'/);
  });

  it('total = abertas do paciente; até 3 itens "Tarefa" na ordem do prazo, data = prazo ou criação, situação, href da tela; nunca o título nem os detalhes', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bruno Lima' });
    const semPrazo = await criar(T, { titulo: 'Ligar para a Carla', detalhes: 'Remarcar retorno', paciente: p.id });
    const amanha = await criar(T, { titulo: 'Enviar cardápio', prazo: diaDaqui(1), paciente: p.id });
    const ontem = await criar(T, { titulo: 'Conferir exames', prazo: diaDaqui(-1), paciente: p.id });
    const hoje = await criar(T, { titulo: 'Retorno por WhatsApp', prazo: diaDaqui(0), paciente: p.id });
    await concluirTarefa(T.ctx, await criar(T, { titulo: 'Concluída antes', prazo: diaDaqui(-3), paciente: p.id }), { db: app.db });
    await criar(T, { titulo: 'Do Bruno', prazo: diaDaqui(-2), paciente: outro.id });
    await criar(T, { titulo: 'Sem paciente', prazo: diaDaqui(-2) });

    const s = daSecao(await secoesDoInicio(T.ctx, TENANT, comoPaciente(p), { db: app.db }))!;
    expect(s).toMatchObject({ titulo: 'Tarefas', verTodos: `/painel/tarefas?paciente=${p.id}`, podeAdicionar: true });
    expect(s.resumo.total).toBe(4);
    for (const item of s.resumo.ultimos) expect(Object.keys(item).sort()).toEqual(['data', 'href', 'id', 'noApp', 'rotulo', 'situacao']);
    expect(s.resumo.ultimos).toEqual([
      { id: ontem, rotulo: 'Tarefa', data: diaDaqui(-1), situacao: 'Atrasada', noApp: false, href: `/painel/tarefas/${ontem}` },
      { id: hoje, rotulo: 'Tarefa', data: diaDaqui(0), situacao: 'Para hoje', noApp: false, href: `/painel/tarefas/${hoje}` },
      { id: amanha, rotulo: 'Tarefa', data: diaDaqui(1), situacao: 'Aberta', noApp: false, href: `/painel/tarefas/${amanha}` },
    ]);
    const json = JSON.stringify(s);
    for (const texto of ['Ligar', 'Carla', 'Remarcar', 'cardápio', 'exames', 'WhatsApp', 'Concluída', 'Bruno', 'Sem paciente']) expect(json).not.toContain(texto);
    expect(semPrazo).toBeTruthy();
    // abrir o Início não grava leitura pela seção (RN-608: sem `leitura`)
    expect(await leituras(T)).toEqual([]);
  });

  it('sem prazo: data = dia da criação no fuso, situação "Aberta"', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const id = await criar(T, { titulo: 'Sem prazo', paciente: p.id });
    const s = daSecao(await secoesDoInicio(T.ctx, TENANT, comoPaciente(p), { db: app.db }))!;
    expect(s.resumo).toEqual({ total: 1, ultimos: [{ id, rotulo: 'Tarefa', data: hojeNoFuso(FUSO), situacao: 'Aberta', noApp: false, href: `/painel/tarefas/${id}` }] });
  });

  it('sem tarefa: "Tarefas (0)" e o "Tarefa" do Adicionar continua', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await secoesDoInicio(T.ctx, TENANT, comoPaciente(p), { db: app.db });
    expect(daSecao(r)!.resumo).toEqual({ total: 0, ultimos: [] });
    expect(montarAdicionar(p.id, r).find((g) => g.grupo === 'outros')?.itens).toContainEqual({ rotulo: 'Tarefa', href: `/painel/tarefas/nova?paciente=${p.id}` });
  });

  it('titular bloqueado (pedido de exclusão): a seção da Carla não lista nada (RN-604); as tarefas continuam no banco', async () => {
    const T = await novoTenant(app.db);
    const carla = await novoPaciente(app.db, T.ctx, { nome: 'Carla Dias' });
    await criar(T, { titulo: 'Ligar', prazo: diaDaqui(-1), paciente: carla.id });
    await criar(T, { titulo: 'Enviar', paciente: carla.id });
    expect(daSecao(await secoesDoInicio(T.ctx, TENANT, comoPaciente(carla), { db: app.db }))!.resumo.total).toBe(2);
    await bloquear(T, carla.id);
    const s = daSecao(await secoesDoInicio(T.ctx, TENANT, comoPaciente({ ...carla, status: 'bloqueado' }), { db: app.db }))!;
    expect(s.resumo).toEqual({ total: 0, ultimos: [] });
    const [{ n }] = (await withTenant(worker(T), (tx) => tx.execute<{ n: number }>(sql`select count(*)::int as n from tarefas where patient_id = ${carla.id}`), app.db)).rows;
    expect(n).toBe(2);
  });

  it('outro consultório: paciente de B pelo ctx de A → "Tarefas (0)"', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const pb = await novoPaciente(app.db, B.ctx);
    await criar(B, { titulo: 'De B', prazo: diaDaqui(0), paciente: pb.id });
    expect(daSecao(await secoesDoInicio(A.ctx, TENANT, comoPaciente(pb), { db: app.db }))!.resumo).toEqual({ total: 0, ultimos: [] });
  });
});
