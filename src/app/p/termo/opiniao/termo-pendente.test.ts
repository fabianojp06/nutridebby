import { afterAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { sql } from 'drizzle-orm';
import { makeDb } from '../../../../../test/db';
import { novoTenant } from '../../../../../test/pacientes';
import { pacienteComConta } from '../../../../../test/portal';
import { entrar } from '../../../../../test/sessao';
import { closeDb, getDb } from '@/db/client';
import { consents } from '@/db/schema';
import type { TenantContext } from '@/db/tenant';
import { getAuth } from '@/lib/auth';
import { TERMO_PACIENTE } from '@/modules/pacientes/termo-paciente';
import { AUTORIZACAO_OPINIAO_VERSAO, MSG_OPINIAO_PACIENTE as MSG } from '@/modules/site/constantes';
import { enviarOpiniao } from '@/modules/site/opinioes';

/**
 * Plano 28, normas I-2 da T7 (LGPD, art. 8º, § 5º): com o termo do app pendente (termo novo), retirar a autorização e
 * apagar a opinião continuam possíveis — as duas ações e a visão mínima `/p/termo/opiniao` usam
 * `requirePaciente({ permitirTermoPendente: true })`, com a sessão de verdade (sem mock de `requirePaciente`). Enviar e
 * alterar seguem exigindo o termo aceito (levam ao termo, sem gravar). A tela do termo mostra "Sua opinião" só com opinião.
 */
const req = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/headers', () => ({ headers: async () => req.headers, cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  redirect: (url: string) => {
    throw Object.assign(new Error(`redirect ${url}`), { url });
  },
  useRouter: () => ({ replace: () => undefined, refresh: () => undefined }),
}));
vi.mock('../termo-form', () => ({ TermoForm: () => '[TermoForm]' }));

const { alterarOpiniaoAction, apagarOpiniaoAction, enviarOpiniaoAction, retirarAutorizacaoAction } = await import('@/app/p/(portal)/opiniao/actions');
const { default: OpiniaoComTermoPendente } = await import('./page');
const { default: NovoTermo } = await import('../page');

const db = getDb();
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await owner.pool.end();
});
beforeEach(() => {
  req.headers = new Headers();
});

/** Paciente elegível com conta e uma opinião autorizada; o termo do app pendente (`semTermo`) nesta sessão. */
async function comTermoPendente(o: { opiniao?: boolean } = {}) {
  const A = await novoTenant(db);
  await owner.db.execute(sql`update tenants set crn = 'CRN-3 12345', nome_profissional = 'Debby Silva' where id = ${A.tenantId}`);
  await owner.db.execute(
    sql`insert into site_profissional (tenant_id, opinioes_ativas, publicado_em, opinioes_no_site, opinioes_aviso_lido_em) values (${A.tenantId}, true, now(), true, now())`,
  );
  const { paciente, userId, email } = await pacienteComConta(db, A, { semTermo: true });
  await owner.db.execute(sql`insert into consultations (tenant_id, patient_id, data) values (${A.tenantId}, ${paciente.id}, current_date - 3)`);
  const ctx: TenantContext = { tenantId: A.tenantId, role: 'paciente', patientId: paciente.id, actorUserId: userId };
  if (o.opiniao !== false)
    await enviarOpiniao(ctx, { nota: '4', comentario: 'Atendimento atencioso.', autorizar: 'on', mostrarComo: 'anonimo', versao: AUTORIZACAO_OPINIAO_VERSAO });
  req.headers = new Headers({ cookie: await entrar(getAuth(), email), 'x-nd-caminho': '/p/termo/opiniao' });
  const linha = async () => (await owner.db.execute(sql`select nota, comentario, autorizacao_versao from opinioes where patient_id = ${paciente.id}`)).rows[0];
  return { A, userId, linha };
}
const form = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('opinião com o termo do app pendente (normas I-2)', () => {
  it('retirar a autorização e apagar a opinião passam sem aceitar o termo', async () => {
    const { linha } = await comTermoPendente();
    expect((await linha()).autorizacao_versao).toBe(AUTORIZACAO_OPINIAO_VERSAO);
    expect(await retirarAutorizacaoAction()).toEqual({ ok: 'retirada' });
    expect((await linha()).autorizacao_versao).toBeNull();
    expect(await apagarOpiniaoAction()).toEqual({ ok: 'apagada' });
    expect(await linha()).toBeUndefined();
  });

  it('enviar e alterar levam ao termo, sem gravar', async () => {
    const { linha } = await comTermoPendente();
    const campos = { nota: '1', comentario: 'Outro texto.', versao: AUTORIZACAO_OPINIAO_VERSAO };
    await expect(alterarOpiniaoAction({}, form(campos))).rejects.toMatchObject({ url: expect.stringMatching(/^\/p\/termo/) });
    await expect(enviarOpiniaoAction({}, form(campos))).rejects.toMatchObject({ url: expect.stringMatching(/^\/p\/termo/) });
    expect(await linha()).toMatchObject({ nota: 4, comentario: 'Atendimento atencioso.', autorizacao_versao: AUTORIZACAO_OPINIAO_VERSAO });
  });

  it('a visão mínima mostra só a opinião, "Retirar" e "Apagar" — sem formulário de envio ou alteração; com o termo aceito, volta a /p/opiniao', async () => {
    const { A, userId } = await comTermoPendente();
    const h = renderToStaticMarkup(await OpiniaoComTermoPendente({ searchParams: Promise.resolve({}) } as never));
    expect(texto(h)).toContain('Atendimento atencioso.');
    expect(texto(h)).toContain('4 de 5 — Bom');
    expect(texto(h)).toContain(MSG.termoPendente);
    expect(h).toMatch(/<button[^>]*>Retirar autorização de publicar<\/button>/);
    expect(h).toMatch(/<button[^>]*>Apagar minha opinião<\/button>/);
    expect(h).not.toContain('<textarea');
    expect(h).not.toContain('name="nota"');
    expect(h).not.toContain('name="autorizar"');
    expect(h).not.toContain(MSG.salvarAlteracoes);
    expect(h).not.toContain(MSG.enviar);
    expect(h).toContain('href="/p/termo"');
    await db.insert(consents).values({ userId, tenantId: A.tenantId, termoVersao: TERMO_PACIENTE, ip: null });
    await expect(OpiniaoComTermoPendente({ searchParams: Promise.resolve({}) } as never)).rejects.toMatchObject({ url: '/p/opiniao' });
  });

  it('re-revisão da T7 (M-b): sem opinião, a visão mínima leva ao termo; o retorno do "Apagar" fica na tela', async () => {
    await comTermoPendente({ opiniao: false });
    await expect(OpiniaoComTermoPendente({ searchParams: Promise.resolve({}) } as never)).rejects.toMatchObject({ url: '/p/termo' });
    await expect(OpiniaoComTermoPendente({ searchParams: Promise.resolve({ ok: 'enviada' }) } as never)).rejects.toMatchObject({ url: '/p/termo' });
    const h = renderToStaticMarkup(await OpiniaoComTermoPendente({ searchParams: Promise.resolve({ ok: 'apagada', t: 'abc1' }) } as never));
    expect(h).toContain('href="/p/termo"');
    expect(h).not.toContain(MSG.retirar);
    expect(h).not.toContain(MSG.apagar);
  });

  it('a tela do termo mostra "Sua opinião" só com opinião', async () => {
    await comTermoPendente();
    const com = renderToStaticMarkup(await NovoTermo({ searchParams: Promise.resolve({}) } as never));
    expect(com).toMatch(/<a [^>]*href="\/p\/termo\/opiniao"[^>]*>Sua opinião<\/a>/);
    await comTermoPendente({ opiniao: false });
    const sem = renderToStaticMarkup(await NovoTermo({ searchParams: Promise.resolve({}) } as never));
    expect(sem).toContain('[TermoForm]');
    expect(sem).not.toContain('/p/termo/opiniao');
  });
});
