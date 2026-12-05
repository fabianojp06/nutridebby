import { afterEach, describe, expect, it, vi } from 'vitest';
import { criarSemaforo } from './semaforo';

afterEach(() => vi.useRealTimers());

// Plano 21 (AF-D65, RNF-335): no máximo N conversões ao mesmo tempo por processo; as outras esperam até o prazo.
describe('criarSemaforo', () => {
  it('2 entram na hora; o 3º espera e entra quando um sai (a vaga passa direto para ele)', async () => {
    const s = criarSemaforo(2);
    const a = await s.entrar(1000);
    const b = await s.entrar(1000);
    expect(a).toBeTypeOf('function');
    expect(b).toBeTypeOf('function');
    let entrou = false;
    const c = s.entrar(10_000).then((sair) => {
      entrou = true;
      return sair;
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(entrou).toBe(false);
    a!();
    const sairC = await c;
    expect(sairC).toBeTypeOf('function');
    // sair duas vezes não abre uma vaga a mais
    a!();
    let quarto = false;
    const d = s.entrar(50).then((x) => {
      quarto = x !== null;
      return x;
    });
    expect(await d).toBeNull();
    expect(quarto).toBe(false);
    b!();
    sairC!();
    const e = await s.entrar(0);
    const f = await s.entrar(0);
    expect(e).toBeTypeOf('function');
    expect(f).toBeTypeOf('function');
  });

  it('o 3º desiste depois do prazo (null) e não fica com a vaga que se abre depois', async () => {
    vi.useFakeTimers();
    const s = criarSemaforo(2);
    const a = await s.entrar(10_000);
    await s.entrar(10_000);
    const c = s.entrar(10_000);
    await vi.advanceTimersByTimeAsync(9_999);
    let pronto = false;
    void c.then(() => (pronto = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(pronto).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await c).toBeNull();
    a!();
    // a vaga que o desistente não pegou fica livre para o próximo
    expect(await s.entrar(0)).toBeTypeOf('function');
  });
});
