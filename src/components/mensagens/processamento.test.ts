import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CABECALHO_CONSULTA } from '@/lib/consulta-automatica';
import { acompanharProcessamento, PROCESSAMENTO_INTERVALO_MS, PROCESSAMENTO_TETO_MS } from './processamento';

/**
 * Revisão da T8b (I9; o M4 da T8a sai da T12): enquanto houver anexo em processamento na tela, a consulta leve (só a
 * contagem, sem conteúdo) a cada 5 s, com teto de 2 min; quando algum termina, a tela refaz uma vez e a consulta para.
 */
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const resposta = (n: number) => new Response(JSON.stringify({ processando: n, texto: 'NUNCA' }), { status: 200 });

describe('acompanharProcessamento (I9)', () => {
  it('a cada 5 s, com o cabeçalho de consulta automática; quando a contagem cai, refaz uma vez e para', async () => {
    const fila = [2, 2, 1];
    const buscar = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => resposta(fila.shift() ?? 1));
    const refazer = vi.fn();
    acompanharProcessamento('/api/x?ids=a,b', 2, refazer, { buscar, oculta: () => false });
    await vi.advanceTimersByTimeAsync(PROCESSAMENTO_INTERVALO_MS - 1);
    expect(buscar).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(buscar).toHaveBeenCalledTimes(1);
    expect(buscar.mock.calls[0][0]).toBe('/api/x?ids=a,b');
    expect(new Headers(buscar.mock.calls[0][1]?.headers).get(CABECALHO_CONSULTA)).toBe('1');
    await vi.advanceTimersByTimeAsync(2 * PROCESSAMENTO_INTERVALO_MS);
    expect(buscar).toHaveBeenCalledTimes(3);
    expect(refazer).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(10 * PROCESSAMENTO_INTERVALO_MS);
    expect(buscar).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('teto: nada muda em 2 min → para sem refazer; a aba escondida não consulta; a função devolvida para tudo', async () => {
    const buscar = vi.fn(async () => resposta(1));
    const refazer = vi.fn();
    acompanharProcessamento('/api/x?ids=a', 1, refazer, { buscar, oculta: () => false });
    await vi.advanceTimersByTimeAsync(PROCESSAMENTO_TETO_MS + PROCESSAMENTO_INTERVALO_MS);
    expect(buscar).toHaveBeenCalledTimes(PROCESSAMENTO_TETO_MS / PROCESSAMENTO_INTERVALO_MS);
    expect(refazer).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    const escondida = vi.fn(async () => resposta(0));
    const pararEscondida = acompanharProcessamento('/api/x?ids=a', 1, refazer, { buscar: escondida, oculta: () => true });
    await vi.advanceTimersByTimeAsync(3 * PROCESSAMENTO_INTERVALO_MS);
    expect(escondida).not.toHaveBeenCalled();
    pararEscondida();

    const parar = acompanharProcessamento('/api/x?ids=a', 1, refazer, { buscar, oculta: () => false });
    parar();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rodada da T9 (pendência da T8, interface M2): a vez com a aba escondida não conta no teto — de volta à aba, as 24 consultas', async () => {
    let escondida = true;
    const buscar = vi.fn(async () => resposta(1));
    const refazer = vi.fn();
    const parar = acompanharProcessamento('/api/x?ids=a', 1, refazer, { buscar, oculta: () => escondida });
    await vi.advanceTimersByTimeAsync(10 * 60_000); // 10 min com a aba escondida: nenhuma consulta, nenhuma vez gasta
    expect(buscar).not.toHaveBeenCalled();
    escondida = false;
    await vi.advanceTimersByTimeAsync(PROCESSAMENTO_TETO_MS + PROCESSAMENTO_INTERVALO_MS);
    expect(buscar).toHaveBeenCalledTimes(PROCESSAMENTO_TETO_MS / PROCESSAMENTO_INTERVALO_MS);
    expect(vi.getTimerCount()).toBe(0);
    parar();
  });

  it('resposta com erro ou sem número não refaz (a próxima tenta de novo)', async () => {
    const fila = [new Response('x', { status: 500 }), new Response('{}', { status: 200 }), resposta(0)];
    const buscar = vi.fn(async () => fila.shift() ?? resposta(0));
    const refazer = vi.fn();
    acompanharProcessamento('/api/x?ids=a', 1, refazer, { buscar, oculta: () => false });
    await vi.advanceTimersByTimeAsync(2 * PROCESSAMENTO_INTERVALO_MS);
    expect(refazer).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PROCESSAMENTO_INTERVALO_MS);
    expect(refazer).toHaveBeenCalledOnce();
  });
});
