import { and, eq } from 'drizzle-orm';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { anthropometry, auditLog, patients, tenants, type PatientRow, type TenantRow } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { entradaDoFormulario, registrarAntropometria } from '@/modules/pacientes/antropometria';
import { MSG_COMPOSICAO as C } from '@/modules/pacientes/composicao-corporal';

// Composição corporal (entrega 1, 14/12/2026): só leitura; cartões como digitados; diferença só no mesmo método e fase.
const atual = vi.hoisted(() => ({ prontuario: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('../prontuario', () => ({ carregarProntuario: async () => atual.prontuario }));
const { default: ComposicaoPage } = await import('./page');

const db = getDb();
afterAll(() => closeDb());
const now = new Date('2026-11-17T15:00:00Z');

const bia = (extra: Record<string, string>) => ({ metodo: 'bioimpedancia', ...extra });
async function paciente(avaliacoes: Record<string, string>[]) {
  const T = await novoTenant(db);
  const p = await novoPaciente(db, T.ctx);
  for (const a of avaliacoes) await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ alturaCm: '170', pesoKg: '70', fase: 'adulto', metodo: 'nenhum', ...a }), { db, now });
  const [pac] = await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), db);
  return { T, paciente: pac };
}
async function render(T: TenantDeTeste, paciente: PatientRow) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  atual.prontuario = { ctx: T.ctx, tenant: tenant as TenantRow, paciente };
  const el = (await ComposicaoPage({ params: Promise.resolve({ id: paciente.id }) } as never)) as ReactElement;
  return renderToStaticMarkup(el);
}
const A1 = bia({ data: '2026-06-01', pesoKg: '70', bia_perc_gordura: '30', bia_massa_gorda_kg: '21', bia_massa_magra_kg: '49', bia_equipamento: 'InBody 270' });
const A2 = bia({ data: '2026-09-01', pesoKg: '68', bia_perc_gordura: '27,5', bia_massa_gorda_kg: '18,7', bia_massa_magra_kg: '49,3', bia_gordura_visceral_nivel: '7', bia_idade_metabolica: '30', bia_equipamento: 'InBody 270' });

describe('/painel/pacientes/[id]/composicao', () => {
  it('sem bioimpedância: estado vazio com link para registrar uma avaliação (dobras não contam)', async () => {
    const { T, paciente: p } = await paciente([{ data: '2026-06-01', metodo: 'nenhum' }]);
    const h = await render(T, p);
    expect(h).toContain(C.vazio);
    expect(h).toMatch(new RegExp(`<a [^>]*href="/painel/pacientes/${p.id}/antropometria"[^>]*>${C.vazioLink}</a>`));
    expect(h).not.toContain('<table');
  });

  it('cartões da última avaliação como digitados, com equipamento e data; campo ausente não aparece; sem classificação nem cor', async () => {
    const { T, paciente: p } = await paciente([A1, A2]);
    const h = await render(T, p);
    expect(h).toContain(C.avaliacaoDe('01/09/2026'));
    expect(h).toContain(C.equipamento('InBody 270'));
    expect(h).toMatch(/<h3[^>]*>Massa gorda<\/h3>/);
    for (const v of ['18,7 kg', '27,5 %', '49,3 kg']) expect(h, v).toContain(`>${v}<`);
    expect(h).toMatch(/<h3[^>]*>Gordura visceral<\/h3>[\s\S]*?<dd[^>]*>Nível 7<\/dd>/);
    expect(h).toMatch(/<h3[^>]*>Idade metabólica<\/h3>[\s\S]*?<dd[^>]*>30 anos<\/dd>/);
    expect(h).not.toMatch(/<h3[^>]*>(Água|Músculo|Peso ósseo|Peso residual)<\/h3>/); // não digitados
    expect(h).not.toMatch(/>0 kg<|>—</);
    // sem classificação, sem faixa e sem cor fixa ou de estado nos cartões
    // ("font-normal" é classe de peso de fonte, não classificação)
    expect(/ideal|(?<![-\w])normal|elevad|baixo|adequad|classificação:|text-(erro|ok|aviso)|bg-(erro|ok|aviso)|emerald|red-|green-|dark:/i.exec(h)?.[0]).toBeUndefined();
    expect(h).toContain(C.semClassificacao);
    expect(h).toMatch(new RegExp(`href="/painel/pacientes/${p.id}/antropometria/[0-9a-f-]{36}"`));
  });

  it('diferença para a anterior e a primeira (mesmo método e fase), tabela com cabeçalhos e gráficos com tabela de dados', async () => {
    const { T, paciente: p } = await paciente([A1, A2]);
    const h = await render(T, p);
    expect(h).toContain(C.colunaAnterior('01/06/2026'));
    expect(h).toContain(C.colunaPrimeira('01/06/2026'));
    const linha = new RegExp(`<tr[^>]*><th scope="row"[^>]*>Massa gorda \\(kg\\)</th><td>18,7 kg</td><td>−2,3 kg</td><td>−2,3 kg</td></tr>`);
    expect(h).toMatch(linha);
    // o gráfico empilhado e o de %G por método, os dois com tabela de dados
    expect(h).toContain('<title id="composicao-empilhado-titulo">Massa magra e massa gorda (kg)</title>');
    expect(h).toContain('<title id="composicao-perc_gordura_bioimpedancia-titulo">% de gordura — bioimpedância (%)</title>');
    expect((h.match(/Ver os dados em tabela/g) ?? []).length).toBe(2);
    expect(h).toContain(C.mesmoMetodo);
  });

  it('uma só avaliação: sem diferença nem gráfico empilhado, com a explicação', async () => {
    const { T, paciente: p } = await paciente([A2]);
    const h = await render(T, p);
    expect(h).toContain(C.umaSoNaFase);
    expect(h).toContain(C.empilhadoUmaSo);
    expect(h).not.toContain('composicao-empilhado-titulo');
  });

  it('a diferença só vale no mesmo método e fase: dobras e gestante ficam fora; a nota avisa das outras fases', async () => {
    const { T, paciente: p } = await paciente([
      A1,
      { data: '2026-07-01', metodo: 'dobras', protocolo: 'jp3' },
      { ...A2, data: '2026-08-01', fase: 'gestante', igSemanas: '20', igDias: '0', pesoPreGestacionalKg: '60', bia_massa_gorda_kg: '30' },
      { ...A2, data: '2026-09-01', bia_massa_gorda_kg: '19' },
    ]);
    const h = await render(T, p);
    expect(h).toContain(C.outrasFases);
    expect(h).toMatch(new RegExp(`<a [^>]*href="/painel/pacientes/${p.id}/evolucao"[^>]*>${C.verNaEvolucao}</a>`));
    expect(h).toContain('p.p.'); // a diferença do % de gordura, só nesta aba
    expect(h).toMatch(/<div[^>]*overflow-x-auto[^>]*tabindex="0"|<div[^>]*tabindex="0"[^>]*overflow-x-auto/);
    expect(h).toContain('<td>19 kg</td><td>−2 kg</td><td>−2 kg</td>'); // contra a de junho (adulto), não a de agosto (gestante)
    expect(h).toContain(C.colunaAnterior('01/06/2026'));
  });

  it('só lê: a leitura é auditada e nada é gravado', async () => {
    const { T, paciente: p } = await paciente([A1, A2]);
    const antes = await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.patientId, p.id)), db);
    await render(T, p);
    const depois = await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.patientId, p.id)), db);
    expect(depois).toEqual(antes);
    const leituras = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.acao, 'ler'), eq(auditLog.entidade, 'antropometria'))), db);
    expect(leituras.length).toBeGreaterThanOrEqual(1);
  });
});
