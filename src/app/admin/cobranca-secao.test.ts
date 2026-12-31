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
const CONFIG = { ligadaEm: null, bloqueioLigado: false, nfServicoId: null, nfServicoCodigo: null, nfServicoNome: null, nfAliquotaIss: null, nfDescricao: null, consultoriosDeTeste: [] as string[] };
const CONTAS = [{ id: 'c-1', nome: 'Consultório Ana' }, { id: 'c-2', nome: 'Consultório Bia' }];
type Props = Parameters<typeof CobrancaSecao>[0];
const base = { previa: PREVIA, pagamentoDisponivel: true, asaasAmbiente: 'producao' as const, contasDeTeste: CONTAS, hoje: new Date('2027-03-10T15:00:00Z'), acao, acaoBloqueio: acao, acaoNota: acao, acaoConsultorios: acao };
const html = (p: Partial<Props>) => renderToStaticMarkup(createElement(CobrancaSecao, { ...base, config: CONFIG, ...p }));
const LIGADA = new Date('2027-03-10T02:30:00Z'); // 09/03 em Brasília: o 7º dia é 16/03

describe('CobrancaSecao (E2-08)', () => {
  it('desligada e sem o pagamento: o texto, as quatro listas com os nomes e a frase no lugar do botão', () => {
    const h = html({ pagamentoDisponivel: false });
    expect(h).toContain('A cobrança está desligada. Nenhuma conta é cobrada nem avisada.');
    for (const c of ['Consultório Ana', 'Consultório Bia', 'Consultório Debby', 'Consultório Novo', 'Consultório Parado']) expect(h).toContain(c);
    expect(h).toContain('A cobrança poderá ser ligada quando o pagamento pelo NutriDeby estiver disponível.');
    expect(h).not.toContain('Ligar a cobrança');
  });

  it('desligada e com o pagamento: o botão "Ligar a cobrança" com a confirmação de quantos entram e quantos ficam de fora', () => {
    const h = html({});
    expect(h).toContain('Ligar a cobrança');
    expect(h).toContain('data-mensagem="2 consultórios entram hoje no teste de 30 dias. 1 isentos ficam de fora. Isso não pode ser desfeito por esta tela."');
    expect(h).not.toContain('poderá ser ligada');
  });

  it('ligada, antes do 7º dia: a data, o bloqueio desligado e quando poderá ligar, sem o botão do bloqueio', () => {
    const h = html({ config: { ...CONFIG, ligadaEm: LIGADA }, hoje: new Date('2027-03-15T15:00:00Z') });
    expect(h).toContain('Cobrança ligada em 09/03/2027. Bloqueio automático: desligado (o motor só avisa).');
    expect(h).toContain('O bloqueio automático poderá ser ligado a partir de 16/03/2027.');
    expect(h).not.toContain('Ligar o bloqueio automático');
    expect(h).not.toContain('Ligar a cobrança');
    expect(h).not.toContain('Consultório Ana');
  });
});

describe('CobrancaSecao (E3-09a)', () => {
  it('o ambiente do Asaas: sandbox, produção ou não configurado', () => {
    expect(html({ asaasAmbiente: 'sandbox' })).toContain('Asaas: ambiente de testes (sandbox)');
    expect(html({ asaasAmbiente: 'producao' })).toContain('Asaas: produção');
    expect(html({ asaasAmbiente: null })).toContain('Asaas: não configurado');
  });

  it('a partir do 7º dia com o bloqueio desligado: o botão "Ligar o bloqueio automático" com a confirmação', () => {
    const h = html({ config: { ...CONFIG, ligadaEm: LIGADA }, hoje: new Date('2027-03-16T15:00:00Z') });
    expect(h).toContain('Ligar o bloqueio automático');
    expect(h).toContain('data-mensagem="A partir de amanhã às 08:00, contas com o teste vencido ou com 7 dias de atraso passam a só exportar os dados."');
    expect(h).not.toContain('poderá ser ligado');
  });

  it('com o bloqueio ligado: "ligado desde" e o botão "Desligar o bloqueio automático"', () => {
    const h = html({ config: { ...CONFIG, ligadaEm: LIGADA, bloqueioLigado: true }, bloqueioDesde: new Date('2027-03-16T15:00:00Z'), hoje: new Date('2027-03-20T15:00:00Z') });
    expect(h).toContain('Bloqueio automático: ligado desde 16/03/2027.');
    expect(h).toContain('Desligar o bloqueio automático');
    expect(h).not.toContain('Ligar o bloqueio automático');
  });

  it('o formulário "Nota fiscal" com os cinco campos e os valores gravados', () => {
    const h = html({ config: { ...CONFIG, nfServicoId: 'svc_1', nfServicoCodigo: '1.05', nfServicoNome: 'Licença', nfAliquotaIss: 2.5, nfDescricao: 'Assinatura' } });
    for (const t of ['Nota fiscal', 'Código do serviço no Asaas', 'Código do serviço municipal', 'Nome do serviço', 'Alíquota do ISS (%)', 'Descrição na nota']) expect(h).toContain(t);
    expect(h).toContain('value="svc_1"');
    expect(h).toContain('value="2,5"');
    expect(h).toContain('>Assinatura</textarea>');
  });

  it('o sandbox: os consultórios de teste em caixas de seleção, os da lista marcados; fora do sandbox, nada', () => {
    const h = html({ asaasAmbiente: 'sandbox', config: { ...CONFIG, consultoriosDeTeste: ['c-2'] } });
    expect(h).toContain('Consultórios de teste do sandbox');
    expect(h).toContain('Só estes consultórios veem a tela de pagamento enquanto o Asaas estiver no ambiente de testes.');
    expect(h).toMatch(/name="consultorio" value="c-1"\/>/);
    expect(h).toMatch(/name="consultorio" checked="" value="c-2"\/>/);
    expect(html({ asaasAmbiente: 'producao' })).not.toContain('Consultórios de teste do sandbox');
  });
});
