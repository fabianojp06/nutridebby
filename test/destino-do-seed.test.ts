import { describe, expect, it } from 'vitest';
import { exigirBancoDoSeed } from './destino-do-seed';

const APP = 'postgres://nutri_app:segredo-app@localhost:54329/nutri';
const DONO = 'postgres://owner:segredo-dono@localhost:54329/nutri';
const env = (DATABASE_URL?: string, DATABASE_URL_MIGRATOR?: string) => ({ DATABASE_URL, DATABASE_URL_MIGRATOR });
const erroDe = (e: ReturnType<typeof env>) => {
  try {
    exigirBancoDoSeed(e);
  } catch (x) {
    return (x as Error).message;
  }
  return '';
};

describe('trava do seed do E2E', () => {
  it('passa com as duas URLs locais e no mesmo banco, inclusive as do CI e com sslmode', () => {
    expect(exigirBancoDoSeed(env(APP, DONO))).toEqual({ urlDoDono: DONO });
    expect(erroDe(env('postgres://nutri_app:x@postgres:5432/nutri', 'postgres://owner:x@postgres:5432/nutri'))).toBe('');
    expect(erroDe(env('postgres://a:x@127.0.0.1/nutri?sslmode=disable', 'postgresql://b:x@127.0.0.1:5432/nutri'))).toBe('');
  });

  it.each([
    ['DATABASE_URL de fora', env('postgres://a:segredo@banco.invalid:5432/nutri', DONO), 'DATABASE_URL não aponta'],
    ['MIGRATOR de fora', env(APP, 'postgres://a:segredo@banco.invalid:5432/nutri'), 'DATABASE_URL_MIGRATOR não aponta'],
    ['DATABASE_URL ausente', env(undefined, DONO), 'DATABASE_URL é obrigatória'],
    ['MIGRATOR ausente', env(APP, ''), 'DATABASE_URL_MIGRATOR é obrigatória'],
    ['bancos diferentes', env(APP, DONO.replace('/nutri', '/outro')), 'bancos diferentes'],
    ['portas diferentes', env(APP, DONO.replace('54329', '5432')), 'bancos diferentes'],
    ['hosts diferentes', env(APP, DONO.replace('localhost', '127.0.0.1')), 'bancos diferentes'],
    ['?host=', env(`${APP}?host=banco.invalid`, DONO), 'DATABASE_URL tem parâmetro'],
    ['?port=', env(APP, `${DONO}?port=5432`), 'DATABASE_URL_MIGRATOR tem parâmetro'],
    ['?user=', env(`${APP}?user=outro`, DONO), 'DATABASE_URL tem parâmetro'],
    ['sem o banco', env(APP.replace(/\/nutri$/, ''), DONO), 'DATABASE_URL não diz o banco'],
    ['URL inválida', env('segredo sem formato', DONO), 'DATABASE_URL não é uma URL válida'],
  ])('recusa: %s', (_caso, e, mensagem) => {
    const erro = erroDe(e);
    expect(erro).toContain(mensagem);
    expect(erro).not.toContain('segredo'); // nunca o valor
    expect(erro).not.toContain('banco.invalid');
  });
});
