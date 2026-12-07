import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { consultaDireta, em, localPrincipal } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import * as schema from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { listarCategorias, salvarConfiguracoes } from '@/modules/financeiro/configuracoes';
import { criarLancamento } from '@/modules/financeiro/lancamentos';
import { espiarLeiturasNegadas } from './leituras-negadas';

/**
 * Plano 26 (R-482, RNF-484 e, revisão RLS #2 do PR #100): as páginas de pacientes, cadastro, consulta, Financeiro, Relatórios e
 * busca na sessão da recepção (com a permissão do Financeiro), com o banco de verdade e o espião de leituras negadas:
 * nenhuma chama um módulo de `LEITURAS_NEGADAS` nem `auditRead` fora de `AUDIT_READ_DA_RECEPCAO`. O espião de SQL fecha a
 * conta pelo outro lado: nenhuma consulta das páginas toca uma tabela que a RLS nega à recepção (a leitura voltaria vazia e
 * ninguém veria). A agenda tem o teste próprio (`agenda/recepcao.test.ts`); o layout e o Início, `layout.test.ts` e `page.test.ts`.
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
const banco = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({
  requireEquipe: vi.fn(async () => ({ ...sessao.atual, papel: 'recepcao', financeiro: true })),
}));
vi.mock('@/db/client', async (orig) => ({ ...(await orig<typeof import('@/db/client')>()), getDb: () => banco.db }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'sec-fetch-site': 'same-origin' }) }));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
let espiao: ReturnType<typeof espiarLeiturasNegadas>;
let T: TenantDeTeste;
let ana: string;
let consulta: string;
let lancamento: string;
const consultasSql: string[] = [];

/** Tabelas que a RLS nega à recepção (negação por padrão, RN-504) e que as páginas dela nunca consultam. */
const TABELAS_NEGADAS = [
  'contents',
  'meal_plans',
  'anamnesis_templates',
  'consultations',
  'diary_entries',
  'signed_documents',
  'chat_conversas',
  'chat_mensagens',
  'tarefas',
  'whatsapp_conexoes',
  'exam_submissions',
  'ia_nutri_mensagens',
  'privacy_requests',
  'patient_tag_links',
  'patient_tags',
];

type Pagina = (args: never) => Promise<unknown> | unknown;
const paginas: Record<string, Pagina> = {};
const IMPORTS: Record<string, () => Promise<{ default: unknown }>> = {
  pacientes: () => import('./pacientes/page'),
  novoPaciente: () => import('./pacientes/novo/page'),
  cadastro: () => import('./cadastro/[id]/page'),
  cadastroConsultas: () => import('./cadastro/[id]/consultas/page'),
  consulta: () => import('./agenda/consultas/[id]/page'),
  financeiro: () => import('./financeiro/page'),
  lancamentos: () => import('./financeiro/lancamentos/page'),
  novoLancamento: () => import('./financeiro/lancamentos/novo/page'),
  editarLancamento: () => import('./financeiro/lancamentos/[id]/page'),
  pendencias: () => import('./financeiro/pendencias/page'),
  pendenciasDoPaciente: () => import('./financeiro/pendencias/[patientId]/page'),
  relatoriosDoFinanceiro: () => import('./financeiro/relatorios/page'),
  relatorios: () => import('./relatorios/page'),
  relatoriosAgenda: () => import('./relatorios/agenda/page'),
  relatoriosFinanceiro: () => import('./relatorios/financeiro/page'),
  imprimir: () => import('./relatorios/imprimir/page'),
  busca: () => import('./busca/page'),
};

beforeAll(async () => {
  T = await novoTenant(app.db);
  const recId = randomUUID();
  await owner.pool.query(`insert into "user" (id, name, email, app_role, tenant_id) values ($1, 'Carla Lima', $2, 'recepcao', $3)`, [recId, `rec-${recId.slice(0, 8)}@teste.dev`, T.tenantId]);
  await withTenant(T.ctx, (tx) => tx.execute(sql`insert into equipe_membros (tenant_id, user_id, papel, financeiro, convidada_por) values (${T.tenantId}, ${recId}, 'recepcao', true, ${T.nutriId})`), app.db);
  const ctx = { tenantId: T.tenantId, role: 'recepcao' as const, actorUserId: recId, ip: '203.0.113.36' };
  const [tenant] = await withTenant(T.ctx, (tx) => tx.select().from(schema.tenants), app.db);
  sessao.atual = { ctx, tenant };
  banco.db = drizzle({ client: app.pool, schema, logger: { logQuery: (q) => void consultasSql.push(q) } });
  await localPrincipal(app.db, T.ctx);
  ana = (await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' })).id;
  consulta = await consultaDireta(app.db, T.ctx, ana, em('2026-11-18', '08:00'));
  const deps = { db: app.db, agora: new Date('2026-11-20T15:00:00Z') };
  await salvarConfiguracoes(T.ctx, T.tenant, { saldoInicialEm: '2026-01-01', saldoInicial: '0,00', valorConsulta: '250,00' }, deps);
  const categoria = (await listarCategorias(T.ctx, deps)).find((c) => c.chave === 'consultas')!.id;
  lancamento = (await criarLancamento(ctx, T.tenant, { tipo: 'entrada', valor: '120,00', categoriaId: categoria, vencimento: '2026-11-25', pacienteId: ana }, deps)).id;
});

beforeEach(async () => {
  vi.resetModules();
  espiao = espiarLeiturasNegadas(vi);
  consultasSql.length = 0;
  for (const [nome, carregar] of Object.entries(IMPORTS)) paginas[nome] = (await carregar()).default as Pagina;
});
afterAll(async () => {
  const { closeDb } = await import('@/db/client');
  const { stopBoss } = await import('@/jobs/boss');
  await stopBoss();
  await closeDb();
  await Promise.all([app.pool.end(), owner.pool.end()]);
});

const sp = (q: Record<string, string> = {}) => ({ searchParams: Promise.resolve(q) });
const html = async (nome: string, args: Record<string, unknown> = {}) => renderToStaticMarkup((await paginas[nome](args as never)) as never);
const semLeituraNegada = () => {
  expect(espiao.chamadas).toEqual([]);
  const tocadas = TABELAS_NEGADAS.filter((t) => consultasSql.some((q) => new RegExp(`(from|join) "${t}"`, 'i').test(q)));
  expect(tocadas, 'tabela negada à recepção consultada pela página').toEqual([]);
};

describe('as páginas da recepção não leem tabela negada nem auditam leitura clínica (R-482)', () => {
  it('pacientes: lista, busca e "Novo paciente"', async () => {
    expect(await html('pacientes', sp())).toContain('Ana Souza');
    await html('pacientes', sp({ aba: 'todos', busca: 'ana' }));
    await html('novoPaciente');
    semLeituraNegada();
  });

  it('cadastro: o formulário (com a leitura auditada do cadastro) e a aba Consultas', async () => {
    const params = { params: Promise.resolve({ id: ana }) };
    // as páginas e o cabeçalho são componentes assíncronos de servidor: chamados como função (o render estático não os espera)
    const { CabecalhoDoCadastro } = await import('./cadastro/[id]/cabecalho-do-cadastro');
    await paginas.cadastro(params as never);
    await paginas.cadastroConsultas(params as never);
    expect(renderToStaticMarkup((await CabecalhoDoCadastro({ id: ana, aba: 'cadastro' })) as never)).toContain('Ana Souza');
    semLeituraNegada();
  });

  it('consulta: sem Cobrança, atendimento, questionário nem motivo, e sem o link da sala', async () => {
    const h = await html('consulta', { params: Promise.resolve({ id: consulta }), searchParams: Promise.resolve({}) });
    expect(h).toContain('Abrir cadastro');
    semLeituraNegada();
  });

  it('Financeiro (com a permissão): resumo, lançamentos, novo, edição, pendências e relatórios; a leitura do financeiro de um paciente é auditada', async () => {
    await html('financeiro', sp({ mes: '2026-11' }));
    await html('lancamentos', sp({ pacienteId: ana }));
    await html('novoLancamento', sp({ tipo: 'entrada', paciente: ana }));
    await html('editarLancamento', { params: Promise.resolve({ id: lancamento }), searchParams: Promise.resolve({}) });
    await html('pendencias', sp());
    await html('pendenciasDoPaciente', { params: Promise.resolve({ patientId: ana }), searchParams: Promise.resolve({}) });
    await html('relatoriosDoFinanceiro', sp({ ano: '2026' }));
    semLeituraNegada();
  });

  it('Relatórios: Pacientes, Agenda e Financeiro (as seções dela) e a impressão', async () => {
    const periodo = { de: '2026-01', ate: '2026-11' };
    await html('relatorios', sp(periodo));
    await html('relatoriosAgenda', sp(periodo));
    await html('relatoriosFinanceiro', sp(periodo));
    await html('imprimir', sp({ secao: 'agenda', ...periodo }));
    await html('imprimir', sp({ secao: 'financeiro', ...periodo }));
    semLeituraNegada();
  });

  it('busca: a página de resultados da recepção (paciente e telas) nunca consulta conteúdos, modelos nem tenants', async () => {
    const h = await html('busca', sp({ q: 'ana' }));
    expect(h).toContain('Ana Souza');
    expect(h).toContain(`/painel/cadastro/${ana}`);
    semLeituraNegada();
    expect(consultasSql.some((q) => /(from|join) "tenants"/i.test(q))).toBe(false);
  });

  it('controle positivo: o espião falha a página que chamasse uma leitura negada', async () => {
    const { contarEnviosRecebidos } = await import('@/modules/pacientes/exames-enviados');
    expect(() => (contarEnviosRecebidos as (...a: unknown[]) => unknown)()).toThrow(/leitura negada à recepção/);
    expect(espiao.chamadas).toEqual(['@/modules/pacientes/exames-enviados#contarEnviosRecebidos']);
    espiao.chamadas.length = 0;
  });
});
