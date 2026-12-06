import { and, eq } from 'drizzle-orm';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { auditLog, patients, tenants, type PatientRow, type TenantRow } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { entradaDoFormulario, registrarAntropometria } from '@/modules/pacientes/antropometria';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { incluirArquivoDaAvaliacao } from '@/modules/pacientes/avaliacao-arquivos';

// Plano 21 (T6, US-338 "Ver fotos", RN-349): a página de fotos só na tela — sem link para a imagem, sem download, sem
// imprimir; o contêiner com print:hidden e o aviso só na impressão; `ler` a cada abertura; outro paciente → 404 sem `ler`.
const atual = vi.hoisted(() => ({ prontuario: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('../../../prontuario', () => ({ carregarProntuario: async () => atual.prontuario }));
const { default: FotosPage } = await import('./page');

const db = getDb();
afterAll(() => closeDb());
const now = new Date('2026-11-17T15:00:00Z');
const M = MSG_ANTROPO;

async function cenario() {
  const T = await novoTenant(db);
  const p = await novoPaciente(db, T.ctx);
  const nova = async (patientId: string) =>
    (await registrarAntropometria(T.ctx, T.tenant, patientId, entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum' }), { db, now })).id;
  const av = await nova(p.id);
  const jpeg = await sharp({ create: { width: 400, height: 600, channels: 3, background: '#556677' } }).jpeg().toBuffer();
  for (const posicao of ['direita', 'frente']) await incluirArquivoDaAvaliacao(T.ctx, p.id, av, { tipo: 'foto', posicao, concordou: 'on', conteudo: jpeg }, { db });
  await incluirArquivoDaAvaliacao(T.ctx, p.id, av, { tipo: 'anexo', conteudo: Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(100)]) }, { db });
  const [lido] = await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), db);
  return { T, paciente: lido, av, nova };
}
async function render(T: TenantDeTeste, paciente: PatientRow, avaliacaoId: string) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  atual.prontuario = { ctx: T.ctx, tenant: tenant as TenantRow, paciente };
  const el = (await FotosPage({ params: Promise.resolve({ id: paciente.id, avaliacaoId }) } as never)) as ReactElement;
  return renderToStaticMarkup(el);
}
const leituras = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'ler'), eq(auditLog.entidade, 'antropometria_arquivos'), eq(auditLog.patientId, patientId))), db);

/** O trecho entre a abertura do elemento com `print:hidden` e o fechamento dele (o contêiner das imagens). */
function conteiner(h: string): string {
  const i = h.search(/<div [^>]*class="[^"]*\bprint:hidden\b[^"]*"/);
  expect(i, 'contêiner com print:hidden').toBeGreaterThanOrEqual(0);
  let nivel = 0;
  const re = /<(\/?)div\b[^>]*>/g;
  re.lastIndex = i;
  for (let m = re.exec(h); m; m = re.exec(h)) {
    nivel += m[1] ? -1 : 1;
    if (nivel === 0) return h.slice(i, m.index + m[0].length);
  }
  throw new Error('contêiner sem fechamento');
}

describe('/painel/pacientes/[id]/antropometria/[avaliacaoId]/fotos', () => {
  it('h2 com a data, as fotos na ordem das posições com alt descritivo, dentro do contêiner print:hidden; soNaTela acima, naoImprime só na impressão, expira no rodapé', async () => {
    const { T, paciente, av } = await cenario();
    const h = await render(T, paciente, av);
    expect(h).toMatch(/<h2[^>]*>Fotos da avaliação de 01\/09\/2026<\/h2>/);
    const c = conteiner(h);
    const imgs = [...c.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
    expect(imgs.map((i) => /alt="([^"]*)"/.exec(i)![1])).toEqual(['Foto de frente, avaliação de 01/09/2026', 'Foto de lado direito, avaliação de 01/09/2026']);
    for (const i of imgs) expect(i).toMatch(/src="\/api\/arquivos\?c=[^"]+avaliacao_foto[^"]+"/);
    expect([...h.matchAll(/<img /g)]).toHaveLength(2); // nenhuma imagem fora do contêiner
    expect(h.indexOf(M.soNaTela)).toBeGreaterThan(-1);
    expect(h.indexOf(M.soNaTela)).toBeLessThan(h.indexOf(c));
    expect(h).toMatch(new RegExp(`<p class="[^"]*\\bhidden\\b[^"]*\\bprint:block\\b[^"]*">${M.naoImprime}</p>`));
    expect(h.indexOf(M.expira)).toBeGreaterThan(h.indexOf(c) + c.length - 1);
    expect(await leituras(T, paciente.id)).toHaveLength(1);
  });

  it('critério negativo: sem download, sem <a href> para a imagem, sem imprimir, compartilhar, "Baixar todas" ou "Antes e depois"', async () => {
    const { T, paciente, av } = await cenario();
    const h = await render(T, paciente, av);
    expect(h, 'atributo download').not.toMatch(/<[^>]*\sdownload[\s=/>]/);
    expect(h).not.toMatch(/<a [^>]*href="\/api\/arquivos/);
    expect(h).not.toMatch(/window\.print|Imprimir|Compartilhar|Baixar todas|Antes e depois/i);
  });

  it('avaliação de outro paciente do consultório ou id fora do formato → 404 sem `ler`', async () => {
    const { T, paciente, nova } = await cenario();
    const outro = await novoPaciente(db, T.ctx);
    const avOutro = await nova(outro.id);
    await expect(render(T, paciente, avOutro)).rejects.toThrow('notFound');
    await expect(render(T, paciente, 'nao-e-uuid')).rejects.toThrow('notFound');
    expect(await leituras(T, paciente.id)).toEqual([]);
    expect(await leituras(T, outro.id)).toEqual([]);
  });
});
