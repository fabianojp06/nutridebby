import { describe, expect, it, vi } from 'vitest';

/**
 * Planos e Cobrança (code-review do PR-1): a aba aberta antes da troca de plano (ou um POST direto) não cai na página de
 * erro. As ações que devolvem estado recebem o aviso do plano; as que só redirecionam voltam à página, que mostra o convite.
 * A conferência vem antes de qualquer leitura: nenhum banco é tocado aqui.
 */
const sessao = vi.hoisted(() => ({ atual: { ctx: { tenantId: '00000000-0000-4000-8000-000000000001', role: 'nutri' }, tenant: { plano: 'essencial', assinaturaEstado: 'ativa' } } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));

const { TEXTO_FORA_DO_PLANO_API } = await import('@/modules/planos/catalogo');
const questionarios = await import('./questionarios/actions');
const site = await import('./site/actions');
const opinioes = await import('./site/opinioes/actions');

function form(campos: Record<string, string> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
}

describe('ações de recurso pago fora do plano (Essencial)', () => {
  it('questionários: salvar o modelo e ligar o envio automático devolvem o aviso do plano', async () => {
    expect(await questionarios.salvarQuestionarioAction(null, {}, form({ modelo: '{}' }))).toEqual({ erros: { geral: TEXTO_FORA_DO_PLANO_API } });
    expect(await questionarios.configurarEnvioAutomaticoAction({}, form({ ligado: 'sim' }))).toEqual({ erros: { geral: TEXTO_FORA_DO_PLANO_API } });
  });

  it('site: salvar e publicar voltam à página do site, que mostra o convite', async () => {
    await expect(site.salvarSiteAction({}, form({ intencao: 'publicar' }))).rejects.toThrow('redirect /painel/site');
    await expect(site.salvarSiteAction({}, form())).rejects.toThrow('redirect /painel/site');
  });

  it('opiniões: configurar e publicar voltam à página; responder devolve o aviso no formulário', async () => {
    await expect(opinioes.salvarConfigAction(form({ pedir: 'on' }))).rejects.toThrow(/^redirect \/painel\/site\/opinioes/);
    await expect(opinioes.publicarAction(form({ id: '00000000-0000-4000-8000-000000000002', versao: '1' }))).rejects.toThrow(/^redirect \/painel\/site\/opinioes/);
    const r = await opinioes.responderAction({}, form({ id: '00000000-0000-4000-8000-000000000002', texto: 'Obrigada!' }));
    expect(r).toEqual({ id: '00000000-0000-4000-8000-000000000002', erro: TEXTO_FORA_DO_PLANO_API, texto: 'Obrigada!' });
  });
});
