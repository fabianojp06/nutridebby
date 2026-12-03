import { describe, expect, it } from 'vitest';
import { RISCO_DO_TEXTO_FIXO } from './constantes';
import { CODIGOS_DO_SOCORRO, codigoDoSocorro, cookieDoSocorro, cookieDoSocorroApagado } from './socorro-flash';

// CH-D84 (/code-review do PR 3, CR-1): o cookie flash do socorro da recusa sem JS — só o código da lista fechada.
describe('CH-D84: socorro-flash', () => {
  it('a lista fechada é a dos textos fixos do risco (RISCO_DO_TEXTO_FIXO)', () => {
    expect([...CODIGOS_DO_SOCORRO].sort()).toEqual(Object.keys(RISCO_DO_TEXTO_FIXO).sort());
  });

  it('codigoDoSocorro: só um código da lista; o resto (protótipo, grupo do risco, vazio, nulo) vira null', () => {
    for (const c of CODIGOS_DO_SOCORRO) expect(codigoDoSocorro(c)).toBe(c);
    for (const v of ['outro', 'toString', '__proto__', 'constructor', 'emergencia', 'sintoma_agudo ', '', null, undefined, 1]) expect(codigoDoSocorro(v), String(v)).toBeNull();
  });

  it('o cookie: Path da conversa, 60 s, HttpOnly, SameSite=Strict; Secure só com https; o apagado, Max-Age=0 com os mesmos atributos', () => {
    expect(cookieDoSocorro('sintoma_agudo', false)).toBe('nd-socorro=sintoma_agudo; Path=/p/mensagens; Max-Age=60; HttpOnly; SameSite=Strict');
    expect(cookieDoSocorro('risco_emergencia', true)).toBe('nd-socorro=risco_emergencia; Path=/p/mensagens; Max-Age=60; HttpOnly; SameSite=Strict; Secure');
    expect(cookieDoSocorroApagado(true)).toBe('nd-socorro=; Path=/p/mensagens; Max-Age=0; HttpOnly; SameSite=Strict; Secure');
  });
});
