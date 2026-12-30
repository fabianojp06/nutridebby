import { describe, expect, it } from 'vitest';
import { ESTADOS_ASSINATURA } from '@/modules/planos/catalogo';
import { acessoDoConsultorio, EXPORTACAO_COMPLETA_PATH, PAGAMENTO_PATH, ROTAS_DO_SO_EXPORTAR } from './acesso';
import { SECURITY_PATH } from '@/lib/session-rules';

describe('acessoDoConsultorio', () => {
  const esperado = (estado: string, status: string) =>
    status === 'suspensa' || estado === 'encerrada' ? 'fechado' : estado === 'so_exportar' ? 'so_exportar' : 'aberto';
  for (const estado of ESTADOS_ASSINATURA) {
    for (const status of ['ativa', 'suspensa']) {
      it(`${estado} × ${status}`, () => {
        expect(acessoDoConsultorio({ status, assinaturaEstado: estado })).toBe(esperado(estado, status));
      });
    }
  }
  it('eliminado é fechado em qualquer estado', () => {
    expect(acessoDoConsultorio({ status: 'ativa', assinaturaEstado: 'ativa', dadosEliminadosEm: new Date() })).toBe('fechado');
    expect(acessoDoConsultorio({ status: 'ativa', assinaturaEstado: 'so_exportar', dadosEliminadosEm: new Date() })).toBe('fechado');
  });
  it('dadosEliminadosEm nulo não fecha', () => {
    expect(acessoDoConsultorio({ status: 'ativa', assinaturaEstado: 'teste', dadosEliminadosEm: null })).toBe('aberto');
  });
});

describe('rotas do só exportar', () => {
  it('a exportação fica fora do layout do painel', () => {
    expect(EXPORTACAO_COMPLETA_PATH).toBe('/conta/exportacao-completa');
    // E3-03: e a tela de pagamento, também fora do layout
    expect(PAGAMENTO_PATH).toBe('/conta/pagamento');
    expect(ROTAS_DO_SO_EXPORTAR).toEqual([EXPORTACAO_COMPLETA_PATH, '/api/painel/exportacao-completa', SECURITY_PATH, PAGAMENTO_PATH]);
  });
});
