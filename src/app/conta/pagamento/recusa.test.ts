import { describe, expect, it } from 'vitest';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { codigoDaRecusa, recusaDoCodigo } from './recusa';

/** (integração, Task 8) a recusa do cancelar/desfazer volta à página por um código fixo na URL, nunca pelo texto. */
describe('recusa do cancelar e do desfazer', () => {
  it('cada recusa do módulo tem um código, e o código volta à mesma frase', () => {
    for (const erro of [M.soANutricionista, M.cancelarSoNaAtiva, M.semCancelamento, M.desfazerForaDoPrazo, M.tenteDeNovo]) {
      const c = codigoDaRecusa(erro);
      expect(c).toMatch(/^[a-z-]+$/);
      expect(recusaDoCodigo(c)).toBe(erro);
    }
  });
  it('código estranho, lista ou nada: sem frase; frase fora da lista: código genérico do "tente de novo"', () => {
    expect(recusaDoCodigo('<script>')).toBeNull();
    expect(recusaDoCodigo(['so-nutri'])).toBeNull();
    expect(recusaDoCodigo(undefined)).toBeNull();
    expect(recusaDoCodigo('constructor')).toBeNull();
    expect(recusaDoCodigo(codigoDaRecusa('outra frase qualquer'))).toBe(M.tenteDeNovo);
  });
});
