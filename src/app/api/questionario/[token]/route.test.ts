import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { novoPaciente, novoTenant } from '../../../../../test/pacientes';
import { envioDireto, lerEnvio, MOTIVO, RESPOSTAS_OK } from '../../../../../test/questionarios';
import { closeDb, getDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { LIMITE_BYTES_RESPOSTAS, MSG_RESPOSTA } from '@/modules/questionarios/constantes';
import { assinarLink } from '@/modules/questionarios/link-token';
import nextConfig from '../../../../../next.config';
import { POST } from './route';

/** Plano 27, Tarefa 4 (US-524, RN-527, RN-528): a rota da resposta pelo link e os cabeçalhos das duas rotas do link. */
const db = getDb();
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await owner.pool.end();
});

// IPv4 válidos (quatro octetos): um IP inválido cairia, nos testes, no mesmo balde de todos (o '127.0.0.1' do Better Auth
// fora de produção) e as chamadas de um teste somariam no limite do outro. Cada chamada sem `ip` sai de um IP novo
// (.1 a .199); o teste do limite usa .201 e .202, fora dessa faixa.
const bloco = `172.27.${Math.floor(Math.random() * 250)}`;
let n = 0;
const chamar = (token: string, o: { corpo?: string; origem?: string; ip?: string; headers?: Record<string, string> } = {}) =>
  POST(
    new Request(`http://localhost:3000/api/questionario/${token}`, {
      method: 'POST',
      body: o.corpo ?? JSON.stringify({ respostas: RESPOSTAS_OK }),
      headers: { 'content-type': 'application/json', 'x-forwarded-for': o.ip ?? `${bloco}.${(++n % 199) + 1}`, ...(o.origem ? { origin: o.origem } : {}), ...o.headers },
    }),
    { params: Promise.resolve({ token }) },
  );

async function cenario() {
  const T = await novoTenant(db);
  const p = await novoPaciente(db, T.ctx);
  const envioId = await envioDireto(db, T, p.id);
  return { T, p, envioId, token: assinarLink({ tenantId: T.tenantId, patientId: p.id, envioId, email: p.email!, emitidoEm: new Date() }) };
}

describe('POST /api/questionario/[token] (US-524)', () => {
  it('outra origem → 403 antes de tudo; token inválido → 410 com o texto da RN-527; nada em cache', async () => {
    const C = await cenario();
    expect((await chamar(C.token, { origem: 'https://evil.example' })).status).toBe(403);
    const r = await chamar('x'.repeat(92));
    expect(r.status).toBe(410);
    expect(await r.json()).toEqual({ estado: 'invalido', erro: MSG_RESPOSTA.invalido });
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect((await lerEnvio(owner.db, C.envioId)).situacao).toBe('enviado');
  });

  it('obrigatória em branco → 400 com o erro do campo; resposta válida → 200; de novo → 409 "já foi respondido"', async () => {
    const C = await cenario();
    const branco = await chamar(C.token, { corpo: JSON.stringify({ respostas: { [MOTIVO]: '' } }) });
    expect(branco.status).toBe(400);
    expect(await branco.json()).toEqual({ erros: { [MOTIVO]: 'Responda: Qual é o principal motivo da consulta?' } });
    const ok = await chamar(C.token, { origem: 'http://localhost:3000' });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(await lerEnvio(owner.db, C.envioId)).toMatchObject({ situacao: 'respondido', respondidoVia: 'link' });
    const de = await chamar(C.token);
    expect(de.status).toBe(409);
    expect(await de.json()).toEqual({ estado: 'respondido', erro: MSG_RESPOSTA.respondido });
  });

  it('corpo inválido → 400; corpo acima do teto → 413 ("grandes demais"), nada vai ao banco', async () => {
    const C = await cenario();
    const lixo = await chamar(C.token, { corpo: '{não é json' });
    expect(lixo.status).toBe(400);
    expect(await lixo.json()).toEqual({ erros: { geral: MSG_RESPOSTA.falha } });
    const grande = await chamar(C.token, { headers: { 'content-length': String(LIMITE_BYTES_RESPOSTAS + 300 * 1024) } });
    expect(grande.status).toBe(413);
    expect(await grande.json()).toEqual({ erros: { geral: MSG_RESPOSTA.grande } });
    expect((await lerEnvio(owner.db, C.envioId)).situacao).toBe('enviado');
  });

  it('a 31ª tentativa do mesmo IP → 429 só com a mensagem (nenhum dado), nada grava; outro IP segue livre', async () => {
    const C = await cenario();
    const [ip, outroIp] = [`${bloco}.201`, `${bloco}.202`];
    // as 30 primeiras passam do limite (o balde do IP começa vazio) e chegam ao token, que é inválido
    for (let i = 0; i < 30; i++) expect((await chamar('x'.repeat(92), { ip })).status, `tentativa ${i + 1}`).toBe(410);
    const r = await chamar(C.token, { ip });
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ estado: 'limite', erro: MSG_RESPOSTA.limite });
    expect((await lerEnvio(owner.db, C.envioId)).situacao).toBe('enviado');
    // o limite é por IP, não um balde global: o mesmo token, de outro IP, ainda chega ao envio
    expect((await chamar(C.token, { ip: outroIp })).status).toBe(200);
    expect((await lerEnvio(owner.db, C.envioId)).situacao).toBe('respondido');
  });
});

describe('next.config.ts: cabeçalhos das duas rotas do link (RN-528, molde do 14A)', () => {
  it('/questionario/:token* e /api/questionario/:token* com no-referrer e no-store, depois da regra global', async () => {
    const regras = await nextConfig.headers!();
    const global = regras.findIndex((r) => r.source === '/:path*');
    for (const source of ['/questionario/:token*', '/api/questionario/:token*']) {
      const i = regras.findIndex((r) => r.source === source);
      expect(i, source).toBeGreaterThan(global); // para a mesma chave, a última regra que casa vence
      expect(regras[i].headers).toEqual([
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: 'no-store' },
      ]);
    }
  });
});
