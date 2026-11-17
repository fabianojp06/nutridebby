import { eq } from 'drizzle-orm';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { patients, tenants, type PatientRow, type TenantRow } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { entradaDoFormulario, registrarAntropometria } from '@/modules/pacientes/antropometria';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { incluirArquivoDaAvaliacao } from '@/modules/pacientes/avaliacao-arquivos';

// Plano 21 (T7, US-340, RN-355): a Evolução 2 — seletor de séries por grupo, filtro e coluna "Fase", diferença só na mesma
// fase, "Comparar fotos" só com foto.
const atual = vi.hoisted(() => ({ prontuario: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('../prontuario', () => ({ carregarProntuario: async () => atual.prontuario }));
const { default: EvolucaoPage } = await import('./page');

const db = getDb();
afterAll(() => closeDb());
const now = new Date('2026-11-17T15:00:00Z');
const M = MSG_ANTROPO;

/** 1. gestante (70 kg, cintura 80); 2. adulto (66 kg, cintura 76, quadril 100); 3. adulto (64 kg, cintura 74). */
async function cenario() {
  const T = await novoTenant(db);
  const p = await novoPaciente(db, T.ctx);
  const nova = async (data: string, extra: Record<string, string>) =>
    (await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data, alturaCm: '170', metodo: 'nenhum', fase: 'adulto', ...extra }), { db, now })).id;
  const a1 = await nova('2026-06-01', { pesoKg: '70', fase: 'gestante', igSemanas: '20', igDias: '0', pesoPreGestacionalKg: '60', circ_cintura: '80' });
  await nova('2026-08-01', { pesoKg: '66', circ_cintura: '76', circ_quadril: '100' });
  await nova('2026-10-01', { pesoKg: '64', circ_cintura: '74' });
  const [paciente] = await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), db);
  return { T, paciente, a1 };
}
async function render(T: TenantDeTeste, paciente: PatientRow, busca: Record<string, string> = {}) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  atual.prontuario = { ctx: T.ctx, tenant: tenant as TenantRow, paciente };
  const el = (await EvolucaoPage({ params: Promise.resolve({ id: paciente.id }), searchParams: Promise.resolve(busca) } as never)) as ReactElement;
  return renderToStaticMarkup(el);
}
const caixa = (h: string, id: string) => new RegExp(`<input[^>]*id="serie-caixa-${id}"[^>]*>`).exec(h)?.[0] ?? null;
const linha = (h: string, rotulo: string) => new RegExp(`<tr[^>]*><th scope="row"[^>]*>${rotulo}</th>(.*?)</tr>`).exec(h)?.[1] ?? null;

describe('/painel/pacientes/[id]/evolucao (Evolução 2)', () => {
  it('grupo "Séries" com um fieldset por grupo e uma caixa por série; os seis do padrão marcados (os que existem)', async () => {
    const { T, paciente } = await cenario();
    const h = await render(T, paciente);
    expect(h).toMatch(new RegExp(`<fieldset[^>]*><legend[^>]*>${M.seriesLegenda}</legend>`));
    expect(h).toMatch(new RegExp(`<fieldset[^>]*><legend[^>]*>${M.secoes.medidasBasicas}</legend>`));
    expect(h).toMatch(new RegExp(`<fieldset[^>]*><legend[^>]*>${M.secoes.circunferencias}</legend>`));
    expect(h).not.toMatch(new RegExp(`<legend[^>]*>${M.secoes.composicao}</legend>`)); // sem %G, sem o grupo
    for (const id of ['peso', 'imc', 'circ_cintura', 'circ_quadril']) {
      expect(caixa(h, id), id).toMatch(/type="checkbox"/);
      expect(caixa(h, id), id).toContain('checked=""');
    }
    expect(h).toMatch(/<label for="serie-caixa-circ_cintura"[^>]*>Cintura<\/label>/);
    // os gráficos das séries marcadas; a de um registro só com o texto no lugar do gráfico
    expect(h).toContain('<title id="serie-peso-titulo">Peso (kg)</title>');
    expect(h).toContain(M.serieComUmRegistro);
  });

  it('as séries fora do padrão nascem desmarcadas, sem gráfico', async () => {
    const T = await novoTenant(db);
    const p = await novoPaciente(db, T.ctx);
    for (const [data, v] of [['2026-06-01', '30'], ['2026-07-01', '31']])
      await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data, pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum', circ_pescoco: v, circ_cintura: '80' }), { db, now });
    const [paciente] = await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), db);
    const h = await render(T, paciente);
    expect(caixa(h, 'circ_pescoco')).not.toContain('checked');
    expect(h).not.toContain('serie-circ_pescoco-titulo');
    expect(h).toContain('serie-circ_cintura-titulo');
  });

  it('tabela "Primeira e última" com a coluna "Fase"; primeira gestante e última adulto → "Fases diferentes"; os pontos da gestante marcados', async () => {
    const { T, paciente } = await cenario();
    const h = await render(T, paciente);
    expect(h).toContain('<caption class="text-left font-medium">Diferença entre o primeiro e o último registro</caption>');
    expect(h).toMatch(/<th scope="col">Medida<\/th><th scope="col">Fase<\/th><th scope="col">Primeiro<\/th><th scope="col">Último<\/th><th scope="col">Diferença<\/th>/);
    expect(linha(h, 'Peso')).toBe(`<td>${M.evolucao.fasesDaLinha('Gestante', 'Adulto')}</td><td>70,0 (01/06/2026)</td><td>64,0 (01/10/2026)</td><td>Fases diferentes</td>`);
    expect(linha(h, 'Quadril')).toBeNull(); // um registro só: sem diferença
    expect(h).toContain('<title>01/06/2026: 70,0 kg (Gestante)</title>');
  });

  it('filtro "Fase" com "Todas": com "Adulto", a diferença entre a primeira e a última de adulto; fase sem avaliação → "Nenhuma avaliação desta fase."', async () => {
    const { T, paciente } = await cenario();
    const todas = await render(T, paciente);
    expect(todas).toMatch(/<label for="fase"[^>]*>Fase<\/label>/);
    expect([...(/<select[^>]*id="fase"[^>]*>([\s\S]*?)<\/select>/.exec(todas)?.[1] ?? '').matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1])).toEqual(['Todas', 'Adulto', 'Idoso', 'Gestante']);
    const adulto = await render(T, paciente, { fase: 'adulto' });
    expect(adulto).toMatch(/<option value="adulto" selected="">Adulto<\/option>/);
    expect(linha(adulto, 'Peso')).toBe('<td>Adulto</td><td>66,0 (01/08/2026)</td><td>64,0 (01/10/2026)</td><td>−2,0 kg</td>');
    expect(adulto).not.toContain('(Gestante)');
    const idoso = await render(T, paciente, { fase: 'idoso' });
    expect(idoso).toContain(`<p>${M.semAvaliacaoDaFase}</p>`);
    expect(idoso).not.toContain('<table');
    // fase forjada: tratada como "Todas"
    expect(linha(await render(T, paciente, { fase: 'crianca' }), 'Peso')).toContain('Fases diferentes');
  });

  it('"Comparar fotos" só com avaliação com foto', async () => {
    const { T, paciente, a1 } = await cenario();
    expect(await render(T, paciente)).not.toContain(M.compararFotos);
    const jpeg = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#778899' } }).jpeg().toBuffer();
    await incluirArquivoDaAvaliacao(T.ctx, paciente.id, a1, { tipo: 'foto', posicao: 'frente', concordou: 'on', conteudo: jpeg }, { db });
    expect(await render(T, paciente)).toMatch(new RegExp(`<a [^>]*href="/painel/pacientes/${paciente.id}/evolucao/fotos"[^>]*>${M.compararFotos}</a>`));
  });

  it('sem série com 2 registros no filtro (fase "gestante" com uma gestante só): parágrafo no lugar da tabela vazia; o filtro e o seletor ficam', async () => {
    const { T, paciente } = await cenario();
    const h = await render(T, paciente, { fase: 'gestante' });
    expect(h).not.toContain('<table');
    expect(h).toContain(`<p>${M.evolucao.semDiferenca}</p>`);
    expect(h).toMatch(/<select[^>]*id="fase"/);
    expect(h).toMatch(new RegExp(`<legend[^>]*>${M.seriesLegenda}</legend>`));
    expect(h).toContain(M.serieComUmRegistro);
  });
});
