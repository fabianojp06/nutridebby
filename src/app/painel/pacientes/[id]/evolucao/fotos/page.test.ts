import { and, eq } from 'drizzle-orm';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { auditLog, patients, tenants, type PatientRow, type TenantRow } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { entradaDoFormulario, registrarAntropometria } from '@/modules/pacientes/antropometria';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { incluirArquivoDaAvaliacao } from '@/modules/pacientes/avaliacao-arquivos';

// Plano 21 (T6, US-339): "Comparar fotos" só na tela — os seletores, o padrão (primeira e última com foto em "Frente"),
// o erro da mesma avaliação em role="alert", lado a lado a partir de 768 px, nada de download, impressão ou montagem.
const atual = vi.hoisted(() => ({ prontuario: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('../../prontuario', () => ({ carregarProntuario: async () => atual.prontuario }));
const { default: CompararPage } = await import('./page');

const db = getDb();
afterAll(() => closeDb());
const now = new Date('2026-11-17T15:00:00Z');
const M = MSG_ANTROPO;

async function cenario() {
  const T = await novoTenant(db);
  const p = await novoPaciente(db, T.ctx);
  const nova = async (patientId: string, data: string, extra: Record<string, string> = {}) =>
    (await registrarAntropometria(T.ctx, T.tenant, patientId, entradaDoFormulario({ data, pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum', ...extra }), { db, now })).id;
  const jpeg = await sharp({ create: { width: 400, height: 600, channels: 3, background: '#778899' } }).jpeg().toBuffer();
  const foto = (patientId: string, av: string, posicao = 'frente') => incluirArquivoDaAvaliacao(T.ctx, patientId, av, { tipo: 'foto', posicao, concordou: 'on', conteudo: jpeg }, { db });
  const a1 = await nova(p.id, '2026-06-01');
  const a2 = await nova(p.id, '2026-07-01', { metodo: 'dobras', protocolo: 'jp3', dobra_triceps: '20', dobra_suprailiaca: '20', dobra_coxa: '20' });
  const a3 = await nova(p.id, '2026-08-01');
  await foto(p.id, a1);
  await foto(p.id, a2, 'costas');
  await foto(p.id, a3);
  const [lido] = await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), db);
  return { T, paciente: lido, a1, a2, a3, nova, foto };
}
async function render(T: TenantDeTeste, paciente: PatientRow, busca: Record<string, string> = {}) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  atual.prontuario = { ctx: T.ctx, tenant: tenant as TenantRow, paciente };
  const el = (await CompararPage({ params: Promise.resolve({ id: paciente.id }), searchParams: Promise.resolve(busca) } as never)) as ReactElement;
  return renderToStaticMarkup(el);
}
const leituras = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'ler'), eq(auditLog.entidade, 'antropometria_arquivos'), eq(auditLog.patientId, patientId))), db);
const rotulos = (h: string, id: string) => {
  const sel = new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)</select>`).exec(h);
  expect(sel, id).not.toBeNull();
  return [...sel![1].matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
};

describe('/painel/pacientes/[id]/evolucao/fotos (Comparar fotos)', () => {
  it('h2 "Comparar fotos"; seletores com os rótulos e as opções "{data} · {fase} · {método}"; padrão: a primeira e a última com foto em "Frente", lado a lado a partir de 768 px', async () => {
    const { T, paciente } = await cenario();
    const h = await render(T, paciente);
    expect(h).toMatch(/<h2[^>]*>Comparar fotos<\/h2>/);
    expect(h).toMatch(/<label for="a"[^>]*>Primeira avaliação<\/label>/);
    expect(h).toMatch(/<label for="b"[^>]*>Segunda avaliação<\/label>/);
    expect(h).toMatch(/<label for="posicao"[^>]*>Posição<\/label>/);
    expect(rotulos(h, 'a')).toEqual(['01/06/2026 · Adulto · Nenhum', '01/07/2026 · Adulto · Dobras cutâneas', '01/08/2026 · Adulto · Nenhum']);
    expect(rotulos(h, 'posicao')).toEqual(['Frente', 'Lado direito', 'Lado esquerdo', 'Costas', 'Livre']);
    expect(h).toMatch(/<option value="[^"]+" selected="">01\/06\/2026 · Adulto · Nenhum<\/option>/);
    expect(h).toMatch(/<button[^>]*>Comparar<\/button>/);
    expect(h).toMatch(/class="[^"]*\bgrid\b[^"]*\bmd:grid-cols-2\b[^"]*\bprint:hidden\b/);
    const alts = [...h.matchAll(/<img [^>]*alt="([^"]*)"/g)].map((m) => m[1]);
    expect(alts).toEqual(['Foto de frente, avaliação de 01/06/2026', 'Foto de frente, avaliação de 01/08/2026']);
    expect(h).toContain('01/06/2026 · Adulto');
    expect(h).toContain('01/08/2026 · Adulto');
    expect(h.indexOf(M.soNaTela)).toBeLessThan(h.indexOf('<img '));
    expect(h).toMatch(new RegExp(`<p class="[^"]*\\bhidden\\b[^"]*\\bprint:block\\b[^"]*">${M.naoImprime}</p>`));
    expect(h.lastIndexOf(M.expira)).toBeGreaterThan(h.lastIndexOf('<img '));
    expect(await leituras(T, paciente.id)).toHaveLength(2);
  });

  it('a mesma avaliação nos dois → "Escolha duas avaliações diferentes." em role="alert" junto do select, sem imagem e sem `ler`', async () => {
    const { T, paciente, a1 } = await cenario();
    const h = await render(T, paciente, { a: a1, b: a1 });
    expect(h).toContain(`<p id="comparar-erro" role="alert" class="text-sm text-erro">${M.duasDiferentes}</p>`);
    expect(h).toMatch(/<select[^>]*id="b"[^>]*aria-describedby="comparar-erro"/);
    expect(h).not.toContain('<img ');
    expect(await leituras(T, paciente.id)).toEqual([]);
  });

  it('sem foto na posição → "Nenhuma avaliação com fotos nesta posição."; critério negativo (download, link, imprimir, montagem)', async () => {
    const { T, paciente } = await cenario();
    const vazio = await render(T, paciente, { posicao: 'livre' });
    expect(vazio).toContain(M.semFotosNaPosicao);
    expect(vazio).not.toContain('<img ');
    const h = await render(T, paciente);
    expect(h, 'atributo download').not.toMatch(/<[^>]*\sdownload[\s=/>]/);
    expect(h).not.toMatch(/<a [^>]*href="\/api\/arquivos/);
    expect(h).not.toMatch(/window\.print|Imprimir|Compartilhar|Baixar todas|Antes e depois|<canvas/i);
  });

  it('id de avaliação de outro paciente do consultório → 404 sem `ler`', async () => {
    const { T, paciente, nova, foto } = await cenario();
    const outro = await novoPaciente(db, T.ctx);
    const avOutro = await nova(outro.id, '2026-09-01');
    await foto(outro.id, avOutro);
    await expect(render(T, paciente, { a: avOutro })).rejects.toThrow('notFound');
    expect(await leituras(T, paciente.id)).toEqual([]);
    expect(await leituras(T, outro.id)).toEqual([]);
  });
});
