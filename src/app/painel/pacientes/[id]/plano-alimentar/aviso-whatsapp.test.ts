import { readFileSync } from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../../../../test/pacientes';
import { planoEmRascunho, planoPublicado } from '../../../../../../test/plano';
import { pacienteComConta } from '../../../../../../test/portal';
import { conexaoDeTeste } from '../../../../../../test/whatsapp';

/**
 * PD-134 (Opção A): a seção "Avisar o paciente por WhatsApp" da tela do plano publicado, com o banco de verdade
 * (renderToStaticMarkup): a prévia do texto, o botão habilitado ou desabilitado com o motivo ligado a ele, o limite de 6 h e
 * a situação do último aviso. A action é simulada (o caminho dela está em aviso-whatsapp-action.test.ts).
 */
vi.mock('server-only', () => ({}));
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useActionState: (_acao: unknown, inicial: unknown) => [inicial, () => {}, false],
}));
vi.mock('./actions', () => ({ avisarPorWhatsappAction: vi.fn() }));

const { SecaoAvisoWhatsapp } = await import('./aviso-whatsapp');
const { closeDb } = await import('@/db/client');
const { notifications } = await import('@/db/schema');
const { withTenant } = await import('@/db/tenant');
const { stopBoss } = await import('@/jobs/boss');
const { MSG_AVISO_PLANO_WHATSAPP: M } = await import('@/modules/notificacoes/aviso-plano');

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});

const FUSO = 'America/Sao_Paulo';
const comWhats = { nome: 'Ana Souza', telefoneE164: '+5511912345678', whatsappOptinEm: new Date('2026-10-01T12:00:00Z'), whatsappOptinOrigem: 'nutri' };
const esc = (t: string) => t.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

async function cenario(paciente: Record<string, unknown> = {}) {
  const T = await novoTenant(app.db, 'Debby Silva');
  await conexaoDeTeste(app.db, T.ctx, 'conectada');
  const { paciente: p } = await pacienteComConta(app.db, T, { ...comWhats, ...paciente });
  const { planId } = await planoPublicado(app.db, T, p.id);
  return { T, p, planId };
}
const secao = (T: TenantDeTeste, p: Awaited<ReturnType<typeof cenario>>['p'], planId: string, ligado = true) =>
  SecaoAvisoWhatsapp({ ctx: T.ctx, tenant: { id: T.tenantId, fuso: FUSO, waCotaMensal: 500, nomeExibicao: T.tenant.nomeExibicao }, paciente: p, planId, ligado }).then((el) => (el ? renderToStaticMarkup(el) : ''));
const habilitado = (html: string) => /<button(?![^>]* disabled="")[^>]*>Avisar por WhatsApp<\/button>/.test(html);

describe('seção "Avisar o paciente por WhatsApp" (PD-134)', () => {
  it('tudo certo: título, a explicação, a prévia exata (sem dado de saúde) e o botão habilitado, sem motivo nem último aviso', async () => {
    const { T, p, planId } = await cenario();
    const html = await secao(T, p, planId);
    expect(html).toContain(`<h3 id="aviso-whatsapp-titulo" class="font-semibold">${M.titulo}</h3>`);
    expect(html).toContain('aria-labelledby="aviso-whatsapp-titulo"');
    expect(html).toContain(M.explicacao);
    expect(html).toContain(M.previa);
    expect(html).toContain(`Debby Silva: olá, Ana! Seu plano alimentar foi atualizado. Abra no app: http://localhost:3000/p/plano?v=${T.tenantId}`);
    expect(habilitado(html)).toBe(true);
    expect(html).not.toContain('aria-describedby');
    expect(html).not.toContain('Último aviso');
  });

  it('cada falta desabilita o botão com o motivo ligado a ele (aria-describedby): sem telefone, sem autorização, sem conta, desligado, desconectado', async () => {
    const casos: [Record<string, unknown>, keyof typeof M.motivos, (T: TenantDeTeste) => Promise<void>, boolean][] = [
      [{ telefoneE164: null }, 'sem_telefone', async () => {}, true],
      [{ whatsappOptinEm: null }, 'sem_optin', async () => {}, true],
      [{}, 'whatsapp_desligado', async () => {}, false],
      [{}, 'whatsapp_desconectado', (T) => conexaoDeTeste(app.db, T.ctx, 'desconectada'), true],
    ];
    for (const [paciente, motivo, antes, ligado] of casos) {
      const { T, p, planId } = await cenario(paciente);
      await antes(T);
      const html = await secao(T, p, planId, ligado);
      expect(habilitado(html), motivo).toBe(false);
      expect(html, motivo).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="aviso-whatsapp-motivo"|<button[^>]*aria-describedby="aviso-whatsapp-motivo"[^>]*disabled=""/);
      expect(html, motivo).toContain(`<p id="aviso-whatsapp-motivo" class="text-sm text-suave">${esc(M.motivos[motivo])}</p>`);
    }
    // sem conta no app
    const { T, p, planId } = await cenario();
    const semConta = { ...p, userId: null };
    expect(await secao(T, semConta, planId)).toContain(esc(M.motivos.sem_acesso_app));
  });

  it('depois de avisar: o limite de 6 h desabilita o botão com a hora, e a situação do último aviso aparece em texto', async () => {
    const { T, p, planId } = await cenario();
    const criado = new Date();
    await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId: p.id, canal: 'whatsapp', tipo: 'plano_novo', status: 'ignorada', motivoIgnorada: 'sem_telefone', agendadaPara: criado, createdAt: criado }), app.db);
    // o ignorado aparece como último aviso, mas não segura o próximo
    let html = await secao(T, p, planId);
    expect(html).toContain('Último aviso por WhatsApp deste plano: Não enviado: sem telefone.');
    expect(habilitado(html)).toBe(true);
    await withTenant(T.ctx, (tx) => tx.update(notifications).set({ status: 'enviada', motivoIgnorada: null, enviadaEm: criado }).where(eq(notifications.patientId, p.id)), app.db);
    html = await secao(T, p, planId);
    expect(habilitado(html)).toBe(false);
    expect(html).toMatch(/Este plano já foi avisado por WhatsApp há menos de 6 horas\. Você pode avisar de novo a partir de .+ às \d\d:\d\d\./);
    expect(html).toMatch(/Último aviso por WhatsApp deste plano: Enviado em .+ às \d\d:\d\d\./);
  });

  it('plano em rascunho (não publicado): nada; a página só mostra a seção com o plano publicado e o paciente não bloqueado', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p } = await pacienteComConta(app.db, T, comWhats);
    const { planId } = await planoEmRascunho(app.db, T, p.id);
    expect(await secao(T, p, planId)).toBe('');
    const fonte = readFileSync(path.join(import.meta.dirname, '[planId]/page.tsx'), 'utf8');
    expect(fonte).toContain("{plano.status === 'publicado' && !bloqueado && <SecaoAvisoWhatsapp ctx={ctx} tenant={tenant} paciente={paciente} planId={plano.id} />}");
  });
});
