import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../../test/db';
import { novoTenant } from '../../../../../../test/pacientes';
import { pacienteComConta } from '../../../../../../test/portal';
import { envioDireto, lerEnvio, MOTIVO, RESPOSTAS_OK } from '../../../../../../test/questionarios';
import { entrar } from '../../../../../../test/sessao';
import { recusaDoPortal } from '@/app/p/recusa-api';
import { closeDb, getDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { MSG_RESPOSTA } from '@/modules/questionarios/constantes';
import { POST } from './route';

vi.mock('server-only', () => ({}));

/** Plano 27, Tarefa 4 (US-523, RN-529): a resposta no app pela rota de API (QP-D49). */
const db = getDb();
const auth = getAuth();
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await owner.pool.end();
});

const chamar = (envioId: string, o: { cookie?: string; origem?: string; corpo?: unknown } = {}) =>
  POST(
    new Request(`http://localhost:3000/api/p/questionarios/${envioId}`, {
      method: 'POST',
      body: JSON.stringify(o.corpo ?? { respostas: RESPOSTAS_OK }),
      headers: { 'content-type': 'application/json', origin: o.origem ?? 'http://localhost:3000', ...(o.cookie ? { cookie: o.cookie } : {}) },
    }),
    { params: Promise.resolve({ envioId }) },
  );

async function logado() {
  const T = await novoTenant(db);
  const { paciente, email } = await pacienteComConta(db, T);
  return { T, paciente, cookie: await entrar(auth, email) };
}

describe('POST /api/p/questionarios/[envioId] (US-523)', () => {
  it('sem sessão → 401 que recusaDoPortal entende; outra origem → 403; nada gravado', async () => {
    const A = await logado();
    const id = await envioDireto(db, A.T, A.paciente.id);
    const sem = await chamar(id);
    expect(sem.status).toBe(401);
    expect(recusaDoPortal(401, await sem.json(), `/p/questionarios/${id}`)?.entrar).toContain('/entrar');
    expect((await chamar(id, { cookie: A.cookie, origem: 'https://evil.example' })).status).toBe(403);
    expect((await lerEnvio(owner.db, id)).situacao).toBe('enviado');
  });

  it('resposta válida → 200 e respondido pelo app; de novo → 409 "já foi respondido"; obrigatória em branco → 400', async () => {
    const A = await logado();
    const id = await envioDireto(db, A.T, A.paciente.id);
    const branco = await chamar(id, { cookie: A.cookie, corpo: { respostas: {} } });
    expect(branco.status).toBe(400);
    expect(await branco.json()).toEqual({ erros: { [MOTIVO]: 'Responda: Qual é o principal motivo da consulta?' } });
    const ok = await chamar(id, { cookie: A.cookie });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    expect(await lerEnvio(owner.db, id)).toMatchObject({ situacao: 'respondido', respondidoVia: 'app' });
    const de = await chamar(id, { cookie: A.cookie });
    expect(de.status).toBe(409);
    expect(await de.json()).toEqual({ estado: 'respondido', erro: MSG_RESPOSTA.respondido });
  });

  it('paciente P2 tentando o envio de P1 → 404, nada gravado', async () => {
    const A = await logado();
    const id = await envioDireto(db, A.T, A.paciente.id);
    const { email } = await pacienteComConta(db, A.T);
    const r = await chamar(id, { cookie: await entrar(auth, email) });
    expect(r.status).toBe(404);
    expect((await lerEnvio(owner.db, id)).situacao).toBe('enviado');
    expect((await chamar('nao-e-uuid', { cookie: A.cookie })).status).toBe(404);
  });
});
