import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Plano 28 (US-565, US-566): as ações do portal. O paciente vem da sessão (requirePaciente da rota), nunca do formulário;
 * a recusa do módulo volta como estado com os valores digitados (RN-575); o sucesso devolve o retorno do `?ok=`. Normas I-2:
 * só retirar e apagar pedem `permitirTermoPendente` (a prova com a sessão de verdade está em
 * `src/app/p/termo/opiniao/termo-pendente.test.ts`).
 */
const chamadas = vi.hoisted(() => ({ caminho: '', opcoes: null as unknown, ctx: null as unknown, entrada: null as unknown, revalidou: [] as string[], resultado: 'alterada', falhar: null as null | Error }));
vi.mock('next/cache', () => ({ revalidatePath: (p: string) => void chamadas.revalidou.push(p) }));
vi.mock('@/lib/paciente-session', () => ({
  requirePaciente: async (caminho: string, opcoes?: unknown) => {
    chamadas.caminho = caminho;
    chamadas.opcoes = opcoes ?? null;
    return { ctx: { tenantId: 't1', role: 'paciente', patientId: 'p-da-sessao', actorUserId: 'u1' } };
  },
}));
vi.mock('@/modules/site/opinioes', async (orig) => {
  const real = await orig<typeof import('@/modules/site/opinioes')>();
  const registrar = (ctx: unknown, entrada?: unknown) => {
    chamadas.ctx = ctx;
    chamadas.entrada = entrada ?? null;
    if (chamadas.falhar) throw chamadas.falhar;
  };
  return {
    ...real,
    enviarOpiniao: async (ctx: unknown, e: unknown) => registrar(ctx, e),
    alterarOpiniao: async (ctx: unknown, e: unknown) => {
      registrar(ctx, e);
      return chamadas.resultado;
    },
    retirarAutorizacao: async (ctx: unknown) => registrar(ctx),
    apagarOpiniao: async (ctx: unknown) => registrar(ctx),
  };
});
const { alterarOpiniaoAction, apagarOpiniaoAction, enviarOpiniaoAction, retirarAutorizacaoAction } = await import('./actions');
const { OpiniaoError } = await import('@/modules/site/opinioes');
const { MSG_OPINIAO_PACIENTE: MSG } = await import('@/modules/site/constantes');

const form = (campos: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
};

describe('ações de /p/opiniao', () => {
  beforeEach(() => {
    Object.assign(chamadas, { caminho: '', opcoes: null, ctx: null, entrada: null, revalidou: [], resultado: 'alterada', falhar: null });
  });

  it('enviar: o contexto da sessão (um patientId no formulário não vale), o que a tela mandou e o retorno "enviada"', async () => {
    const r = await enviarOpiniaoAction({}, form({ nota: '5', comentario: 'Ótimo.', autorizar: 'on', mostrarComo: 'iniciais', versao: 'opiniao-publicar-1.0', patientId: 'outro' }));
    expect(r).toEqual({ ok: 'enviada' });
    expect(chamadas.caminho).toBe('/p/opiniao');
    expect(chamadas.ctx).toMatchObject({ patientId: 'p-da-sessao' });
    expect(chamadas.entrada).toEqual({ nota: '5', comentario: 'Ótimo.', autorizar: true, mostrarComo: 'iniciais', versao: 'opiniao-publicar-1.0', manter: null });
    expect(chamadas.revalidou).toEqual(['/p/opiniao', '/p/termo/opiniao']);
    expect(chamadas.opcoes).toBeNull(); // enviar exige o termo aceito
  });

  it('RN-575: a recusa volta com os valores digitados (nota, comentário, caixa, "Mostrar como") e nada é revalidado', async () => {
    chamadas.falhar = new OpiniaoError({ geral: MSG.textoMudou });
    const r = await enviarOpiniaoAction({}, form({ nota: '2', comentario: 'Demorou.', autorizar: 'on', mostrarComo: 'iniciais', versao: 'opiniao-publicar-0.9' }));
    expect(r).toEqual({ erros: { geral: MSG.textoMudou }, valores: { nota: '2', comentario: 'Demorou.', autorizar: true, mostrarComo: 'iniciais' } });
    expect(chamadas.revalidou).toEqual([]);
  });

  it('outro erro sobe (a tela trata como falha de rede, com os valores)', async () => {
    chamadas.falhar = new Error('inesperado');
    await expect(enviarOpiniaoAction({}, form({ nota: '3' }))).rejects.toThrow('inesperado');
  });

  it('alterar: o retorno é o do módulo (interface I4: "retirada", "alterada-no-site" ou "alterada"), com o `manter` da tela; retirar e apagar', async () => {
    for (const resultado of ['alterada-no-site', 'alterada', 'retirada']) {
      chamadas.resultado = resultado;
      expect(await alterarOpiniaoAction({}, form({ nota: '4', manter: '1' }))).toEqual({ ok: resultado });
      expect(chamadas.entrada).toMatchObject({ manter: '1' });
      expect(chamadas.opcoes).toBeNull(); // alterar exige o termo aceito
    }
    expect(await retirarAutorizacaoAction()).toEqual({ ok: 'retirada' });
    expect(await apagarOpiniaoAction()).toEqual({ ok: 'apagada' });
    expect(chamadas.ctx).toMatchObject({ patientId: 'p-da-sessao' });
  });

  it('normas I-2: só retirar e apagar entram com o termo do app pendente (permitirTermoPendente)', async () => {
    await retirarAutorizacaoAction();
    expect([chamadas.caminho, chamadas.opcoes]).toEqual(['/p/opiniao', { permitirTermoPendente: true }]);
    await apagarOpiniaoAction();
    expect(chamadas.opcoes).toEqual({ permitirTermoPendente: true });
    await enviarOpiniaoAction({}, form({ nota: '4' }));
    expect(chamadas.opcoes).toBeNull();
    await alterarOpiniaoAction({}, form({ nota: '4' }));
    expect(chamadas.opcoes).toBeNull();
  });
});
