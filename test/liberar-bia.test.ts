import { describe, expect, it } from 'vitest';
import { leituraBiaLiberada } from '@/modules/ia/bioimpedancia/liberacao';
import { LEITURA_BIOIMPEDANCIA } from '@/modules/pacientes/antropometria-constantes';
import { comLeituraBiaLiberada } from './liberar-bia';

describe('comLeituraBiaLiberada (LB-D39)', () => {
  it('a constante é false por padrão (RN-663: só o PR 4 liga)', () => {
    expect(LEITURA_BIOIMPEDANCIA.liberada).toBe(false);
    expect(leituraBiaLiberada()).toBe(false);
  });

  it('liga dentro e restaura fora; leituraBiaLiberada acompanha', async () => {
    await comLeituraBiaLiberada(() => expect(leituraBiaLiberada()).toBe(true));
    expect(leituraBiaLiberada()).toBe(false);
  });

  it('restaura também quando fn lança', async () => {
    await expect(
      comLeituraBiaLiberada(() => {
        throw new Error('x');
      }),
    ).rejects.toThrow('x');
    expect(leituraBiaLiberada()).toBe(false);
  });

  it('chamadas sobrepostas só restauram quando a última termina (e o valor de antes é o da primeira)', async () => {
    const r = await Promise.all([
      comLeituraBiaLiberada(async () => {
        await new Promise((x) => setTimeout(x, 30));
        return leituraBiaLiberada();
      }),
      comLeituraBiaLiberada(async () => leituraBiaLiberada()),
    ]);
    expect(r).toEqual([true, true]);
    expect(leituraBiaLiberada()).toBe(false);
  });
});
