import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { novoPaciente, novoTenant } from '../../../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { anthropometry, patients } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { eq } from 'drizzle-orm';
import { MSG_RELATORIO, ORIENTACAO_MAX } from '@/modules/pacientes/relatorio-composicao-regras';

// Entrega 2: a action "Gerar relatório em PDF" (sessão, tenant, paciente, validação, auditoria) e o bloco da página
// (estados, caixa do % de gordura, textos). A fila é um pg-boss de mentira; o resto é o banco de verdade.
const h = vi.hoisted(() => ({ sessao: null as unknown, enviados: [] as { name: string; data: unknown }[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => h.sessao) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
  useRouter: () => ({ refresh: () => undefined }),
}));
vi.mock('@/jobs/boss', () => ({
  getBoss: async () => ({
    findJobs: async () => [],
    send: async (name: string, data: unknown) => {
      h.enviados.push({ name, data });
      return randomUUID();
    },
  }),
}));
const { gerarRelatorioAction } = await import('./actions');
const { BlocoDoRelatorio } = await import('./relatorio-composicao');

const db = getDb();
afterAll(() => closeDb());

async function cenario() {
  const T = await novoTenant(db);
  const p = await novoPaciente(db, T.ctx);
  const avaliacao = randomUUID();
  await withTenant(T.ctx, (tx) => tx.insert(anthropometry).values({ id: avaliacao, tenantId: T.tenantId, patientId: p.id, data: '2026-12-14', pesoKg: 70, alturaCm: 170, fase: 'adulto', metodoComposicao: 'nenhum', circunferencias: { cintura: 80 } }), db);
  h.sessao = { ctx: T.ctx };
  h.enviados.length = 0;
  return { T, p, avaliacao };
}
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe('gerarRelatorioAction', () => {
  it('enfileira com paciente e avaliação da URL (nunca do formulário) e responde "Pedido recebido"', async () => {
    const { T, p, avaliacao } = await cenario();
    const r = await gerarRelatorioAction(p.id, avaliacao, {}, form({ orientacao: 'Volte em 30 dias', patientId: randomUUID(), avaliacaoId: randomUUID() }));
    expect(r).toMatchObject({ ok: MSG_RELATORIO.pedido, valores: { orientacao: 'Volte em 30 dias', incluirGordura: false } });
    expect(h.enviados).toEqual([{ name: 'relatorio-composicao-pdf', data: { tenantId: T.tenantId, patientId: p.id, avaliacaoId: avaliacao, incluirGordura: false, orientacaoArquivoId: expect.stringMatching(/^[0-9a-f-]{36}$/) } }]);
  });

  it('orientação acima de 1500 caracteres: recusa com a mensagem, nada enfileirado', async () => {
    const { p, avaliacao } = await cenario();
    const r = await gerarRelatorioAction(p.id, avaliacao, {}, form({ orientacao: 'a'.repeat(ORIENTACAO_MAX + 1) }));
    expect(r).toMatchObject({ erro: MSG_RELATORIO.orientacaoMax(ORIENTACAO_MAX), campo: 'orientacao' });
    // o que a nutricionista digitou volta (o React 19 limpa o formulário depois da action)
    expect(r.valores?.orientacao).toHaveLength(ORIENTACAO_MAX + 1);
    expect(h.enviados).toEqual([]);
  });

  it('avaliação sem bioimpedância nem circunferências: a mensagem clara', async () => {
    const { T, p } = await cenario();
    const vazia = randomUUID();
    await withTenant(T.ctx, (tx) => tx.insert(anthropometry).values({ id: vazia, tenantId: T.tenantId, patientId: p.id, data: '2026-12-15', pesoKg: 70, alturaCm: 170, fase: 'adulto', metodoComposicao: 'nenhum' }), db);
    expect(await gerarRelatorioAction(p.id, vazia, {}, form({}))).toMatchObject({ erro: MSG_RELATORIO.semDados });
    expect(h.enviados).toEqual([]);
  });

  it('outro paciente, outra avaliação ou outro consultório: 404; paciente bloqueado: a mensagem', async () => {
    const { T, p, avaliacao } = await cenario();
    const outro = await novoPaciente(db, T.ctx);
    await expect(gerarRelatorioAction(outro.id, avaliacao, {}, form({}))).rejects.toThrow('notFound');
    await expect(gerarRelatorioAction(p.id, randomUUID(), {}, form({}))).rejects.toThrow('notFound');
    const T2 = await novoTenant(db);
    h.sessao = { ctx: T2.ctx };
    await expect(gerarRelatorioAction(p.id, avaliacao, {}, form({}))).rejects.toThrow('notFound');
    h.sessao = { ctx: T.ctx };
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, p.id)), db);
    expect(await gerarRelatorioAction(p.id, avaliacao, {}, form({}))).toMatchObject({ erro: MSG_RELATORIO.bloqueado });
    expect(h.enviados).toEqual([]);
  });
});

describe('bloco "Relatório de composição corporal" da página', () => {
  const html = (o: Partial<Parameters<typeof BlocoDoRelatorio>[0]> = {}) =>
    renderToStaticMarkup(BlocoDoRelatorio({ patientId: 'p1', avaliacaoId: 'a1', estado: 'nenhum', opcaoDeGordura: true, bloqueado: false, ...o }));

  it('seção com título, explicação, caixa "Incluir % de gordura", textarea com nome acessível e botão', () => {
    const t = html();
    expect(t).toContain('aria-labelledby="avaliacao-relatorio"');
    expect(t).toContain('Relatório de composição corporal');
    expect(t).toContain('Incluir % de gordura');
    expect(t).toContain('name="incluirGordura"');
    expect(t).toMatch(/<label for="relatorio-orientacao"[^>]*>Orientação da nutricionista \(opcional\)<\/label>/);
    expect(t).toContain('Gerar relatório em PDF');
    expect(t).not.toContain('outline-none');
    expect(t).not.toContain('Baixar PDF');
  });

  it('opção do consultório desligada: sem a caixa, com a explicação', () => {
    const t = html({ opcaoDeGordura: false });
    expect(t).not.toContain('name="incluirGordura"');
    expect(t).toContain('Mostrar % de gordura ao paciente');
  });

  it('gerando: "Gerando o relatório…" em role="status", botão desabilitado', () => {
    const t = html({ estado: 'gerando' });
    expect(t).toMatch(/role="status"[^>]*><svg aria-hidden="true"[\s\S]*?<\/svg>Gerando o relatório…/);
    expect(t).toMatch(/<button[^>]*disabled/);
  });

  it('pronto: link "Baixar PDF" para a rota que audita; falhou: alerta e tentar de novo', () => {
    const pronto = html({ estado: 'pronto' });
    expect(pronto).toContain('href="/api/painel/pacientes/p1/avaliacoes/a1/relatorio-composicao"');
    expect(pronto).toContain('Baixar PDF');
    expect(pronto).toContain('Gerar relatório de novo');
    const falhou = html({ estado: 'falhou' });
    expect(falhou).toContain(MSG_RELATORIO.falhou);
  });

  it('paciente bloqueado: sem formulário', () => {
    const t = html({ bloqueado: true });
    expect(t).not.toContain('<form');
    expect(t).toContain(MSG_RELATORIO.bloqueado);
  });
});
