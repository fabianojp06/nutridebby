import { describe, expect, it } from 'vitest';
import { cpfDeTeste, hostDoBanco, manhaDeBrasilia, recusaDoAmbiente } from '../scripts/cobranca-sandbox';

const OK = { DATABASE_URL: 'postgres://u:s@127.0.0.1:54329/nutri', ASAAS_AMBIENTE: 'sandbox', ASAAS_API_KEY: '$aact_hmlg_chave-so-de-teste', ASAAS_WEBHOOK_TOKEN: 'token-so-de-teste-com-32-caracteres!' };

describe('cobranca-sandbox: as recusas do ambiente', () => {
  it('aceita o banco local com o sandbox e a chave', () => {
    expect(recusaDoAmbiente(OK)).toBeNull();
    expect(recusaDoAmbiente({ ...OK, DATABASE_URL: 'postgres://u:s@localhost:5432/nutri' })).toBeNull();
  });

  it('recusa o banco fora de 127.0.0.1 e localhost, ou ilegível, ou ausente', () => {
    for (const url of ['postgres://u:s@db.exemplo.com:5432/nutri', 'postgres://u:s@10.0.0.5:5432/nutri', 'isto não é uma URL', undefined]) {
      expect(recusaDoAmbiente({ ...OK, DATABASE_URL: url })).toMatch(/DATABASE_URL/);
    }
  });

  it('recusa ASAAS_AMBIENTE diferente de sandbox', () => {
    for (const a of ['producao', 'Sandbox', '', undefined]) expect(recusaDoAmbiente({ ...OK, ASAAS_AMBIENTE: a })).toMatch(/ASAAS_AMBIENTE/);
  });

  it('recusa sem o token do webhook, antes de criar qualquer coisa no sandbox (a parte 1 passa o pagamento pelo webhook local)', () => {
    expect(recusaDoAmbiente({ ...OK, ASAAS_WEBHOOK_TOKEN: undefined })).toMatch(/ASAAS_WEBHOOK_TOKEN/);
  });

  it('recusa a chave que não é do sandbox ($aact_hmlg_) e o token do webhook com menos de 32 caracteres (o app recusaria)', () => {
    expect(recusaDoAmbiente({ ...OK, ASAAS_API_KEY: '$aact_prod_outra' })).toMatch(/ASAAS_API_KEY/);
    expect(recusaDoAmbiente({ ...OK, ASAAS_WEBHOOK_TOKEN: 'curto-demais-18chr' })).toMatch(/32/);
    expect(recusaDoAmbiente({ ...OK, ASAAS_WEBHOOK_TOKEN: 'curto-demais-18chr' })).not.toContain('curto');
  });

  it('recusa sem a chave, com o simulador (ASAAS_BASE_TESTE) e em produção', () => {
    expect(recusaDoAmbiente({ ...OK, ASAAS_API_KEY: undefined })).toMatch(/ASAAS_API_KEY/);
    expect(recusaDoAmbiente({ ...OK, ASAAS_BASE_TESTE: 'http://127.0.0.1:4598/v3' })).toMatch(/ASAAS_BASE_TESTE/);
    expect(recusaDoAmbiente({ ...OK, NODE_ENV: 'production' })).toMatch(/NODE_ENV/);
  });

  it('a recusa nunca repete valor do ambiente (nem a senha do banco nem a chave)', () => {
    const msgs = [recusaDoAmbiente({ ...OK, DATABASE_URL: 'postgres://u:segredo-do-banco@db.exemplo.com/nutri' }), recusaDoAmbiente({ ...OK, ASAAS_AMBIENTE: 'producao' })].join(' ');
    expect(msgs).not.toContain('segredo-do-banco');
    expect(msgs).not.toContain(OK.ASAAS_API_KEY);
  });

  it('hostDoBanco lê o host', () => {
    expect(hostDoBanco('postgres://u:s@127.0.0.1:1/x')).toBe('127.0.0.1');
    expect(hostDoBanco('lixo')).toBeNull();
  });
});

describe('cobranca-sandbox: ajudantes', () => {
  it('o CPF de teste tem 11 dígitos, dígitos verificadores certos e não é sequência repetida', async () => {
    const { cpfValido } = await import('@/modules/pacientes/cpf');
    for (let i = 0; i < 200; i++) {
      const cpf = cpfDeTeste();
      expect(cpf).toMatch(/^\d{11}$/);
      expect(new Set(cpf).size).toBeGreaterThan(1);
      expect(cpfValido(cpf)).toBe(true);
    }
  });

  it('a manhã de Brasília é 11:00 UTC', () => {
    expect(manhaDeBrasilia('2026-12-30').toISOString()).toBe('2026-12-30T11:00:00.000Z');
  });
});
