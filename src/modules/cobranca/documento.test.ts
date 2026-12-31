import { describe, expect, it } from 'vitest';
import { cnpjValido, normalizarDocumento } from './documento';

// Entrega 3 (E3-03, Decisão 6): o CPF ou CNPJ de quem paga, conferido no servidor e enviado ao Asaas (nunca guardado).
describe('normalizarDocumento', () => {
  it.each([
    ['52998224725', { tipo: 'cpf', digitos: '52998224725' }],
    ['529.982.247-25', { tipo: 'cpf', digitos: '52998224725' }],
    [' 529 982 247 25 ', { tipo: 'cpf', digitos: '52998224725' }],
    ['11222333000181', { tipo: 'cnpj', digitos: '11222333000181' }],
    ['11.222.333/0001-81', { tipo: 'cnpj', digitos: '11222333000181' }],
    ['11.444.777/0001-61', { tipo: 'cnpj', digitos: '11444777000161' }],
  ] as const)('%s é válido', (entrada, esperado) => {
    expect(normalizarDocumento(entrada)).toEqual(esperado);
  });

  it.each([
    '52998224724', // dígito errado
    '529.982.247-2',
    '11111111111', // todos iguais
    '11.222.333/0001-82',
    '00000000000000',
    '1122233300018', // 13 dígitos
    '',
    'abc.def.ghi-jk',
    '529982247250',
  ])('%s é inválido', (entrada) => {
    expect(normalizarDocumento(entrada)).toBeNull();
  });
});

describe('cnpjValido', () => {
  it('confere os dois dígitos e recusa os iguais e o tamanho errado', () => {
    expect(cnpjValido('11222333000181')).toBe(true);
    expect(cnpjValido('11444777000161')).toBe(true);
    expect(cnpjValido('11222333000180')).toBe(false);
    expect(cnpjValido('11444777000162')).toBe(false);
    expect(cnpjValido('22222222222222')).toBe(false);
    expect(cnpjValido('1122233300018')).toBe(false);
    expect(cnpjValido('11.222.333/0001-81')).toBe(false); // só dígitos
  });
});
