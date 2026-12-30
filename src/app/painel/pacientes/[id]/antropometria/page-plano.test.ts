import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ASSINATURA_ISENTA } from '../../../../../../test/planos';

// Planos e Cobrança (E1-03/E1-05): a leitura do relatório da balança fora do plano vira o aviso do convite; o relatório pendente segue.
const atual = vi.hoisted(() => ({ assinatura: {} as Record<string, unknown>, estadoBia: { tipo: 'envio', avisoDaCota: null } as { tipo: string; avisoDaCota?: null } }));
vi.mock('server-only', () => ({}));
vi.mock('../prontuario', () => ({ carregarProntuario: async () => ({ ctx: {}, tenant: { fuso: 'America/Sao_Paulo', ...atual.assinatura }, paciente: { id: 'p1', nome: 'Ana', status: 'ativo', sexo: null, dataNascimento: null } }) }));
vi.mock('@/modules/ia/bioimpedancia/estado-servidor', () => ({ estadoDaLeituraBia: async () => atual.estadoBia }));
vi.mock('@/modules/pacientes/antropometria', () => ({ avaliacoesComArquivos: async () => ({ avaliacoes: [], arquivos: new Map() }) }));
vi.mock('./actions', () => ({ registrarAntropometriaAction: vi.fn(), excluirAntropometriaAction: vi.fn() }));
vi.mock('./antropometria-form', () => ({ AntropometriaForm: ({ leituraBia }: { leituraBia?: { estado: unknown } }) => `[Form ${JSON.stringify(leituraBia?.estado ?? null)}]` }));
vi.mock('@/env', () => ({ getEnv: () => ({}) }));
vi.mock('@/modules/ia/modo', () => ({ configIA: () => ({}) }));
const { default: AntropometriaPage } = await import('./page');

const html = async () => renderToStaticMarkup((await AntropometriaPage({ params: Promise.resolve({ id: 'p1' }), searchParams: Promise.resolve({}) } as never)) as ReactElement);

describe('antropometria: leitura do relatório da balança e o plano', () => {
  beforeEach(() => {
    atual.assinatura = { ...ASSINATURA_ISENTA };
    atual.estadoBia = { tipo: 'envio', avisoDaCota: null };
  });
  it('ativa/essencial e ativa/consultorio: o envio vira o aviso "faz parte do plano Consultório Completo"', async () => {
    for (const plano of ['essencial', 'consultorio']) {
      atual.assinatura = { plano, assinaturaEstado: 'ativa' };
      const h = await html();
      expect(h).toContain('faz parte do plano Consultório Completo.');
      expect(h).not.toContain('envio');
    }
  });
  it('ativa/completo e isenta: o envio segue como está', async () => {
    for (const a of [{ plano: 'completo', assinaturaEstado: 'ativa' }, { ...ASSINATURA_ISENTA }]) {
      atual.assinatura = a;
      expect(await html()).toContain('&quot;tipo&quot;:&quot;envio&quot;');
    }
  });
  it('relatório já pendente continua visível fora do plano (trabalho aceito termina)', async () => {
    atual.assinatura = { plano: 'essencial', assinaturaEstado: 'ativa' };
    atual.estadoBia = { tipo: 'pendente' };
    expect(await html()).toContain('&quot;tipo&quot;:&quot;pendente&quot;');
  });
});
