import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// tempo constante: a conferência do MAC passa por timingSafeEqual (espiado, com a implementação real)
const espiao = vi.hoisted(() => ({ chamadas: 0 }));
vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return {
    ...real,
    timingSafeEqual: (a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => {
      espiao.chamadas++;
      return real.timingSafeEqual(a, b);
    },
  };
});
const { assinarLink, lerLink, macDoLinkConfere, urlDoLinkQuestionario } = await import('./link-token');

/** Plano 27, Tarefa 3 (RN-527): o token do link do questionário — forma canônica, MAC com o e-mail atual, tempo constante. */
const ids = { tenantId: randomUUID(), patientId: randomUUID(), envioId: randomUUID() };
const emitidoEm = new Date('2026-11-20T12:34:56.789Z');
const token = (email = 'Ana@Ex.com') => assinarLink({ ...ids, email, emitidoEm });
const trocarUm = (t: string, i: number) => t.slice(0, i) + (t[i] === 'A' ? 'B' : 'A') + t.slice(i + 1);
const valido = (t: string, email: string) => {
  const l = lerLink(t);
  return l !== null && macDoLinkConfere(l, email);
};

describe('link do questionário (RN-527)', () => {
  it('forma canônica: 92 caracteres base64url; devolve tenant, paciente, envio e a emissão em segundos', () => {
    const t = token();
    expect(t).toMatch(/^[A-Za-z0-9_-]{92}$/);
    const l = lerLink(t)!;
    expect(l).toMatchObject({ ...ids, emitidoEmS: Math.floor(emitidoEm.getTime() / 1000) });
    expect(l.mac).toHaveLength(16); // 128 bits
    expect(Object.keys(l).sort()).toEqual(['emitidoEmS', 'envioId', 'mac', 'patientId', 'tenantId']);
  });

  it('confere só com o e-mail atual (maiúsculas e espaços não importam); outro e-mail, vazio ou nulo → inválido', () => {
    const t = token();
    expect(valido(t, ' ana@ex.com ')).toBe(true);
    expect(valido(t, 'ANA@EX.COM')).toBe(true);
    expect(valido(t, 'outra@ex.com')).toBe(false);
    expect(valido(t, '')).toBe(false);
    expect(macDoLinkConfere(lerLink(t)!, null)).toBe(false);
    // o token de outro e-mail não confere com o e-mail atual
    expect(valido(token('outra@ex.com'), 'ana@ex.com')).toBe(false);
  });

  it('MAC errado, corpo adulterado (ids, emissão) → inválido', () => {
    const t = token();
    for (const i of [2, 25, 47, 66, 70, 80, 91]) expect(valido(trocarUm(t, i), 'ana@ex.com'), String(i)).toBe(false);
    // os ids trocados por outros válidos (o MAC não bate)
    const l = lerLink(t)!;
    expect(macDoLinkConfere({ ...l, envioId: randomUUID() }, 'ana@ex.com')).toBe(false);
    expect(macDoLinkConfere({ ...l, emitidoEmS: l.emitidoEmS + 1 }, 'ana@ex.com')).toBe(false);
    expect(macDoLinkConfere({ ...l, mac: Buffer.alloc(15) }, 'ana@ex.com')).toBe(false);
  });

  it('versão desconhecida → null', () => {
    const b = Buffer.from(token(), 'base64url');
    for (const v of [0, 2, 255]) {
      b.writeUInt8(v, 0);
      expect(lerLink(b.toString('base64url')), String(v)).toBeNull();
    }
  });

  it('não canônico (base64 padrão, preenchimento, espaços, tamanho errado, outro tipo) → null', () => {
    const t = token();
    // determinístico (o token sorteado pode não ter - nem _, e então o base64 padrão sairia igual a ele): bytes 0xfb dão
    // "-" e "_" no base64url e "+" e "/" no padrão; a forma é válida (versão 1, 69 bytes), só o MAC não confere
    const comSimbolos = Buffer.alloc(69, 0xfb);
    comSimbolos.writeUInt8(1, 0);
    const canonico = comSimbolos.toString('base64url');
    expect(canonico).toMatch(/-/);
    expect(canonico).toMatch(/_/);
    expect(lerLink(canonico)).not.toBeNull();
    const padrao = comSimbolos.toString('base64');
    expect(padrao).not.toBe(canonico);
    for (const lixo of [
      padrao, // + e / no lugar de - e _, com o mesmo conteúdo
      `${t}=`,
      `${t.slice(0, 91)}=`,
      ` ${t}`,
      `${t} `,
      t.slice(1),
      `${t}A`,
      '',
      'x'.repeat(91),
      t.replace(/^./, '+'),
      t.replace(/^./, '/'),
    ])
      expect(lerLink(lixo), JSON.stringify(lixo)).toBeNull();
    for (const outro of [undefined, null, 123, {}]) expect(lerLink(outro as unknown as string)).toBeNull();
  });

  it('tempo constante: a conferência usa timingSafeEqual (e nenhuma comparação de Buffer por igualdade no fonte)', () => {
    const t = token();
    const antes = espiao.chamadas;
    valido(t, 'ana@ex.com');
    valido(trocarUm(t, 80), 'ana@ex.com');
    expect(espiao.chamadas).toBe(antes + 2);
    const fonte = readFileSync(path.resolve('src/modules/questionarios/link-token.ts'), 'utf8');
    expect(fonte).not.toMatch(/\.equals\(|\.compare\(/);
  });

  it('chave própria: o mesmo corpo assinado por outro propósito não vira link do questionário (o MAC depende da chave derivada)', () => {
    // dois envios diferentes do mesmo paciente: tokens diferentes, cada um só confere com o seu envio
    const a = assinarLink({ ...ids, email: 'ana@ex.com', emitidoEm });
    const b = assinarLink({ ...ids, envioId: randomUUID(), email: 'ana@ex.com', emitidoEm });
    expect(a).not.toBe(b);
    const la = lerLink(a)!;
    expect(macDoLinkConfere({ ...la, mac: lerLink(b)!.mac }, 'ana@ex.com')).toBe(false);
    const fonte = readFileSync(path.resolve('src/modules/questionarios/link-token.ts'), 'utf8');
    expect(fonte).toContain("'nutridebby:link-questionario:v1'");
  });

  it('a URL do link fica fora do /p', () => {
    expect(urlDoLinkQuestionario('https://nutri.exemplo.com/', 'abc')).toBe('https://nutri.exemplo.com/questionario/abc');
  });
});
