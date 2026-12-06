import { eq } from 'drizzle-orm';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { patients, tenants, type PatientRow, type TenantRow } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { entradaDoFormulario, registrarAntropometria } from '@/modules/pacientes/antropometria';
import { MSG_BLOQUEADO } from '@/modules/pacientes/base';

// Plano 21 (T5, spec §4.1, §7): a lista de avaliações com o banco de verdade; o prontuário, as actions e o formulário simulados.
const atual = vi.hoisted(() => ({ prontuario: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('../prontuario', () => ({ carregarProntuario: async () => atual.prontuario }));
vi.mock('./actions', () => ({ registrarAntropometriaAction: vi.fn(), excluirAntropometriaAction: vi.fn() }));
vi.mock('./antropometria-form', () => ({ AntropometriaForm: ({ modo, somenteLeitura }: { modo: string; somenteLeitura: boolean }) => `[AntropometriaForm ${modo}${somenteLeitura ? ' leitura' : ''}]` }));
vi.mock('@/components/confirmar-botao', () => ({ ConfirmarBotao: ({ mensagem, rotulo, children }: { mensagem: string; rotulo: string; children: string }) => `[ConfirmarBotao ${mensagem} | ${rotulo} | ${children}]` }));
const { default: AntropometriaPage } = await import('./page');

const db = getDb();
afterAll(() => closeDb());
const now = new Date('2026-11-17T15:00:00Z');

async function cenario(status: 'ativo' | 'bloqueado' = 'ativo') {
  const T = await novoTenant(db);
  const p = await novoPaciente(db, T.ctx);
  // dobras (JP 3 da mulher de 35 anos: 24,44) e uma com o peso estimado, sem método
  await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '175', fase: 'adulto', metodo: 'dobras', protocolo: 'jp3', dobra_triceps: '20', dobra_suprailiaca: '20', dobra_coxa: '20' }), { db, now });
  await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-10-01', pesoKg: '68,5', alturaCm: '175', pesoEstimado: 'true', fase: 'adulto', metodo: 'nenhum' }), { db, now });
  if (status === 'bloqueado') await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, p.id)), db);
  const [lido] = await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), db);
  return { T, paciente: lido };
}
async function pagina(T: TenantDeTeste, paciente: PatientRow, busca: Record<string, string> = {}) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  atual.prontuario = { ctx: T.ctx, tenant: tenant as TenantRow, paciente };
  const el = (await AntropometriaPage({ params: Promise.resolve({ id: paciente.id }), searchParams: Promise.resolve(busca) } as never)) as ReactElement;
  return renderToStaticMarkup(el);
}
const celulas = (linha: string) => [...linha.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);

describe('/painel/pacientes/[id]/antropometria (lista, spec §7)', () => {
  it('colunas Data · Fase · Peso · Altura · IMC · % de gordura · Método · Fotos · Ações; o método ao lado do %G; "(estimado)" no peso', async () => {
    const { T, paciente } = await cenario();
    const h = await pagina(T, paciente);
    expect([...h.matchAll(/<th scope="col"[^>]*>([^<]*)<\/th>/g)].map((m) => m[1])).toEqual(['Data', 'Fase', 'Peso', 'Altura', 'IMC', '% de gordura', 'Método', 'Fotos', 'Ações']);
    const linhas = [...h.matchAll(/<tr class="border-t border-linha">([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
    expect(linhas).toHaveLength(2);
    // da mais recente para a mais antiga
    expect(celulas(linhas[0]).slice(0, 7)).toEqual(['01/10/2026', 'Adulto', '68,50 kg (estimado)', '175,0 cm', '22,37', '—', '—']);
    expect(celulas(linhas[1]).slice(0, 7)).toEqual(['01/09/2026', 'Adulto', '70,00 kg', '175,0 cm', '22,86', '24,44', 'Dobras cutâneas']);
    expect(h).toContain('[AntropometriaForm nova]');
  });

  it('o contêiner rolável focável (role="region", aria-labelledby, tabIndex 0) e o role="status" sempre montado, vazio sem ?ok', async () => {
    const { T, paciente } = await cenario();
    const h = await pagina(T, paciente);
    expect(h).toMatch(/<div role="region" aria-labelledby="avaliacoes" tabindex="0" class="[^"]*overflow-x-auto[^"]*focus-visible:outline-offset-\[-3px\]/);
    expect(h).toMatch(/<h2 id="avaliacoes" tabindex="-1"[^>]*>Avaliações<\/h2><p role="status"><\/p>/);
    expect(h).toMatch(/<h2 id="nova-avaliacao" tabindex="-1"[^>]*>Nova avaliação<\/h2>/);
  });

  it('?ok=excluida: "Avaliação excluída." no role="status" acima da lista; valor fora da lista → vazio', async () => {
    const { T, paciente } = await cenario();
    expect(await pagina(T, paciente, { ok: 'excluida' })).toContain('<p role="status">Avaliação excluída.</p>');
    // RN-350 (T6-01): o bloqueio no meio da exclusão, no role="alert" sempre montado
    expect(await pagina(T, paciente)).toContain('<p role="alert" class="text-erro"></p>');
    expect(await pagina(T, paciente, { erro: 'bloqueado' })).toContain(`<p role="alert" class="text-erro">${MSG_BLOQUEADO}</p>`);
    expect(await pagina(T, paciente, { erro: 'x' })).toContain('<p role="alert" class="text-erro"></p>');
    expect(await pagina(T, paciente, { ok: '<script>' })).toContain('<p role="status"></p>');
  });

  it('"Abrir" e "Excluir" com a data no nome acessível; "Excluir" some com o paciente bloqueado (o formulário fica só de leitura)', async () => {
    const ativo = await cenario();
    const h = await pagina(ativo.T, ativo.paciente);
    expect(h).toContain(`href="/painel/pacientes/${ativo.paciente.id}/antropometria/`);
    expect(h).toContain('aria-label="Abrir a avaliação de 01/09/2026"');
    expect(h).toContain('[ConfirmarBotao Excluir esta avaliação? As fotos e os anexos dela também serão excluídos. Não é possível desfazer. | Excluir a avaliação de 01/09/2026 | Excluir]');
    const bloq = await cenario('bloqueado');
    const hb = await pagina(bloq.T, bloq.paciente);
    expect(hb).toContain('aria-label="Abrir a avaliação de 01/09/2026"');
    expect(hb).not.toContain('[ConfirmarBotao');
    expect(hb).toContain('[AntropometriaForm nova leitura]');
  });

  it('coluna "Fotos" (RNF-331): as contagens de fotos e anexos por avaliação, "—" sem arquivo', async () => {
    const { T, paciente } = await cenario();
    const { incluirArquivoDaAvaliacao } = await import('@/modules/pacientes/avaliacao-arquivos');
    const { listarAntropometrias } = await import('@/modules/pacientes/antropometria');
    const { default: sharp } = await import('sharp');
    const [nova, antiga] = await listarAntropometrias(T.ctx, paciente.id, db);
    const jpeg = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#999999' } }).jpeg().toBuffer();
    for (const posicao of ['frente', 'costas']) await incluirArquivoDaAvaliacao(T.ctx, paciente.id, antiga.id, { tipo: 'foto', posicao, concordou: 'on', conteudo: jpeg }, { db });
    await incluirArquivoDaAvaliacao(T.ctx, paciente.id, antiga.id, { tipo: 'anexo', conteudo: Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(50)]) }, { db });
    expect(nova.data).toBe('2026-10-01');
    const h = await pagina(T, paciente);
    const linhas = [...h.matchAll(/<tr class="border-t border-linha">([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
    expect(celulas(linhas[0])[7]).toBe('—');
    expect(celulas(linhas[1])[7]).toBe('2 fotos, 1 anexo');
  });

  it('sem avaliação: "Nenhuma avaliação registrada." e o status montado', async () => {
    const T = await novoTenant(db);
    const p = await novoPaciente(db, T.ctx);
    const h = await pagina(T, p);
    expect(h).toContain('Nenhuma avaliação registrada.');
    expect(h).toContain('<p role="status"></p>');
    expect(h).not.toContain('role="region"');
  });
});
