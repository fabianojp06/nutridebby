import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { getAuth } from '@/lib/auth';
import { nutriComDpa } from '../../../../../test/nutri';
import { GET as conectar } from './conectar/route';
import { GET as retorno } from './retorno/route';

vi.hoisted(() => {
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
});
vi.mock('server-only', () => ({}));
const db = getDb();
const auth = getAuth();
afterAll(() => closeDb());

describe('Plano 29 (RN-629): sem as credenciais do Google', () => {
  it('conectar e retorno respondem 404 à nutricionista (e 401 sem sessão): a tela mostra "Indisponível"', async () => {
    const A = await nutriComDpa(db, auth);
    const com = { headers: { cookie: A.cookie } };
    expect((await conectar(new Request('http://localhost:3000/api/painel/google-agenda/conectar', com))).status).toBe(404);
    expect((await retorno(new Request('http://localhost:3000/api/painel/google-agenda/retorno?code=x&state=y', com))).status).toBe(404);
    expect((await conectar(new Request('http://localhost:3000/api/painel/google-agenda/conectar'))).status).toBe(401);
  });
});
