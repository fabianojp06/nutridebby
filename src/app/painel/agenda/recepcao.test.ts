import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { chaveDosPedidos, consultaDireta, em, localPrincipal, pedidoDireto, tenantAgenda } from '../../../../test/agenda';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../test/pacientes';
import { espiarLeiturasNegadas } from '../leituras-negadas';

/**
 * Plano 26 (T10, RN-509, RN-513, RE-D44, RE-D61, PM-R15): as páginas da agenda na sessão da recepção, com o banco de verdade e o
 * espião de leituras negadas (R-482): nenhuma lê Cobrança, atendimento, motivo do cancelamento, etiqueta nem `auditRead` fora do
 * cadastro; nenhuma tem link para o prontuário (`/painel/pacientes/`), "Realizada", "Horários" ou "Iniciar atendimento".
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireEquipe: vi.fn(async () => ({ ...sessao.atual, papel: 'recepcao' })) }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'sec-fetch-site': 'same-origin' }) }));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
// o bloco do questionário é de servidor e lê tabelas negadas: a página da recepção nem o monta (provado abaixo pelo espião do módulo)
vi.mock('./consultas/[id]/questionario-da-consulta', () => ({ QuestionarioDaConsulta: () => (globalThis as { __questionario?: number[] }).__questionario?.push(1) ?? null }));

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
let espiao: ReturnType<typeof espiarLeiturasNegadas>;
let T: TenantDeTeste;
let ana: string;
let consulta: string;
let cancelada: string;
let pedido: string;
const hoje = new Date();
const dia = (d: Date) => d.toISOString().slice(0, 10);

type Pagina = (args: never) => Promise<unknown> | unknown;
let AgendaPage: Pagina, NovaPage: Pagina, PendenciasPage: Pagina, ConsultaPage: Pagina, SolicitacoesPage: Pagina, ImprimirPage: Pagina;

beforeAll(async () => {
  (globalThis as { __questionario?: number[] }).__questionario = [];
  T = await novoTenant(app.db);
  const recId = randomUUID();
  await owner.pool.query(`insert into "user" (id, name, email, app_role, tenant_id) values ($1, 'Carla Lima', $2, 'recepcao', $3)`, [recId, `rec-${recId.slice(0, 8)}@teste.dev`, T.tenantId]);
  const { withTenant } = await import('@/db/tenant');
  await withTenant(T.ctx, (tx) => tx.execute(sql`insert into equipe_membros (tenant_id, user_id, papel, convidada_por) values (${T.tenantId}, ${recId}, 'recepcao', ${T.nutriId})`), app.db);
  sessao.atual = { ctx: { tenantId: T.tenantId, role: 'recepcao', actorUserId: recId, ip: '203.0.113.36' }, tenant: { ...tenantAgenda(T), enderecoConsultorio: null } };
  await localPrincipal(app.db, T.ctx);
  await chaveDosPedidos(app.db, T, true);
  ana = (await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' })).id;
  const amanha = new Date(hoje.getTime() + 3 * 86_400_000);
  consulta = await consultaDireta(app.db, T.ctx, ana, em(dia(new Date(hoje.getTime() - 2 * 86_400_000)), '08:00')); // já começou: a presença aparece
  cancelada = await consultaDireta(app.db, T.ctx, ana, em(dia(amanha), '09:00'), 60, { status: 'cancelada', canceladoPor: 'nutri', canceladaEm: hoje, motivoCancelamento: 'segredo clínico da nutricionista' });
  pedido = await pedidoDireto(app.db, T, ana, em(dia(new Date(hoje.getTime() + 6 * 86_400_000)), '10:00'));
  await owner.pool.query(`insert into availability_blocks (tenant_id, inicio, fim, motivo) values ($1, $2, $3, 'motivo do bloqueio')`, [T.tenantId, em(dia(hoje), '12:00'), em(dia(hoje), '13:00')]);
});

beforeEach(async () => {
  vi.resetModules();
  espiao = espiarLeiturasNegadas(vi);
  AgendaPage = (await import('./page')).default as Pagina;
  NovaPage = (await import('./nova/page')).default as Pagina;
  PendenciasPage = (await import('./pendencias/page')).default as Pagina;
  ConsultaPage = (await import('./consultas/[id]/page')).default as Pagina;
  SolicitacoesPage = (await import('./solicitacoes/page')).default as Pagina;
  ImprimirPage = (await import('./imprimir/page')).default as Pagina;
});
afterAll(async () => {
  const { closeDb } = await import('@/db/client');
  const { stopBoss } = await import('@/jobs/boss');
  await stopBoss();
  await closeDb();
  await Promise.all([app.pool.end(), owner.pool.end()]);
});

const html = async (pagina: Pagina, args: Record<string, unknown>) => renderToStaticMarkup((await pagina(args as never)) as never);
const sp = (q: Record<string, string> = {}) => ({ searchParams: Promise.resolve(q) });
const naoTem = (h: string, ...proibidos: (string | RegExp)[]) => {
  for (const p of proibidos) expect(typeof p === 'string' ? h.includes(p) : p.test(h), String(p)).toBe(false);
};
const SEM_PRONTUARIO = [/\/painel\/pacientes\//, 'Realizada', 'Horários', 'Iniciar atendimento', 'Aniversariantes', 'Locais', 'segredo clínico', 'motivo do bloqueio'];

describe('as páginas da agenda na sessão da recepção (PM-R15)', () => {
  it('a agenda (grade, mês e lista): sem link para o prontuário, sem as abas da nutricionista, sem o aniversário e o bloqueio sem motivo', async () => {
    for (const visao of ['semana', 'dia', 'mes', 'lista']) {
      const h = await html(AgendaPage, sp({ visao, data: dia(hoje), aniversario: '1' }));
      naoTem(h, ...SEM_PRONTUARIO, 'Aniversários');
      expect(h).toContain('Solicitações'); // a aba dela (a chave está ligada)
      expect(h).toContain('Pendências');
    }
    const grade = await html(AgendaPage, sp({ visao: 'dia', data: dia(hoje) }));
    expect(grade).toMatch(/Bloqueado/);
    expect(espiao.chamadas).toEqual([]);
  });

  it('Nova consulta: o formulário com os locais (sem a sala) e sem /painel/pacientes/', async () => {
    const h = await html(NovaPage, sp({ paciente: ana }));
    naoTem(h, ...SEM_PRONTUARIO);
    expect(h).toContain('Marcar consulta');
    expect(espiao.chamadas).toEqual([]);
  });

  it('Pendências: sem o botão "Realizada" nem link de registrar atendimento; com a frase da presença', async () => {
    const h = await html(PendenciasPage, {});
    naoTem(h, ...SEM_PRONTUARIO);
    expect(h).toContain('Para marcar como realizada, a nutricionista registra o atendimento ou marca a presença.');
    expect(espiao.chamadas).toEqual([]);
  });

  it('a consulta: "Abrir cadastro" no lugar do prontuário; só "Faltou"; sem Cobrança, atendimento, questionário nem motivo — com ou sem a permissão do Financeiro', async () => {
    const h = await html(ConsultaPage, { params: Promise.resolve({ id: consulta }), searchParams: Promise.resolve({}) });
    naoTem(h, ...SEM_PRONTUARIO, 'Cobrança', 'Registrar cobrança');
    expect(h).toContain(`href="/painel/cadastro/${ana}"`);
    expect(h).toContain('Abrir cadastro');
    expect(h).toContain('>Faltou<');
    expect(h).toContain('Para marcar como realizada, a nutricionista registra o atendimento ou marca a presença.');
    // cancelar sem o campo de motivo
    expect(h).toContain('Cancelar consulta');
    expect(h).not.toContain('name="motivo"');
    expect((globalThis as { __questionario?: number[] }).__questionario).toEqual([]);
    expect(espiao.chamadas).toEqual([]);
  });

  it('a consulta cancelada (pela nutricionista com motivo) abre sem o motivo e sem erro', async () => {
    const h = await html(ConsultaPage, { params: Promise.resolve({ id: cancelada }), searchParams: Promise.resolve({}) });
    naoTem(h, 'segredo clínico', 'Motivo do cancelamento');
    expect(h).toContain('Cancelada');
    expect(espiao.chamadas).toEqual([]);
  });

  it('o pedido de paciente cadastrado: "Aceitar" e "Recusar" (a recusa sem motivo); a fila com a nota dos pedidos de pessoa nova', async () => {
    const fila = await html(SolicitacoesPage, sp());
    naoTem(fila, ...SEM_PRONTUARIO);
    expect(fila).toContain('Pedidos de pessoas ainda sem cadastro ficam com a nutricionista.');
    expect(fila).toContain('Aceitar');
    expect(fila).toContain('Recusar');
    expect(fila).not.toContain('name="motivo"');
    const detalhe = await html(ConsultaPage, { params: Promise.resolve({ id: pedido }), searchParams: Promise.resolve({}) });
    expect(detalhe).toContain('Aceitar');
    naoTem(detalhe, /\/painel\/pacientes\//);
    expect(espiao.chamadas).toEqual([]);
  });

  it('a impressão: a mesma agenda, sem motivo do bloqueio e sem link', async () => {
    const h = await html(ImprimirPage, sp({ visao: 'dia', data: dia(hoje) }));
    naoTem(h, 'motivo do bloqueio', /\/painel\/pacientes\//);
    expect(h).toContain('Bloqueado');
    expect(espiao.chamadas).toEqual([]);
  });
});
