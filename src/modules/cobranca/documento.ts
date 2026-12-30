/**
 * Entrega 3 (E3-03, Decisão 6): o CPF ou CNPJ de quem paga o NutriDeby. Conferido aqui, no servidor, e enviado só ao Asaas
 * na criação do cliente: nunca é guardado, logado nem repetido numa mensagem (regra 3 do CLAUDE.md).
 */
import { cpfValido } from '@/modules/pacientes/cpf';

const PESOS_1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const PESOS_2 = [6, ...PESOS_1];

function digito(base: string, pesos: readonly number[]): number {
  let soma = 0;
  for (let i = 0; i < base.length; i++) soma += Number(base[i]) * pesos[i];
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** Os 14 dígitos já normalizados, com os dois verificadores certos; 14 dígitos iguais são inválidos. */
export function cnpjValido(digitos: string): boolean {
  if (!/^[0-9]{14}$/.test(digitos) || /^(\d)\1{13}$/.test(digitos)) return false;
  return digito(digitos.slice(0, 12), PESOS_1) === Number(digitos[12]) && digito(digitos.slice(0, 13), PESOS_2) === Number(digitos[13]);
}

/** Tira pontos, traço, barra e espaços; 11 dígitos válidos → CPF, 14 válidos → CNPJ; qualquer outra coisa → `null`. */
export function normalizarDocumento(s: string): { tipo: 'cpf' | 'cnpj'; digitos: string } | null {
  const d = s.replace(/[.\-/\s]/g, '');
  if (/^[0-9]{11}$/.test(d)) return cpfValido(d) ? { tipo: 'cpf', digitos: d } : null;
  if (/^[0-9]{14}$/.test(d)) return cnpjValido(d) ? { tipo: 'cnpj', digitos: d } : null;
  return null;
}
