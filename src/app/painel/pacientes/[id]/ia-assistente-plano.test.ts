import { describe, expect, it, vi } from 'vitest';
import { ASSINATURA_ISENTA } from '../../../../../test/planos';
import type { TenantRow } from '@/db/schema';

vi.mock('server-only', () => ({}));
const { avisoForaDoPlano, iaDoAssistente } = await import('./ia-assistente');

describe('iaDoAssistente e o plano (E1-03)', () => {
  const paciente = { id: 'p1', status: 'ativo', anonimizadoEm: null } as never;
  it('ativa/essencial: o link do recurso não some (leva ao convite da página), sem tocar o banco', async () => {
    const t = { plano: 'essencial', assinaturaEstado: 'ativa' } as TenantRow;
    for (const uso of ['resumo_historico', 'rascunho_plano'] as const) expect(await iaDoAssistente({} as never, t, paciente, uso)).toEqual({ podePedir: true, aviso: null });
  });
  it('os textos do convite curto', () => {
    expect(avisoForaDoPlano('ia_leitura_laudos')).toBe('Leitura de laudos com IA faz parte do plano Consultório Completo.');
    expect(avisoForaDoPlano('ia_resumo_historico')).toBe('Resumo do histórico com IA faz parte do plano Consultório.');
  });
  it('isenta segue o caminho de sempre (sem IA na plataforma: nada aparece)', async () => {
    const t = { ...ASSINATURA_ISENTA, status: 'ativo', iaLiberada: false, iaAtivadaEm: null, iaAditivoVersao: null } as unknown as TenantRow;
    expect(await iaDoAssistente({} as never, t, paciente, 'resumo_historico')).toBeNull();
  });
});
