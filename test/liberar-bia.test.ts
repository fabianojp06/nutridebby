import { describe, expect, it } from 'vitest';
import { leituraBiaLiberada } from '@/modules/ia/bioimpedancia/liberacao';
import { LEITURA_BIOIMPEDANCIA } from '@/modules/pacientes/antropometria-constantes';
import { comLeituraBiaDesligada, comLeituraBiaLiberada } from './liberar-bia';

describe('comLeituraBiaLiberada / comLeituraBiaDesligada (LB-D39)', () => {
  it('a constante é true por padrão (PR 4: a função está ligada no código)', () => {
    expect(LEITURA_BIOIMPEDANCIA.liberada).toBe(true);
    expect(leituraBiaLiberada()).toBe(true);
  });

  it('desliga dentro e restaura fora; leituraBiaLiberada acompanha', async () => {
    await comLeituraBiaDesligada(() => expect(leituraBiaLiberada()).toBe(false));
    expect(leituraBiaLiberada()).toBe(true);
    await comLeituraBiaLiberada(() => expect(leituraBiaLiberada()).toBe(true));
    expect(leituraBiaLiberada()).toBe(true);
  });

  it('restaura também quando fn lança', async () => {
    await expect(
      comLeituraBiaDesligada(() => {
        throw new Error('x');
      }),
    ).rejects.toThrow('x');
    expect(leituraBiaLiberada()).toBe(true);
  });

  it('chamadas sobrepostas só restauram quando a última termina (e o valor de antes é o da primeira)', async () => {
    const r = await Promise.all([
      comLeituraBiaDesligada(async () => {
        await new Promise((x) => setTimeout(x, 30));
        return leituraBiaLiberada();
      }),
      comLeituraBiaDesligada(async () => leituraBiaLiberada()),
    ]);
    expect(r).toEqual([false, false]);
    expect(leituraBiaLiberada()).toBe(true);
  });
});
