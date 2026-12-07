import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { PatientRow } from '@/db/schema';
import type { PainelAutorizacao } from '@/modules/ia/autorizacao';
import { MSG_AUTORIZACAO } from '@/modules/ia/constantes';

vi.mock('./actions', () => ({ enviarPedidoIaAction: vi.fn(), retiradaIaAction: vi.fn() }));
vi.mock('./pedido-ia-form', () => ({ PedidoIaForm: () => '[PedidoIaForm]' }));
const { UsoDeIa } = await import('./uso-ia');

/** Plano 21B (US-645, RN-656): a seção "Uso de IA" com a 1.1 vigente diante da 1.2 oferecida. */
const paciente = { id: 'p1', status: 'ativo', anonimizadoEm: null, email: 'a@ex.com', userId: null } as unknown as PatientRow;
const painel = (faltamUsos: string[]): PainelAutorizacao => ({
  situacao: { tipo: 'vigente', id: 'a1', em: new Date('2026-10-09T15:00:00Z'), canal: 'link', versao: '1.1', destino: 'teste', usos: ['leitura_laudos', 'resumo_historico', 'rascunho_plano'], faltamUsos: faltamUsos as never },
  eventos: [],
  pedidoAbertoAte: null,
  alertaEmailTrocado: false,
  codigoDeReferencia: 'X',
  temRegistro: true,
});
const html = (p: PainelAutorizacao) => renderToStaticMarkup(createElement(UsoDeIa, { paciente, painel: p, podePedir: true, motivoSemPedido: null, texto: null, fuso: 'America/Sao_Paulo', aviso: null }));

describe('UsoDeIa (Plano 21B)', () => {
  it('sem uso a mais (liberada false): a frase de hoje, sem os dois pedidos', () => {
    const h = html(painel([]));
    expect(h).toContain('Autorizou em 09/10/2026 (');
    expect(h).not.toContain('não inclui a leitura do relatório da balança');
    expect(h).not.toContain('[PedidoIaForm]');
  });

  it('com faltamUsos: autorizouSemUsoBia e os dois pedidos (e-mail e termo em papel) continuam oferecidos; a retirada segue', () => {
    const h = html(painel(['leitura_bioimpedancia']));
    expect(h).toContain('Esta versão vale para a leitura de exames, o resumo e o rascunho; não inclui a leitura do relatório da balança.');
    expect(h).toContain('[PedidoIaForm]');
    expect(h).toContain(MSG_AUTORIZACAO.registrarPapel);
    expect(h).toContain(MSG_AUTORIZACAO.registrarRetirada);
  });
});
