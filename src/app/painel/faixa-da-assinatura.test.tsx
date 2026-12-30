import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FaixaDaAssinatura } from './faixa-da-assinatura';

const agora = new Date('2027-01-27T15:00:00Z'); // dia 22 do teste que começou em 05/01 (Brasília)
const tenant = { assinaturaEstado: 'teste', assinaturaEstadoEm: new Date('2027-01-06T02:30:00Z'), assinaturaPeriodoFim: null as string | null };
const html = (papel: string, t = tenant) => renderToStaticMarkup(<FaixaDaAssinatura papel={papel} tenant={t} agora={agora} />);

describe('FaixaDaAssinatura (E2-03)', () => {
  it('a nutricionista vê a faixa com role="status"', () => {
    const h = html('nutri');
    expect(h).toContain('role="status"');
    expect(h).toContain('Faltam 8 dias do teste do NutriDeby.');
    expect(h).toContain('bg-aviso-fundo');
  });
  it('a recepção não vê', () => expect(html('recepcao')).toBe(''));
  it('sem aviso a pagar, nada aparece', () => expect(html('nutri', { ...tenant, assinaturaEstado: 'ativa' })).toBe(''));
  it('atraso usa o tom de alerta', () => {
    expect(html('nutri', { ...tenant, assinaturaEstado: 'em_atraso', assinaturaPeriodoFim: '2027-01-25' })).toContain('bg-erro-fundo');
  });
});
