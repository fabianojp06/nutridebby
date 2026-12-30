import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/confirmar-botao', () => ({
  ConfirmarBotao: ({ children, mensagem }: { children: ReactElement; mensagem: string }) => createElement('button', { 'data-mensagem': mensagem }, children),
}));
const { CobrancaSecao } = await import('./cobranca-secao');

// E2-08: a seção "Cobrança" do /admin — desligada (a prévia e, sem o pagamento, a frase no lugar do botão) e ligada
const PREVIA = {
  entramEmTeste: [{ id: '1', nome: 'Consultório Ana' }, { id: '2', nome: 'Consultório Bia' }],
  isentasPelaAdmin: [{ id: '3', nome: 'Consultório Debby' }],
  semConviteAceito: [{ id: '4', nome: 'Consultório Novo' }],
  suspensas: [{ id: '5', nome: 'Consultório Parado' }],
};
const acao = async () => undefined;
type Props = Parameters<typeof CobrancaSecao>[0];
const html = (p: Props) => renderToStaticMarkup(createElement(CobrancaSecao, p));

describe('CobrancaSecao (E2-08)', () => {
  it('desligada e sem o pagamento: o texto, as quatro listas com os nomes e a frase no lugar do botão', () => {
    const h = html({ ligadaEm: null, previa: PREVIA, pagamentoDisponivel: false, acao });
    expect(h).toContain('A cobrança está desligada. Nenhuma conta é cobrada nem avisada.');
    for (const c of ['Consultório Ana', 'Consultório Bia', 'Consultório Debby', 'Consultório Novo', 'Consultório Parado']) expect(h).toContain(c);
    expect(h).toContain('A cobrança poderá ser ligada quando o pagamento pelo NutriDeby estiver disponível.');
    expect(h).not.toContain('Ligar a cobrança');
    expect(h).not.toContain('<form');
  });

  it('desligada e com o pagamento: o botão "Ligar a cobrança" com a confirmação de quantos entram e quantos ficam de fora', () => {
    const h = html({ ligadaEm: null, previa: PREVIA, pagamentoDisponivel: true, acao });
    expect(h).toContain('Ligar a cobrança');
    expect(h).toContain('data-mensagem="2 consultórios entram hoje no teste de 30 dias. 1 isentos ficam de fora. Isso não pode ser desfeito por esta tela."');
    expect(h).not.toContain('poderá ser ligada');
  });

  it('ligada: a data em Brasília e o bloqueio desligado, sem prévia nem botão', () => {
    const h = html({ ligadaEm: new Date('2027-03-10T02:30:00Z'), previa: PREVIA, pagamentoDisponivel: true, acao });
    expect(h).toContain('Cobrança ligada em 09/03/2027. Bloqueio automático: desligado (o motor só avisa).');
    expect(h).not.toContain('Ligar a cobrança');
    expect(h).not.toContain('Consultório Ana');
  });
});
