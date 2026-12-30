import { describe, expect, it } from 'vitest';
import { ultimoDiaDoTeste, textoDaFaixa } from './textos';

/** E2-03: a faixa do painel. O teste começa em 05/01/2027 às 23:30 de Brasília (02:30 UTC de 06/01): dia 0 = 2027-01-05. */
const ESTADO_EM = new Date('2027-01-06T02:30:00Z');
const teste = { assinaturaEstado: 'teste', assinaturaEstadoEm: ESTADO_EM, assinaturaPeriodoFim: null };
const noDia = (n: number) => {
  const d = new Date(Date.UTC(2027, 0, 5 + n));
  return d.toISOString().slice(0, 10);
};

describe('textoDaFaixa (E2-03)', () => {
  it('teste: nula no dia 19', () => expect(textoDaFaixa(teste, noDia(19))).toBeNull());
  it('teste: dia 20 e dia 29 avisam quantos dias faltam', () => {
    expect(textoDaFaixa(teste, noDia(20))).toEqual({ texto: 'Faltam 10 dias do teste do NutriDeby. Veja o plano em Configurações › Plano e cobrança.', tom: 'aviso' });
    expect(textoDaFaixa(teste, noDia(29))?.texto).toBe('Falta 1 dia do teste do NutriDeby. Veja o plano em Configurações › Plano e cobrança.');
  });
  it('teste: dia 30 é o último dia (alerta)', () => {
    expect(textoDaFaixa(teste, noDia(30))).toEqual({ texto: 'Hoje é o último dia do teste do NutriDeby. Veja o plano em Configurações › Plano e cobrança.', tom: 'alerta' });
  });
  it('teste: dia 35, segurado pelo modo só avisa', () => {
    expect(textoDaFaixa(teste, noDia(35))).toEqual({ texto: 'O teste do NutriDeby terminou. Fale com o suporte para escolher um plano.', tom: 'alerta' });
  });
  it('atraso: regularize até o vencimento + 7 dias', () => {
    const r = textoDaFaixa({ assinaturaEstado: 'em_atraso', assinaturaEstadoEm: ESTADO_EM, assinaturaPeriodoFim: '2027-03-10' }, '2027-03-12');
    expect(r).toEqual({ texto: 'O pagamento do NutriDeby está em atraso. Para não perder o acesso, regularize até 17/03/2027.', tom: 'alerta' });
  });
  it('(E2-09) atraso: no último dia ainda "regularize até"; depois do prazo (segurada pelo modo só avisa), "terminou"', () => {
    const atraso = { assinaturaEstado: 'em_atraso', assinaturaEstadoEm: ESTADO_EM, assinaturaPeriodoFim: '2027-03-10' };
    expect(textoDaFaixa(atraso, '2027-03-17')?.texto).toBe('O pagamento do NutriDeby está em atraso. Para não perder o acesso, regularize até 17/03/2027.');
    expect(textoDaFaixa(atraso, '2027-03-25')).toEqual({
      texto: 'O prazo para regularizar o pagamento do NutriDeby terminou em 17/03/2027. Fale com o suporte para regularizar.',
      tom: 'alerta',
    });
  });
  it('nula em isenta, ativa, pausada e so_exportar', () => {
    for (const assinaturaEstado of ['isenta', 'ativa', 'pausada', 'so_exportar']) {
      expect(textoDaFaixa({ ...teste, assinaturaEstado }, noDia(25))).toBeNull();
    }
  });
  it('o último dia do teste é o dia 30 em Brasília', () => expect(ultimoDiaDoTeste(ESTADO_EM)).toBe('2027-02-04'));
});
