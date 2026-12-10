import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { comLeituraBiaDesligada, comLeituraBiaLiberada } from '../../../test/liberar-bia';
import { autorizacaoNoBanco, IA_TESTE, iaPronta } from '../../../test/ia';
import { ctxPaciente, emailsNaFila, novoPaciente, novoTenant } from '../../../test/pacientes';
import { closeDb } from '@/db/client';
import { iaAutorizacoes, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { autorizacaoDoPaciente, autorizarNoApp, blocoIaDoApp, enviarPedidoPorEmail, painelDaAutorizacao, vigentePara } from './autorizacao';
import { ativarIa } from './ativacao';
import { estadoDoLinkIa, autorizarPeloLink } from './autorizacao-link';
import { assinarLinkPedido } from './autorizacao-token';
import { MSG_AUTORIZACAO } from './constantes';
import { AUTORIZACAO_IA_USOS, AUTORIZACAO_IA_USOS_1_2, textoExibido, versaoDoAditivoAtual } from './textos-legais';
import { registrarAceiteAditivoIa } from '@/modules/plataforma/dpa';
import { consents } from '@/db/schema';
import { and } from 'drizzle-orm';

/**
 * Plano 21B (T2, LB-D4, LB-D25, RN-656, RN-657): a autorização 1.2 (4 usos) e o aditivo 1.3, dormentes. Com a função desligada,
 * tudo grava e mostra como hoje; ligada (e o aditivo do consultório em 1.3), a 1.1 vigente deixa de ser "já autorizou" e o novo
 * aceite grava a 1.2 com os 4 usos. O que foi autorizado na 1.1 segue valendo para os 3 usos antigos.
 */
const app = makeDb(inject('appDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-ia-bia-'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});
const PERFIL = { nomeProfissional: 'Debora Silva', crn: 'CRN-3 12345', contatoEmail: 'contato@debby.test' };

async function cenario(aditivo: string) {
  const T = await novoTenant(app.db);
  await iaPronta(app.db, T.tenantId, { aditivo });
  await app.db.update(tenants).set(PERFIL).where(eq(tenants.id, T.tenantId));
  const p = await novoPaciente(app.db, T.ctx);
  const P = ctxPaciente(T.tenantId, p.id, randomUUID());
  const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  const deps = { ia: IA_TESTE, appUrl: 'https://app.test', db: app.db, dataDir };
  const eventos = () => withTenant(T.ctx, (tx) => tx.select().from(iaAutorizacoes).where(eq(iaAutorizacoes.patientId, p.id)), app.db);
  const situacao = (usos?: readonly string[]) => withTenant(T.ctx, (tx) => autorizacaoDoPaciente(tx, p.id, 'teste', usos as never), app.db);
  return { T, p, P, tenant, deps, eventos, situacao };
}

describe('volta atrás (constante liberada: false) — nada muda (LB-D25)', () => {
  it('o aceite do app grava a 1.1 com os 3 usos, mesmo com o aditivo 1.3 no consultório; a situação nunca tem faltamUsos', async () => {
    await comLeituraBiaDesligada(async () => {
      const c = await cenario('1.3');
      expect(await autorizarNoApp(c.P, textoExibido('teste', c.tenant), c.deps)).toBe('registrada');
      const [e] = await c.eventos();
      expect(e).toMatchObject({ versao: '1.1', usos: [...AUTORIZACAO_IA_USOS] });
      expect(await autorizarNoApp(c.P, textoExibido('teste', c.tenant), c.deps)).toBe('ja_vigente');
      const s = await c.situacao();
      expect(s).toMatchObject({ tipo: 'vigente', faltamUsos: [] });
      expect(vigentePara(s, 'leitura_bioimpedancia')).toBe(false);
      expect(versaoDoAditivoAtual()).toBe('1.2');
    });
  });

  it('a ativação grava ia-aditivo-1.2', async () => {
    await comLeituraBiaDesligada(async () => {
      const c = await cenario('1.1');
      await app.db.update(tenants).set({ iaAtivadaEm: null }).where(eq(tenants.id, c.T.tenantId));
      await ativarIa({ userId: c.T.nutriId, tenantId: c.T.tenantId, ip: null }, true, { db: app.db });
      const linhas = await app.db.select({ v: consents.termoVersao }).from(consents).where(and(eq(consents.userId, c.T.nutriId), eq(consents.tenantId, c.T.tenantId)));
      expect(linhas.map((l) => l.v)).toContain('ia-aditivo-1.2');
      expect((await app.db.select().from(tenants).where(eq(tenants.id, c.T.tenantId)))[0].iaAditivoVersao).toBe('1.2');
    });
  });
});

describe('função ligada (aditivo 1.3 no consultório)', () => {
  it('a 1.1 vigente tem faltamUsos = [leitura_bioimpedancia] e vale para os 3 usos antigos, não para o novo', async () => {
    await comLeituraBiaLiberada(async () => {
      const c = await cenario('1.3');
      await autorizacaoNoBanco(app.db, c.T.tenantId, c.p.id); // a 1.1 de sempre
      const s = await c.situacao(AUTORIZACAO_IA_USOS_1_2);
      expect(s).toMatchObject({ tipo: 'vigente', versao: '1.1', faltamUsos: ['leitura_bioimpedancia'] });
      for (const uso of AUTORIZACAO_IA_USOS) expect(vigentePara(s, uso)).toBe(true);
      expect(vigentePara(s, 'leitura_bioimpedancia')).toBe(false);
    });
  });

  it('o aceite no app com a 1.1 vigente NÃO é "já autorizou": grava a 1.2 com os 4 usos e a confirmação os lista; depois, sim, ja_vigente', async () => {
    await comLeituraBiaLiberada(async () => {
      const c = await cenario('1.3');
      await autorizacaoNoBanco(app.db, c.T.tenantId, c.p.id);
      const lido = textoExibido('teste', c.tenant);
      expect(lido).toMatchObject({ versao: '1.2', usos: [...AUTORIZACAO_IA_USOS_1_2] });
      expect(await autorizarNoApp(c.P, lido, c.deps)).toBe('registrada');
      const eventos = await c.eventos();
      expect(eventos.at(-1)).toMatchObject({ evento: 'autorizou', versao: '1.2', usos: [...AUTORIZACAO_IA_USOS_1_2], canal: 'app' });
      expect(vigentePara(await c.situacao(AUTORIZACAO_IA_USOS_1_2), 'leitura_bioimpedancia')).toBe(true);
      expect(await autorizarNoApp(c.P, lido, c.deps)).toBe('ja_vigente');
      const [m] = await emailsNaFila('autorizacao_ia_confirmada', c.p.email!);
      expect(m).toMatchObject({ versao: '1.2', usos: [...AUTORIZACAO_IA_USOS_1_2] });
    });
  });

  it('o texto da 1.1 mostrado antes de a função ligar não grava depois (o texto mudou); consultório sem o aditivo 1.3 continua na 1.1', async () => {
    const antes = await cenario('1.3');
    const lido11 = await comLeituraBiaDesligada(() => textoExibido('teste', antes.tenant)); // o que a tela mostrava antes de a função ligar
    expect(lido11.versao).toBe('1.1');
    await comLeituraBiaLiberada(async () => {
      await expect(autorizarNoApp(antes.P, lido11, antes.deps)).rejects.toMatchObject({ erros: { geral: MSG_AUTORIZACAO.textoMudou } });
      const sem = await cenario('1.2');
      expect(textoExibido('teste', sem.tenant).versao).toBe('1.1');
      expect(await autorizarNoApp(sem.P, textoExibido('teste', sem.tenant), sem.deps)).toBe('registrada');
      expect((await sem.eventos())[0]).toMatchObject({ versao: '1.1' });
    });
  });

  it('o painel da nutricionista e o bloco do app trazem a situação com faltamUsos; o pedido por e-mail registra a 1.2', async () => {
    await comLeituraBiaLiberada(async () => {
      const c = await cenario('1.3');
      await autorizacaoNoBanco(app.db, c.T.tenantId, c.p.id);
      const painel = await painelDaAutorizacao(c.T.ctx, { id: c.p.id, email: c.p.email }, 'teste', { db: app.db });
      expect(painel.situacao).toMatchObject({ tipo: 'vigente', faltamUsos: ['leitura_bioimpedancia'] });
      const bloco = await blocoIaDoApp(c.P, c.tenant, IA_TESTE, app.db);
      expect(bloco?.situacao).toMatchObject({ tipo: 'vigente', faltamUsos: ['leitura_bioimpedancia'] });
      await enviarPedidoPorEmail(c.T.ctx, c.p.id, c.deps);
      const pedido = (await c.eventos()).find((e) => e.evento === 'pedido_email')!;
      expect(pedido.versao).toBe('1.2');
    });
  });

  it('o link do e-mail: com a 1.1 vigente mostra a decisão do texto novo (não "já autorizou") e o aceite grava a 1.2', async () => {
    await comLeituraBiaLiberada(async () => {
      const c = await cenario('1.3');
      await autorizacaoNoBanco(app.db, c.T.tenantId, c.p.id, { emailHmac: 'x' });
      const token = assinarLinkPedido({ tenantId: c.T.tenantId, patientId: c.p.id, emitidoEm: new Date(), email: c.p.email! });
      const dl = { ia: IA_TESTE, appUrl: 'https://app.test', db: app.db, verificarTurnstile: async () => 'ok' as const, ip: '203.0.113.1', ipDoLimite: `ip-${randomUUID()}`, userAgent: 'x' };
      const e = await estadoDoLinkIa(token, dl as never);
      expect(e.tipo).toBe('decidir');
      if (e.tipo !== 'decidir') return;
      expect(e.exibido).toMatchObject({ versao: '1.2' });
      await autorizarPeloLink(token, { exibido: e.exibido }, dl as never);
      expect((await c.eventos()).at(-1)).toMatchObject({ versao: '1.2', usos: [...AUTORIZACAO_IA_USOS_1_2], canal: 'link' });
    });
  });

  it('a ativação grava ia-aditivo-1.3; aceitar a 1.3 com a IA já ativa na 1.2 grava o aceite novo e não toca a data da ativação', async () => {
    await comLeituraBiaLiberada(async () => {
      const c = await cenario('1.2');
      const antes = (await app.db.select().from(tenants).where(eq(tenants.id, c.T.tenantId)))[0].iaAtivadaEm;
      expect(antes).not.toBeNull();
      await registrarAceiteAditivoIa(app.db, { userId: c.T.nutriId, tenantId: c.T.tenantId, ip: null });
      const [depois] = await app.db.select().from(tenants).where(eq(tenants.id, c.T.tenantId));
      expect(depois.iaAditivoVersao).toBe('1.3');
      expect(depois.iaAtivadaEm?.getTime()).toBe(antes!.getTime());
      const linhas = await app.db.select({ v: consents.termoVersao }).from(consents).where(and(eq(consents.userId, c.T.nutriId), eq(consents.tenantId, c.T.tenantId)));
      expect(linhas.map((l) => l.v)).toContain('ia-aditivo-1.3');
    });
  });
});
