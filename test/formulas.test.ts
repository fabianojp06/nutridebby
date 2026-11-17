import { describe, expect, it } from 'vitest';
import { comItem } from './formulas';

describe('comItem (helper do portão por fórmula)', () => {
  const lista = () => [
    { id: 'a', validada: false, versao: 1 },
    { id: 'b', validada: false, versao: 1 },
  ];

  it('troca os campos só dentro de fn e restaura depois', async () => {
    const l = lista();
    await comItem(l, 'a', { validada: true, versao: 2 }, () => {
      expect(l[0]).toEqual({ id: 'a', validada: true, versao: 2 });
      expect(l[1]).toEqual({ id: 'b', validada: false, versao: 1 });
    });
    expect(l).toEqual(lista());
  });

  it('aceita fn assíncrona', async () => {
    const l = lista();
    await comItem(l, 'b', { validada: true }, async () => {
      await Promise.resolve();
      expect(l[1]!.validada).toBe(true);
    });
    expect(l[1]!.validada).toBe(false);
  });

  it('restaura também quando fn lança (síncrona ou assíncrona)', async () => {
    const l = lista();
    await expect(
      comItem(l, 'a', { validada: true }, () => {
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');
    expect(l).toEqual(lista());
    await expect(
      comItem(l, 'a', { versao: 9 }, async () => {
        await Promise.resolve();
        throw new Error('falhou de novo');
      }),
    ).rejects.toThrow('falhou de novo');
    expect(l).toEqual(lista());
  });

  it('acha pelo `codigo` quando o item não tem `id` (FATORES_INJURIA, T9)', async () => {
    const l = [
      { codigo: 'x', validada: false },
      { codigo: 'y', validada: false },
    ];
    await comItem(l, 'y', { validada: true }, () => {
      expect(l).toEqual([
        { codigo: 'x', validada: false },
        { codigo: 'y', validada: true },
      ]);
    });
    expect(l[1]!.validada).toBe(false);
  });

  it('item inexistente lança, sem chamar fn', async () => {
    let chamou = false;
    await expect(
      comItem(lista(), 'zzz', { validada: true }, () => {
        chamou = true;
      }),
    ).rejects.toThrow(/zzz/);
    expect(chamou).toBe(false);
  });
});
