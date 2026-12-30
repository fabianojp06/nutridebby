import { describe, expect, it } from 'vitest';
import { podeIrPara, STATUS_DA_COBRANCA, statusDoAsaas, statusLocal } from './status';

describe('STATUS_DA_COBRANCA', () => {
  it('os 8 da Task 1', () => {
    expect(STATUS_DA_COBRANCA).toEqual(['criando', 'agendada', 'pendente', 'vencida', 'paga', 'cancelada', 'estornada', 'falhou']);
  });
});

describe('statusDoAsaas', () => {
  it.each([
    ['CONFIRMED', 'paga'], ['RECEIVED', 'paga'], ['RECEIVED_IN_CASH', 'paga'], ['OVERDUE', 'vencida'], ['REFUNDED', 'estornada'],
    ['PENDING', 'pendente'], ['AWAITING_RISK_ANALYSIS', 'pendente'], ['REFUND_REQUESTED', null], ['CHARGEBACK_REQUESTED', null], ['QUALQUER', null],
  ] as const)('%s → %s', (status, esperado) => {
    expect(statusDoAsaas({ status, excluida: false })).toBe(esperado);
  });
  it('excluída → cancelada', () => {
    expect(statusDoAsaas({ status: 'PENDING', excluida: true })).toBe('cancelada');
    expect(statusDoAsaas({ status: 'OVERDUE', excluida: true })).toBe('cancelada');
  });
  it('paga ou estornada vale mais que a exclusão (nunca bloquear quem pagou)', () => {
    expect(statusDoAsaas({ status: 'RECEIVED', excluida: true })).toBe('paga');
    expect(statusDoAsaas({ status: 'REFUNDED', excluida: true })).toBe('estornada');
  });
});

describe('statusLocal (rev. 1, Decisão 26)', () => {
  const assinatura = (vencimento: string) => ({ status: 'PENDING', excluida: false, vencimento, assinaturaId: 'sub_1' });
  it('PENDING de assinatura além do período pago → agendada', () => {
    expect(statusLocal(assinatura('2027-03-10'), { periodoFim: '2027-02-10', hoje: '2027-01-29' })).toBe('agendada');
  });
  it('dentro do período e nos 10 dias antes → pendente', () => {
    expect(statusLocal(assinatura('2027-03-10'), { periodoFim: '2027-03-10', hoje: '2027-02-28' })).toBe('pendente');
  });
  it('dentro do período mas a mais de 10 dias → agendada', () => {
    expect(statusLocal(assinatura('2027-03-10'), { periodoFim: '2027-03-10', hoje: '2027-02-20' })).toBe('agendada');
  });
  it('PENDING de PIX → pendente', () => {
    expect(statusLocal({ status: 'PENDING', excluida: false, vencimento: '2027-03-10', assinaturaId: null }, { periodoFim: '2027-02-10', hoje: '2027-01-29' })).toBe('pendente');
  });
  it('outros status da assinatura não mudam', () => {
    expect(statusLocal({ ...assinatura('2027-03-10'), status: 'CONFIRMED' }, { periodoFim: '2027-02-10', hoje: '2027-01-29' })).toBe('paga');
    expect(statusLocal({ ...assinatura('2027-03-10'), status: 'X' }, { periodoFim: '2027-02-10', hoje: '2027-01-29' })).toBeNull();
  });
});

describe('podeIrPara (Decisão 9)', () => {
  it.each([
    ['paga', 'vencida', false], ['paga', 'estornada', true], ['cancelada', 'paga', true], ['pendente', 'criando', false],
    ['estornada', 'paga', false], ['pendente', 'agendada', false], ['agendada', 'paga', true], ['agendada', 'pendente', true],
    ['criando', 'pendente', true], ['pendente', 'vencida', true], ['vencida', 'paga', true], ['pendente', 'pendente', false],
    ['pendente', 'cancelada', true], ['vencida', 'cancelada', true], ['paga', 'cancelada', false], ['cancelada', 'estornada', false],
    ['falhou', 'paga', true], ['falhou', 'pendente', false], ['criando', 'falhou', true], ['estornada', 'cancelada', false],
  ] as const)('%s → %s: %s', (atual, novo, esperado) => {
    expect(podeIrPara(atual, novo)).toBe(esperado);
  });
});
