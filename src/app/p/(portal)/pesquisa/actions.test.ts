import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * PD-135 (RN-NPS-06, RN-NPS-08): as ações da pesquisa no app — o paciente vem da sessão (nunca do formulário), a recusa volta
 * como estado (sem o texto digitado na mensagem) e o sucesso vai para a tela com o retorno da lista fechada.
 */
const sessao = { ctx: { tenantId: '00000000-0000-4000-8000-000000000001', role: 'paciente', patientId: '00000000-0000-4000-8000-000000000003', actorUserId: '00000000-0000-4000-8000-000000000002' } };
const requirePaciente = vi.fn(async () => sessao);
vi.mock('@/lib/paciente-session', () => ({ requirePaciente }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
const responder = vi.fn();
const dispensar = vi.fn();
vi.mock('@/modules/nps/paciente', () => ({ responderPesquisa: responder, dispensarPesquisa: dispensar }));
const { dispensarPesquisaAction, responderPesquisaAction } = await import('./actions');
const { MSG_NPS } = await import('@/modules/nps/constantes');

const form = (pares: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(pares)) fd.set(k, v);
  return fd;
};
beforeEach(() => vi.clearAllMocks());

describe('/p/pesquisa: ações (PD-135)', () => {
  it('Enviar: a sessão do paciente, o id, a nota e o motivo do formulário (sem o NUL); ok → ?ok=respondida', async () => {
    responder.mockResolvedValueOnce({ ok: true });
    await expect(responderPesquisaAction({}, form({ envioId: 'e1', nota: '9', motivo: 'Bom\u0000!', patientId: 'outro' }))).rejects.toThrow('redirect /p/pesquisa?ok=respondida');
    expect(requirePaciente).toHaveBeenCalledWith('/p/pesquisa');
    expect(responder).toHaveBeenCalledWith(sessao.ctx, 'e1', { nota: '9', motivo: 'Bom!' });
  });

  it('recusa do módulo: os erros por campo; pesquisa fechada: o aviso geral (sem o texto digitado)', async () => {
    responder.mockResolvedValueOnce({ ok: false, motivo: 'pedido', erros: { nota: MSG_NPS.paciente.escolhaNota } });
    expect(await responderPesquisaAction({}, form({ envioId: 'e1', nota: '', motivo: 'SEGREDO' }))).toEqual({ erros: { nota: MSG_NPS.paciente.escolhaNota } });
    responder.mockResolvedValueOnce({ ok: false, motivo: 'fechada' });
    const r = await responderPesquisaAction({}, form({ envioId: 'e1', nota: '3', motivo: 'SEGREDO' }));
    expect(r).toEqual({ erros: { geral: MSG_NPS.paciente.fechada } });
    expect(JSON.stringify(r)).not.toContain('SEGREDO');
  });

  it('Agora não: dispensa a do formulário; ok → ?ok=dispensada; fechada → o aviso', async () => {
    dispensar.mockResolvedValueOnce({ ok: true });
    await expect(dispensarPesquisaAction({}, form({ envioId: 'e1' }))).rejects.toThrow('redirect /p/pesquisa?ok=dispensada');
    expect(dispensar).toHaveBeenCalledWith(sessao.ctx, 'e1');
    dispensar.mockResolvedValueOnce({ ok: false, motivo: 'fechada' });
    expect(await dispensarPesquisaAction({}, form({ envioId: 'e1' }))).toEqual({ erros: { geral: MSG_NPS.paciente.fechada } });
  });
});
