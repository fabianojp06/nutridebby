import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { eq, sql, type SQL } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../test/planos';
import { closeDb, type Db } from '@/db/client';
import { privacyRequests, tenants, user } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getBoss, stopBoss } from '@/jobs/boss';
import { logger } from '@/lib/logger';
import { atenderPedidoExclusao } from '@/modules/pacientes/lgpd';
import { muralDoPaciente } from '@/modules/portal/mural';
import { vinculosDaConta } from '@/modules/portal/vinculos';
import { AUTORIZACAO_OPINIAO_TEXTOS, AUTORIZACAO_OPINIAO_VERSAO, MSG_OPINIAO_PACIENTE as MSG, rotuloDaVersao, textoDaAutorizacao } from './constantes';
import {
  alterarOpiniao,
  apagarOpiniao,
  apagarOpiniaoAPedido,
  apagarResposta,
  carregarTelaDasOpinioes,
  contarOpinioesNovasNaTransacao,
  conviteDaOpiniao,
  enviarOpiniao,
  estatisticasDasOpinioes,
  listarOpinioes,
  maiorDeIdade,
  minhaOpiniao,
  mostraLinkDaOpiniao,
  naoPublicarOpiniao,
  OpiniaoError,
  publicarOpiniao,
  responderOpiniao,
  retirarAutorizacao,
  salvarConfigDasOpinioes,
  situacaoDoPortal,
  type EntradaDaOpiniao,
} from './opinioes';

/**
 * Plano 28 (US-565, US-566, RN-574 a RN-581, RN-598), T7: a parte do paciente do módulo das opiniões, sobre o banco da T4
 * (gatilho `opinioes_regras`, RLS, `app_opinioes_config()`). Cenário elegível como o de `banco.test.ts`: pedido ligado e,
 * por padrão, o site publicado mostrando opiniões (CRN e nome profissional), paciente ativo de 1991 com conta e um
 * atendimento (`consultations`) há 3 dias.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

type Row = Record<string, unknown>;
const comoDono = async (q: SQL): Promise<Row[]> => (await owner.db.execute(q)).rows as Row[];
const deps = { db: app.db };
type Elegivel = { T: TenantDeTeste; p: string; P: TenantContext; conta: string };

async function elegivel(
  extra: { ativas?: boolean; noSite?: boolean; atendimento?: 'consulta' | 'agenda' | 'nenhum'; paciente?: Parameters<typeof novoPaciente>[2] } = {},
): Promise<Elegivel> {
  const T = await novoTenant(app.db);
  const noSite = extra.noSite ?? true;
  if (noSite) await comoDono(sql`update tenants set crn = 'CRN-3 12345', nome_profissional = 'Debby Silva' where id = ${T.tenantId}`);
  await comoDono(
    sql`insert into site_profissional (tenant_id, opinioes_ativas, publicado_em, opinioes_no_site, opinioes_aviso_lido_em)
        values (${T.tenantId}, ${extra.ativas ?? true}, ${noSite ? sql`now()` : sql`null`}, ${noSite}, ${noSite ? sql`now()` : sql`null`})`,
  );
  const conta = randomUUID();
  await app.db.insert(user).values({ id: conta, name: 'Ana Souza', email: `op-${conta.slice(0, 8)}@teste.dev`, appRole: 'paciente' });
  const p = (await novoPaciente(app.db, T.ctx, { userId: conta, ...extra.paciente })).id;
  const atendimento = extra.atendimento ?? 'consulta';
  if (atendimento === 'consulta') await comoDono(sql`insert into consultations (tenant_id, patient_id, data) values (${T.tenantId}, ${p}, current_date - 3)`);
  if (atendimento === 'agenda')
    await comoDono(sql`insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem, status)
                       values (${T.tenantId}, ${p}, now() - interval '3 days', now() - interval '3 days' + interval '1 hour', 'presencial', 'nutri', 'realizada')`);
  return { T, p, P: { tenantId: T.tenantId, role: 'paciente', patientId: p, actorUserId: conta, ip: '203.0.113.30' }, conta };
}

const linha = async (E: Elegivel) => (await comoDono(sql`select * from opinioes where tenant_id = ${E.T.tenantId} and patient_id = ${E.p}`))[0];
const auditoria = (E: Elegivel) => comoDono(sql`select acao, entidade, entidade_id, patient_id from audit_log where tenant_id = ${E.T.tenantId} order by criado_em, id`);
const entrada = (extra: Partial<EntradaDaOpiniao> = {}): EntradaDaOpiniao => ({ nota: '4', comentario: 'Atendimento atencioso.', autorizar: false, mostrarComo: 'anonimo', versao: AUTORIZACAO_OPINIAO_VERSAO, ...extra });
const recusa = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(OpiniaoError);
  return (e as OpiniaoError).erros;
};
const nutri = (E: Elegivel, q: SQL) => withTenant(E.T.ctx, (tx) => tx.execute(q), app.db);

describe('enviarOpiniao (US-565, RN-574 a RN-577)', () => {
  it('elegível envia só a nota e o comentário: nasce nova, anônima ("Paciente", D2), sem autorização', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada(), deps);
    expect(await linha(E)).toMatchObject({
      nota: 4,
      comentario: 'Atendimento atencioso.',
      situacao: 'nova',
      mostrar_como: 'anonimo',
      nome_no_site: 'Paciente',
      autorizacao_versao: null,
      autorizou_publicar_em: null,
      versao: 1,
    });
  });

  it('com a caixa marcada e "Mostrar como" iniciais: grava a versão vigente do texto (a data é do gatilho) e "Ana S."', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
    const l = await linha(E);
    expect(l).toMatchObject({ autorizacao_versao: AUTORIZACAO_OPINIAO_VERSAO, mostrar_como: 'iniciais', nome_no_site: 'Ana S.' });
    expect(l.autorizou_publicar_em).not.toBeNull();
    expect((await auditoria(E)).map((a) => a.entidade)).toContain('opiniao_autorizou');
  });

  it('também com a consulta realizada da agenda (sem consultations)', async () => {
    const E = await elegivel({ atendimento: 'agenda' });
    await enviarOpiniao(E.P, entrada(), deps);
    expect(await linha(E)).toBeTruthy();
  });

  it('semConta (e sessão sem ator): Error antes de abrir a transação', async () => {
    const E = await elegivel();
    let tocou = false;
    const espiao = new Proxy({}, { get: () => { tocou = true; throw new Error('abriu transação'); } }) as Db;
    for (const ctx of [{ ...E.P, semConta: true as const, actorUserId: undefined }, { ...E.P, actorUserId: undefined }, E.T.ctx]) {
      const e = await enviarOpiniao(ctx, entrada(), { db: espiao }).then(() => null, (x: unknown) => x);
      expect(e).toBeInstanceOf(Error);
      expect(e).not.toBeInstanceOf(OpiniaoError);
      expect((e as Error).message).not.toBe('abriu transação');
    }
    // a sessão sem login nunca tem ator (assertContext recusa semConta com actorUserId)
    const semLogin: TenantContext = { tenantId: E.T.tenantId, role: 'paciente', patientId: E.p, semConta: true };
    for (const fn of [() => situacaoDoPortal(semLogin, { db: espiao }), () => minhaOpiniao(semLogin, { db: espiao }), () => retirarAutorizacao(semLogin, { db: espiao }), () => apagarOpiniao(semLogin, { db: espiao }), () => alterarOpiniao(semLogin, entrada(), { db: espiao })])
      await expect(fn()).rejects.toThrow(/exige o app com a conta/);
    expect(tocou).toBe(false);
    expect(await linha(E)).toBeUndefined();
  });

  it('arquivado não entra (o portal não abre: o vínculo some) e o envio direto é recusado sem gravar', async () => {
    const E = await elegivel();
    await nutri(E, sql`update patients set status = 'arquivado' where id = ${E.p}`);
    expect((await vinculosDaConta(E.conta, { db: app.db })).map((v) => v.patientId)).not.toContain(E.p);
    expect(await recusa(enviarOpiniao(E.P, entrada(), deps))).toEqual({ geral: MSG.falhou });
    expect(await linha(E)).toBeUndefined();
  });

  it('elegibilidade: menor de 18, sem data de nascimento e sem atendimento → o motivo certo, na situação e no envio, sem gravar', async () => {
    const hoje = new Date();
    const menor = `${hoje.getUTCFullYear() - 16}-01-01`;
    const casos: [Parameters<typeof elegivel>[0], 'idade' | 'sem_atendimento', string][] = [
      [{ paciente: { dataNascimento: menor } }, 'idade', MSG.idade],
      [{ paciente: { dataNascimento: null, origem: 'agendamento_publico' } }, 'idade', MSG.idade],
      [{ atendimento: 'nenhum' }, 'sem_atendimento', MSG.semAtendimento],
    ];
    for (const [cenario, motivo, mensagem] of casos) {
      const E = await elegivel(cenario);
      const s = await situacaoDoPortal(E.P, deps);
      expect(s, motivo).toMatchObject({ ativas: true, motivo, temOpiniao: false });
      expect(mostraLinkDaOpiniao(s)).toBe(false);
      expect(await recusa(enviarOpiniao(E.P, entrada(), deps))).toEqual({ geral: mensagem });
      expect(await linha(E)).toBeUndefined();
    }
  });

  it('pedido desligado → "As opiniões não estão abertas neste consultório.", sem gravar (também ligado na abertura e desligado no envio)', async () => {
    const E = await elegivel({ ativas: false });
    expect(await situacaoDoPortal(E.P, deps)).toMatchObject({ ativas: false, motivo: 'desligado' });
    expect(await recusa(enviarOpiniao(E.P, entrada(), deps))).toEqual({ geral: MSG.naoAbertas });
    const F = await elegivel();
    expect((await situacaoDoPortal(F.P, deps)).motivo).toBeNull();
    await comoDono(sql`update site_profissional set opinioes_ativas = false where tenant_id = ${F.T.tenantId}`);
    expect(await recusa(enviarOpiniao(F.P, entrada(), deps))).toEqual({ geral: MSG.naoAbertas });
    expect(await linha(E)).toBeUndefined();
    expect(await linha(F)).toBeUndefined();
  });

  it('segunda opinião → a mensagem, nunca o 23505', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada(), deps);
    expect(await recusa(enviarOpiniao(E.P, entrada({ nota: '1' }), deps))).toEqual({ geral: MSG.jaTemOpiniao });
    expect((await linha(E)).nota).toBe(4);
  });

  it('com no_site falso, a autorização e o "Mostrar como" do envio são ignorados (o gatilho recusaria com 42501, N-M1)', async () => {
    const E = await elegivel({ noSite: false });
    expect((await situacaoDoPortal(E.P, deps)).noSite).toBe(false);
    await enviarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
    expect(await linha(E)).toMatchObject({ autorizacao_versao: null, autorizou_publicar_em: null, mostrar_como: 'anonimo', nome_no_site: 'Paciente' });
  });

  it('SP-D67: versão da autorização diferente da vigente → "O texto da autorização mudou…", nada gravado (sem a caixa, a versão não importa)', async () => {
    const E = await elegivel();
    for (const versao of ['opiniao-publicar-0.9', 'qualquer', '', null])
      expect(await recusa(enviarOpiniao(E.P, entrada({ autorizar: 'on', versao }), deps))).toEqual({ geral: MSG.textoMudou });
    expect(await linha(E)).toBeUndefined();
    await enviarOpiniao(E.P, entrada({ versao: 'opiniao-publicar-0.9' }), deps);
    expect((await linha(E)).autorizacao_versao).toBeNull();
  });

  it('RN-575: nota fora de 1 a 5 e comentário acima de 600 code points → erro do campo, sem gravar (nenhum 23514); 600 emojis passam', async () => {
    const E = await elegivel();
    for (const nota of ['', '0', '6', '4.5', 'x', null]) expect(await recusa(enviarOpiniao(E.P, entrada({ nota }), deps))).toEqual({ nota: MSG.escolhaNota });
    expect(await recusa(enviarOpiniao(E.P, entrada({ comentario: 'a'.repeat(601) }), deps))).toEqual({ comentario: MSG.maximo });
    expect(await recusa(enviarOpiniao(E.P, entrada({ nota: '', comentario: 'b'.repeat(601) }), deps))).toEqual({ nota: MSG.escolhaNota, comentario: MSG.maximo });
    expect(await linha(E)).toBeUndefined();
    await enviarOpiniao(E.P, entrada({ comentario: '🙂'.repeat(600) }), deps);
    expect([...String((await linha(E)).comentario)].length).toBe(600);
  });

  it('RN-577: primeiro nome de 45 letras → nome_no_site com 40 no máximo, sem 23514; o nome social é o exibido', async () => {
    const E = await elegivel({ paciente: { nome: `${'A'.repeat(45)} Souza` } });
    await enviarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
    const nome = String((await linha(E)).nome_no_site);
    expect([...nome].length).toBeLessThanOrEqual(40);
    expect(nome.endsWith(' S.')).toBe(true);
    const F = await elegivel({ paciente: { nome: 'Carlos Pereira' } });
    await comoDono(sql`insert into patient_cadastro (tenant_id, patient_id, nome_social) values (${F.T.tenantId}, ${F.p}, 'Bianca Lima')`);
    await enviarOpiniao(F.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
    expect((await linha(F)).nome_no_site).toBe('Bianca L.');
    expect((await minhaOpiniao(F.P, deps)).nomeComIniciais).toBe('Bianca L.');
  });
});

describe('alterar, retirar e apagar (US-566, SP-D41)', () => {
  it('com o pedido desligado depois de opinar, alterar, retirar e apagar passam; o link em "Eu" continua', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada({ autorizar: 'on' }), deps);
    await comoDono(sql`update site_profissional set opinioes_ativas = false where tenant_id = ${E.T.tenantId}`);
    const s = await situacaoDoPortal(E.P, deps);
    expect(s).toMatchObject({ ativas: false, temOpiniao: true });
    expect(mostraLinkDaOpiniao(s)).toBe(true);
    await alterarOpiniao(E.P, entrada({ nota: '5', comentario: 'Mudei.', autorizar: 'on' }), deps);
    expect(await linha(E)).toMatchObject({ nota: 5, comentario: 'Mudei.', versao: 2 });
    await retirarAutorizacao(E.P, deps);
    expect(await linha(E)).toMatchObject({ autorizacao_versao: null, situacao: 'nao_publicada' });
    await apagarOpiniao(E.P, deps);
    expect(await linha(E)).toBeUndefined();
    // e pode dar outra depois (com o pedido ligado de novo)
    await comoDono(sql`update site_profissional set opinioes_ativas = true where tenant_id = ${E.T.tenantId}`);
    await enviarOpiniao(E.P, entrada(), deps);
    expect(await linha(E)).toBeTruthy();
  });

  it('alterar a publicada no site devolve "alterada-no-site" (a frase longa) e volta a nova; fora do site, só "alterada"', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada({ autorizar: 'on' }), deps);
    await nutri(E, sql`update opinioes set situacao = 'publicada' where patient_id = ${E.p}`);
    expect(await alterarOpiniao(E.P, entrada({ comentario: 'Outro texto.', autorizar: 'on' }), deps)).toBe('alterada-no-site');
    expect((await linha(E)).situacao).toBe('nova');
    expect(await alterarOpiniao(E.P, entrada({ comentario: 'De novo.', autorizar: 'on' }), deps)).toBe('alterada');
    // publicada, mas com o site tirado do ar: a opinião não estava no site
    await nutri(E, sql`update opinioes set situacao = 'publicada' where patient_id = ${E.p}`);
    await comoDono(sql`update site_profissional set publicado_em = null where tenant_id = ${E.T.tenantId}`);
    expect(await alterarOpiniao(E.P, entrada({ comentario: 'Fora do ar.', autorizar: 'on' }), deps)).toBe('alterada');
  });

  it('interface I4: o retorno sai da linha gravada — retirar pela caixa → "retirada"; salvar sem mudar nada a publicada → "alterada" (continua no site)', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
    await nutri(E, sql`update opinioes set situacao = 'publicada' where patient_id = ${E.p}`);
    const antes = await linha(E);
    // sem mudança nenhuma (a caixa como nasceu): o gatilho não sobe a versão e ela continua no site
    expect(await alterarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais', manter: '1' }), deps)).toBe('alterada');
    expect(await linha(E)).toMatchObject({ situacao: 'publicada', versao: antes.versao, autorizacao_versao: AUTORIZACAO_OPINIAO_VERSAO });
    // desmarcar a caixa na alteração retira a autorização: a frase da retirada, não a da alteração
    expect(await alterarOpiniao(E.P, entrada({ autorizar: false, mostrarComo: 'iniciais' }), deps)).toBe('retirada');
    // sai do site e vai a `nao_publicada` (RN-576, RN-579): a M-7 vale só para quem nunca autorizou — o "Mostrar como" e o
    // nome ficam, e a linha fica igual à do botão "Retirar autorização"
    expect(await linha(E)).toMatchObject({
      situacao: 'nao_publicada',
      versao: antes.versao,
      moderada_por: null,
      autorizacao_versao: null,
      autorizou_publicar_em: null,
      mostrar_como: 'iniciais',
      nome_no_site: antes.nome_no_site,
    });
  });

  it('retirar pela caixa e mudar o comentário na mesma ação → `nova` (SP-D66: o texto mudou, nova leitura)', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
    await nutri(E, sql`update opinioes set situacao = 'publicada' where patient_id = ${E.p}`);
    const antes = await linha(E);
    expect(await alterarOpiniao(E.P, entrada({ comentario: 'Mudei de ideia.', autorizar: false, mostrarComo: 'iniciais' }), deps)).toBe('retirada');
    expect(await linha(E)).toMatchObject({
      situacao: 'nova',
      versao: Number(antes.versao) + 1,
      comentario: 'Mudei de ideia.',
      autorizacao_versao: null,
      autorizou_publicar_em: null,
      mostrar_como: 'iniciais',
    });
  });

  it('normas M-7: sem a autorização, "Paciente" — o "Mostrar como" do grupo escondido não vale (envio e alteração)', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada({ autorizar: false, mostrarComo: 'iniciais' }), deps);
    expect(await linha(E)).toMatchObject({ autorizacao_versao: null, mostrar_como: 'anonimo', nome_no_site: 'Paciente' });
    await alterarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
    expect(await linha(E)).toMatchObject({ mostrar_como: 'iniciais', nome_no_site: 'Ana S.' });
    // a retirada de uma autorização que existia mantém o "Mostrar como" (a M-7 vale só para quem nunca autorizou)
    await alterarOpiniao(E.P, entrada({ autorizar: false, mostrarComo: 'iniciais' }), deps);
    expect(await linha(E)).toMatchObject({ autorizacao_versao: null, mostrar_como: 'iniciais', nome_no_site: 'Ana S.' });
    // sem autorização de pé, a alteração seguinte volta a "Paciente"
    await alterarOpiniao(E.P, entrada({ autorizar: false, mostrarComo: 'iniciais' }), deps);
    expect(await linha(E)).toMatchObject({ autorizacao_versao: null, mostrar_como: 'anonimo', nome_no_site: 'Paciente' });
  });

  it('normas I-3 (duas versões no mapa, injetadas): a versão só muda por ato do paciente', async () => {
    const V10 = AUTORIZACAO_OPINIAO_VERSAO;
    const V11 = 'opiniao-publicar-1.1';
    const mapa = AUTORIZACAO_OPINIAO_TEXTOS as Record<string, { data: string; paragrafos: readonly string[] }>;
    expect(V10).toBe('opiniao-publicar-1.0');
    mapa[V11] = { data: '2027-01-10', paragrafos: ['Texto novo da autorização.'] };
    try {
      const E = await elegivel();
      await enviarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
      const antes = await linha(E);
      expect(antes.autorizacao_versao).toBe(V10);
      const com11 = { ...deps, versaoVigente: V11 };
      // a tela com a 1.1 vigente: a caixa nasce desmarcada e vai `manter` — a 1.0, a data e "Mostrar como" ficam
      expect(await alterarOpiniao(E.P, entrada({ comentario: 'Outro texto.', autorizar: false, mostrarComo: 'anonimo', manter: '1', versao: V11 }), com11)).toBe('alterada');
      const mantida = await linha(E);
      expect(mantida).toMatchObject({ comentario: 'Outro texto.', autorizacao_versao: V10, mostrar_como: 'iniciais', nome_no_site: 'Ana S.' });
      expect(mantida.autorizou_publicar_em).toEqual(antes.autorizou_publicar_em);
      // a caixa marcada vinda da tela antiga, sem tocar (`manter`): também não troca a versão
      await alterarOpiniao(E.P, entrada({ comentario: 'Outro texto.', autorizar: 'on', mostrarComo: 'iniciais', manter: '1', versao: V10 }), com11);
      expect((await linha(E)).autorizacao_versao).toBe(V10);
      // marcar a caixa com o texto da 1.0 na tela, depois do deploy: "O texto da autorização mudou…", nada muda
      expect(await recusa(alterarOpiniao(E.P, entrada({ comentario: 'Mudei.', autorizar: 'on', versao: V10 }), com11))).toEqual({ geral: MSG.textoMudou });
      expect(await linha(E)).toMatchObject({ comentario: 'Outro texto.', autorizacao_versao: V10 });
      // marcar diante do texto novo (ato afirmativo) passa à 1.1
      expect(await alterarOpiniao(E.P, entrada({ comentario: 'Outro texto.', autorizar: 'on', mostrarComo: 'iniciais', versao: V11 }), com11)).toBe('alterada');
      expect((await linha(E)).autorizacao_versao).toBe(V11);
      // só desmarcar retira
      expect(await alterarOpiniao(E.P, entrada({ comentario: 'Outro texto.', autorizar: false, versao: V11 }), com11)).toBe('retirada');
      expect(await linha(E)).toMatchObject({ autorizacao_versao: null, mostrar_como: 'iniciais', nome_no_site: 'Ana S.' });
      // `manter` sem autorização de pé (retirada em outra aba) não autoriza de novo
      await alterarOpiniao(E.P, entrada({ comentario: 'Outro texto.', autorizar: 'on', mostrarComo: 'iniciais', manter: '1', versao: V11 }), com11);
      expect(await linha(E)).toMatchObject({ autorizacao_versao: null, mostrar_como: 'anonimo', nome_no_site: 'Paciente' });
      // versão fora do mapa nunca é gravada, mesmo "vigente"
      expect(await recusa(alterarOpiniao(E.P, entrada({ autorizar: 'on', versao: 'opiniao-publicar-7.0' }), { ...deps, versaoVigente: 'opiniao-publicar-7.0' }))).toEqual({ geral: MSG.textoMudou });
    } finally {
      delete mapa[V11];
    }
    expect(Object.keys(AUTORIZACAO_OPINIAO_TEXTOS)).toEqual([V10]);
  });

  it('sem o site mostrando opiniões, alterar mantém a autorização e o "Mostrar como" de antes (a tela não mostrou a caixa)', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
    const antes = await linha(E);
    await comoDono(sql`update site_profissional set opinioes_no_site = false where tenant_id = ${E.T.tenantId}`);
    await alterarOpiniao(E.P, entrada({ comentario: 'Só o texto.', autorizar: false, mostrarComo: 'anonimo' }), deps);
    const depois = await linha(E);
    expect(depois).toMatchObject({ comentario: 'Só o texto.', autorizacao_versao: AUTORIZACAO_OPINIAO_VERSAO, mostrar_como: 'iniciais', nome_no_site: 'Ana S.' });
    expect(depois.autorizou_publicar_em).toEqual(antes.autorizou_publicar_em);
  });

  it('SP-D67 também no alterarOpiniao que liga a autorização: versão diferente → a mensagem, nada muda', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada(), deps);
    expect(await recusa(alterarOpiniao(E.P, entrada({ comentario: 'Novo.', autorizar: 'on', versao: 'opiniao-publicar-0.1' }), deps))).toEqual({ geral: MSG.textoMudou });
    expect(await linha(E)).toMatchObject({ comentario: 'Atendimento atencioso.', autorizacao_versao: null, versao: 1 });
  });

  it('RN-577: alterarOpiniao recalcula nome_no_site pelo nome exibido de agora; mudar o nome no cadastro sem alterar não muda o gravado', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
    await nutri(E, sql`update patients set nome = 'Ana Ribeiro' where id = ${E.p}`);
    expect((await linha(E)).nome_no_site).toBe('Ana S.');
    await alterarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais' }), deps);
    expect(await linha(E)).toMatchObject({ nome_no_site: 'Ana R.', versao: 2, situacao: 'nova' });
  });

  it('retirar sem autorização e apagar sem opinião não falham com erro de banco; alterar sem opinião dá a mensagem', async () => {
    const E = await elegivel();
    expect(await recusa(retirarAutorizacao(E.P, deps))).toEqual({ geral: MSG.falhou });
    await apagarOpiniao(E.P, deps);
    expect(await recusa(alterarOpiniao(E.P, entrada(), deps))).toEqual({ geral: MSG.falhou });
    await enviarOpiniao(E.P, entrada(), deps);
    await retirarAutorizacao(E.P, deps); // já sem autorização: nada muda
    expect((await linha(E)).versao).toBe(1);
  });
});

describe('leituras: situacaoDoPortal sem auditRead, minhaOpiniao com (RN-598)', () => {
  it('abrir "Hoje" duas vezes (mural + situação) não grava nada no audit_log; minhaOpiniao grava um "ler" de opinioes', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada(), deps);
    const antes = (await auditoria(E)).length;
    const [t] = await app.db.select().from(tenants).where(eq(tenants.id, E.T.tenantId));
    for (let i = 0; i < 2; i++) {
      await situacaoDoPortal(E.P, deps);
      await muralDoPaciente(E.P, t, new Date(), app.db);
    }
    expect((await auditoria(E)).length).toBe(antes);
    const m = await minhaOpiniao(E.P, deps);
    expect(m.opiniao).toMatchObject({ nota: 4, comentario: 'Atendimento atencioso.', situacao: 'nova', resposta: null });
    const depois = await auditoria(E);
    expect(depois.slice(antes)).toEqual([{ acao: 'ler', entidade: 'opinioes', entidade_id: expect.any(String), patient_id: E.p }]);
  });

  it('sem opinião, minhaOpiniao não grava leitura', async () => {
    const E = await elegivel();
    const antes = (await auditoria(E)).length;
    expect((await minhaOpiniao(E.P, deps)).opiniao).toBeNull();
    expect((await auditoria(E)).length).toBe(antes);
  });

  it('RN-578: o mural de Hoje convida o elegível sem opinião; some com a opinião enviada; sem convite com o pedido desligado', async () => {
    const E = await elegivel();
    const [t] = await app.db.select().from(tenants).where(eq(tenants.id, E.T.tenantId));
    const tem = async () => (await muralDoPaciente(E.P, t, new Date(), app.db)).hoje.some((i) => i.tipo === 'opiniao');
    expect(await tem()).toBe(true);
    await enviarOpiniao(E.P, entrada(), deps);
    expect(await tem()).toBe(false);
    const D = await elegivel({ ativas: false });
    expect(await withTenant(D.P, (tx) => conviteDaOpiniao(tx, D.P, new Date()), app.db)).toEqual({ convidar: false, ultimoAtendimentoEm: null });
  });

  it('RN-581: com resposta, minhaOpiniao devolve o texto e a data — também com a opinião fora do site', async () => {
    const E = await elegivel({ noSite: false });
    await enviarOpiniao(E.P, entrada(), deps);
    await nutri(E, sql`update opinioes set resposta = 'Obrigada pela confiança.' where patient_id = ${E.p}`);
    const m = await minhaOpiniao(E.P, deps);
    expect(m.noSite).toBe(false);
    expect(m.opiniao?.resposta?.texto).toBe('Obrigada pela confiança.');
    expect(m.opiniao?.resposta?.em).toBeInstanceOf(Date);
    expect(m.nomeProfissional).toBe('Debby Silva'); // sem nome_profissional, o nome de exibição
  });
});

describe('concorrência com o pedido de exclusão atendido (RN-575, ordem paciente → opinião)', () => {
  /** Espera (até ~5 s) uma consulta parada numa trava; falha o teste se não chegar lá. */
  const esperarNaTrava = async (padrao: string) => {
    const limite = Date.now() + 5000;
    while (Date.now() < limite) {
      const { rows } = await owner.pool.query<{ n: number }>(`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query ilike $1`, [padrao]);
      if (rows[0].n > 0) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`nenhuma consulta esperando a trava: ${padrao}`);
  };

  afterEach(() => vi.restoreAllMocks());

  it('o envio que espera a trava do paciente é recusado depois do bloqueio, sem 40P01 e sem opinião', async () => {
    // banco M1: naTransacao converte toda falha em OpiniaoError — o espião prova que não houve 40P01 (nem falha de banco)
    const erros = vi.spyOn(logger, 'error');
    const E = await elegivel();
    const [pedido] = await withTenant(E.T.ctx, (tx) => tx.insert(privacyRequests).values({ tenantId: E.T.tenantId, patientId: E.p, tipo: 'exclusao', prazo: '2099-01-01' }).returning(), app.db);
    // segura o pedido aberto: atenderPedidoExclusao trava o paciente e para no pedido, com o paciente travado
    let liberar!: () => void;
    let segurou!: () => void;
    const solta = new Promise<void>((r) => (liberar = r));
    const segurando = new Promise<void>((r) => (segurou = r));
    const t0 = withTenant(E.T.ctx, async (tx) => {
      await tx.select({ id: privacyRequests.id }).from(privacyRequests).where(eq(privacyRequests.id, pedido.id)).for('update');
      segurou();
      await solta;
    }, app.db);
    await segurando;
    const exclusao = atenderPedidoExclusao(E.T.ctx, E.T.tenant, E.p, 'Ana Souza', { db: app.db, boss: await getBoss() });
    await esperarNaTrava('%"privacy_requests"%for update%');
    const envio = enviarOpiniao(E.P, entrada(), deps).then(() => null, (x: unknown) => x);
    await esperarNaTrava('%"patients"%for no key update%');
    liberar();
    await t0;
    await exclusao;
    const e = await envio;
    expect(e).toBeInstanceOf(OpiniaoError);
    expect((e as OpiniaoError).erros).toEqual({ geral: MSG.falhou });
    expect(await linha(E)).toBeUndefined();
    const codigos = erros.mock.calls.map((c) => (c[0] as { codigo?: unknown } | undefined)?.codigo);
    expect(codigos).not.toContain('40P01');
    expect(erros.mock.calls.filter((c) => c[1] === 'falha na opinião do paciente')).toEqual([]);
  });
});

describe('regra 3: a falha do banco não leva o comentário ao log', () => {
  let capturado: string[] = [];
  beforeEach(() => {
    capturado = [];
    const guardar = (...args: unknown[]) => {
      capturado.push(args.map((x) => (x instanceof Error ? `${x.name} ${x.message} ${String(x.stack)}` : JSON.stringify(x))).join(' '));
    };
    for (const nivel of ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const) vi.spyOn(logger, nivel).mockImplementation(guardar as never);
    for (const nivel of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, nivel).mockImplementation(guardar);
  });
  afterEach(() => vi.restoreAllMocks());

  it('envio com erro forçado (23514 com a linha na mensagem): OpiniaoError genérica, e o log só com o nome do erro e o código', async () => {
    const E = await elegivel();
    const falha = Object.assign(new Error('new row for relation "opinioes" violates check constraint — Failing row contains (Comentário Zuleika Prado)'), { code: '23514' });
    const quebrado = { transaction: async () => { throw falha; } } as unknown as Db;
    const e = await enviarOpiniao(E.P, entrada({ comentario: 'Comentário Zuleika Prado' }), { db: quebrado }).then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(OpiniaoError);
    expect((e as OpiniaoError).erros).toEqual({ geral: MSG.falhou });
    expect(`${(e as Error).message} ${String((e as Error).stack)}`).not.toMatch(/Zuleika|Prado/);
    const log = capturado.join('\n');
    expect(log).toMatch(/23514/); // controle positivo da captura
    expect(log).not.toMatch(/Zuleika|Prado|Failing row/);
  });
});

describe('textos versionados da autorização (SP-D67; normas, I2 e I3)', () => {
  it('a versão vigente está no mapa, com o nome profissional trocado; sem a promessa "ninguém vê seus dados de saúde"', () => {
    expect(AUTORIZACAO_OPINIAO_TEXTOS[AUTORIZACAO_OPINIAO_VERSAO]).toBeDefined();
    const p = textoDaAutorizacao(AUTORIZACAO_OPINIAO_VERSAO, 'Debby Silva')!;
    expect(p.join(' ')).toContain('no site profissional de Debby Silva');
    expect(p.join(' ')).not.toContain('{nome profissional}');
    expect(p.join(' ')).not.toMatch(/ningu[eé]m v[eê] (seu|seus) .*sa[uú]de/i);
    expect(p.join(' ')).toContain('O que você escrever aparece como está: não escreva informações de saúde.');
    expect(p.join(' ')).toContain('Quem conhece você pode reconhecer a sua opinião.');
    // normas I-1 (RN-582: a nota entra na média com ou sem autorização) e M-1 (sem presumir o gênero)
    expect(p[0]).toBe('Esta é uma autorização à parte do termo do app: sem ela, sua nota e seu comentário não aparecem no site; a nota só pode entrar na média, sem seu nome.');
    expect(p.join(' ')).not.toContain('não é usada na divulgação');
    expect(p[1]).toContain('a resposta de Debby Silva, se houver, só se Debby Silva decidir publicar.');
    expect(p.join(' ')).not.toContain('depois que ela ler');
    expect(p[3].endsWith('Retirar a autorização tira a opinião do site, mas a nota continua na média; apagar a opinião tira as duas.')).toBe(true);
    expect(rotuloDaVersao(AUTORIZACAO_OPINIAO_VERSAO)).toBe('Versão 1.0 · 24/11/2026');
    expect(rotuloDaVersao('opiniao-publicar-9.9')).toBeNull();
    expect(textoDaAutorizacao('opiniao-publicar-9.9', 'X')).toBeNull();
    for (const v of Object.keys(AUTORIZACAO_OPINIAO_TEXTOS)) expect(v).toMatch(/^opiniao-publicar-[0-9]+\.[0-9]+$/);
  });

  it('maiorDeIdade: 18 anos no dia, com 29/02 como o banco (hoje - 18 anos)', () => {
    expect(maiorDeIdade('2008-11-24', '2026-11-24')).toBe(true);
    expect(maiorDeIdade('2008-11-25', '2026-11-24')).toBe(false);
    expect(maiorDeIdade(null, '2026-11-24')).toBe(false);
    // 2028-02-29 - 18 anos = 2010-02-28 (fevereiro de 2010 não tem 29)
    expect(maiorDeIdade('2010-02-28', '2028-02-29')).toBe(true);
    expect(maiorDeIdade('2010-03-01', '2028-02-29')).toBe(false);
  });
});


/**
 * T8 — a parte da NUTRICIONISTA (US-564, US-567, US-568, RN-579, RN-581, RN-582, RN-598): lista, estatísticas, publicar, não
 * publicar, responder e configuração, sobre o banco da T4. A opinião é enviada pelo próprio paciente (o gatilho decide as datas).
 */
describe('opinioes — a nutricionista (T8)', () => {
  const doPaciente = async (E: Elegivel, extra: Partial<EntradaDaOpiniao> = {}) => {
    await enviarOpiniao(E.P, entrada({ autorizar: 'on', mostrarComo: 'iniciais', ...extra }), deps);
    return (await linha(E)) as { id: string; versao: number };
  };
  const auditados = (E: Elegivel, entidade: string) => comoDono(sql`select 1 from audit_log where tenant_id = ${E.T.tenantId} and entidade = ${entidade}`);

  it('RN-560: toda função do painel com papel diferente de `nutri` lança antes de abrir a transação', async () => {
    const E = await elegivel();
    const morto = { db: {} as Db }; // se abrisse a transação, o erro seria outro
    const id = randomUUID();
    const chamadas: [string, () => Promise<unknown>][] = [
      ['listar', () => listarOpinioes(E.P, 'nova', {}, morto)],
      ['estatisticas', () => estatisticasDasOpinioes(E.P, morto)],
      ['tela', () => carregarTelaDasOpinioes(E.P, 'nova', {}, morto)],
      ['publicar', () => publicarOpiniao(E.P, id, 1, morto)],
      ['nao publicar', () => naoPublicarOpiniao(E.P, id, 1, morto)],
      ['responder', () => responderOpiniao(E.P, id, 1, 'Obrigada!', morto)],
      ['apagar resposta', () => apagarResposta(E.P, id, morto)],
      ['config', () => salvarConfigDasOpinioes(E.P, { ativas: true, noSite: false, liAviso: false }, morto)],
      ['a pedido', () => apagarOpiniaoAPedido(E.P, id, 'email', morto)],
    ];
    for (const [nome, chamar] of chamadas) await expect(chamar(), nome).rejects.toThrow('site: só a sessão nutri');
    await expect(listarOpinioes({ ...E.T.ctx, role: 'worker' }, 'nova', {}, morto)).rejects.toThrow('site: só a sessão nutri');
  });

  it('a lista mostra só os campos da tela, "Novas" primeiro, sem gravar nada no Histórico de acessos (RN-598)', async () => {
    const E = await elegivel();
    await doPaciente(E, { comentario: 'Atendimento atencioso.' });
    const antes = await auditoria(E);
    const { itens, temMais } = await listarOpinioes(E.T.ctx, 'nova', {}, deps);
    const est = await estatisticasDasOpinioes(E.T.ctx, deps);
    await carregarTelaDasOpinioes(E.T.ctx, 'todas', {}, deps);
    expect(await auditoria(E)).toEqual(antes);
    expect(temMais).toBe(false);
    expect(itens).toHaveLength(1);
    expect(Object.keys(itens[0]).sort()).toEqual(
      ['autorizou', 'comentario', 'criadaEm', 'foraDoSite', 'id', 'mostrarComo', 'nomeNoSite', 'nomePaciente', 'nota', 'patientId', 'resposta', 'semAcesso', 'sinal', 'situacao', 'versao'].sort(),
    );
    expect(itens[0]).toMatchObject({ nota: 4, nomePaciente: 'Ana Souza', nomeNoSite: 'Ana S.', situacao: 'nova', autorizou: true, sinal: false, foraDoSite: null, semAcesso: false });
    expect(est).toMatchObject({ media: '4,0', total24: 1, totalGeral: 1 });
    expect((await listarOpinioes(E.T.ctx, 'publicada', {}, deps)).itens).toEqual([]);
  });

  it('publicar: sem autorização → recusa (sem 23514 cru); com sinal de resultado → recusa; ok → publicada, com o evento do Histórico e o aviso quando o site não mostra', async () => {
    const sem = await elegivel();
    const o1 = await doPaciente(sem, { autorizar: false });
    expect(await publicarOpiniao(sem.T.ctx, o1.id, o1.versao, deps)).toEqual({ ok: false, erro: 'sem_autorizacao' });
    expect((await linha(sem)).situacao).toBe('nova');

    const sinal = await elegivel();
    const o2 = await doPaciente(sinal, { comentario: 'Perdi 8 kg em dois meses.' });
    expect(await publicarOpiniao(sinal.T.ctx, o2.id, o2.versao, deps)).toEqual({ ok: false, erro: 'sinal' });
    expect((await listarOpinioes(sinal.T.ctx, 'nova', {}, deps)).itens[0]).toMatchObject({ sinal: true, autorizou: true });

    const bom = await elegivel();
    const o3 = await doPaciente(bom);
    expect(await publicarOpiniao(bom.T.ctx, o3.id, o3.versao, deps)).toEqual({ ok: true, foraDoSite: false });
    expect(await linha(bom)).toMatchObject({ situacao: 'publicada' });
    expect(await auditados(bom, 'opiniao_publicou')).toHaveLength(1);

    // com o site tirado do ar depois do envio, a opinião é publicada, mas só aparece quando o site voltar (a frase extra da tela)
    const fora = await elegivel();
    const o4 = await doPaciente(fora);
    await comoDono(sql`update site_profissional set publicado_em = null where tenant_id = ${fora.T.tenantId}`);
    expect(await publicarOpiniao(fora.T.ctx, o4.id, o4.versao, deps)).toEqual({ ok: true, foraDoSite: true });
  });

  it('não publicar: marca "não publicada", grava o evento e a nutricionista nunca edita nem apaga (DELETE direto → 42501)', async () => {
    const E = await elegivel();
    const o = await doPaciente(E);
    expect(await naoPublicarOpiniao(E.T.ctx, o.id, o.versao, deps)).toEqual({ ok: true, foraDoSite: false });
    expect(await linha(E)).toMatchObject({ situacao: 'nao_publicada' });
    expect(await auditados(E, 'opiniao_nao_publicou')).toHaveLength(1);
    await expect(nutri(E, sql`delete from opinioes`)).rejects.toThrow();
    expect(await linha(E)).toBeTruthy();
  });

  it('corrida: o paciente altera depois de a tela ler → publicar, não publicar e responder dão "mudou" e nada é gravado', async () => {
    const E = await elegivel();
    const o = await doPaciente(E, { comentario: 'Gostei.' });
    await alterarOpiniao(E.P, { ...entrada({ comentario: 'Perdi 8 kg!', autorizar: 'on', mostrarComo: 'iniciais', manter: 'on' }), versao: AUTORIZACAO_OPINIAO_VERSAO }, deps);
    expect(Number((await linha(E)).versao)).toBe(o.versao + 1);
    expect(await publicarOpiniao(E.T.ctx, o.id, o.versao, deps)).toEqual({ ok: false, erro: 'mudou' });
    expect(await naoPublicarOpiniao(E.T.ctx, o.id, o.versao, deps)).toEqual({ ok: false, erro: 'mudou' });
    expect(await responderOpiniao(E.T.ctx, o.id, o.versao, 'Obrigada!', deps)).toEqual({ ok: false, erro: 'mudou' });
    expect(await linha(E)).toMatchObject({ situacao: 'nova', resposta: null });
    expect(await auditados(E, 'opiniao_publicou')).toHaveLength(0);
    // opinião que não existe (apagada pelo paciente no meio): também "mudou"
    await apagarOpiniao(E.P, deps);
    expect(await publicarOpiniao(E.T.ctx, o.id, o.versao, deps)).toEqual({ ok: false, erro: 'mudou' });
  });

  it('responder (RN-581): sinal de resultado → recusa; termo de saúde → grava com o aviso; nome com "anônimo" → recusa; com iniciais → aviso; apagar resposta', async () => {
    const E = await elegivel();
    const o = await doPaciente(E);
    const r1 = await responderOpiniao(E.T.ctx, o.id, o.versao, 'Que bom que perdeu 5 kg!', deps);
    expect(r1).toMatchObject({ ok: false, erro: 'resultado' });
    expect((await linha(E)).resposta).toBeNull();
    const r2 = await responderOpiniao(E.T.ctx, o.id, o.versao, 'Cuidar do diabetes é um trabalho em equipe.', deps);
    expect(r2).toEqual({ ok: true, avisos: ['saude'], nomeNoSite: 'Ana S.' });
    expect(await linha(E)).toMatchObject({ resposta: 'Cuidar do diabetes é um trabalho em equipe.' });
    expect((await linha(E)).respondida_por).not.toBeNull();
    const r3 = await responderOpiniao(E.T.ctx, o.id, o.versao, 'Obrigada, Ana, até logo!', deps);
    expect(r3).toEqual({ ok: true, avisos: ['nome'], nomeNoSite: 'Ana S.' });
    expect(await responderOpiniao(E.T.ctx, o.id, o.versao, 'x'.repeat(601), deps)).toEqual({ ok: false, erro: 'tamanho' });
    expect(await apagarResposta(E.T.ctx, o.id, deps)).toEqual({ ok: true });
    expect(await linha(E)).toMatchObject({ resposta: null, respondida_por: null, respondida_em: null });

    const anon = await elegivel();
    const oa = await doPaciente(anon, { mostrarComo: 'anonimo' });
    expect(await responderOpiniao(anon.T.ctx, oa.id, oa.versao, 'Obrigada, Ana!', deps)).toEqual({ ok: false, erro: 'nome_anonimo' });
    expect((await linha(anon)).resposta).toBeNull();
    expect(await responderOpiniao(anon.T.ctx, oa.id, oa.versao, 'Obrigada pela confiança!', deps)).toMatchObject({ ok: true, avisos: [] });
  });

  it('regra 3: erro forçado ao responder não leva o texto digitado nem o nome ao log', async () => {
    const E = await elegivel();
    const o = await doPaciente(E);
    const morto = makeDb(inject('appDatabaseUrl'));
    await morto.pool.end();
    const espiao = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      const e = await responderOpiniao(E.T.ctx, o.id, o.versao, 'Segredo de Ana sobre diabetes', { db: morto.db }).then(() => null, (x: unknown) => x);
      expect(e).toBeInstanceOf(OpiniaoError);
      expect(espiao).toHaveBeenCalled();
      expect(JSON.stringify(espiao.mock.calls)).not.toMatch(/Segredo|Ana|diabetes/);
    } finally {
      espiao.mockRestore();
    }
  });

  it('estatísticas (RN-582): 24 meses menos um dia conta, mais um dia não; o total geral conta as duas; titular arquivado e sem conta ficam fora', async () => {
    const E = await elegivel();
    await doPaciente(E, { nota: '5' });
    const base = new Date('2026-12-04T12:00:00Z');
    await comoDono(sql`update opinioes set created_at = ${new Date(base.getTime() - 24 * 30.4 * 86400000 + 86400000).toISOString()} where tenant_id = ${E.T.tenantId}`);
    // 24 meses "calendário" menos um dia: dentro da janela
    await comoDono(sql`update opinioes set created_at = (${base.toISOString()}::timestamptz - interval '24 months' + interval '1 day') where tenant_id = ${E.T.tenantId}`);
    expect(await estatisticasDasOpinioes(E.T.ctx, { ...deps, agora: base })).toMatchObject({ media: '5,0', total24: 1, totalGeral: 1, porNota: { 5: 1, 4: 0, 3: 0, 2: 0, 1: 0 } });
    await comoDono(sql`update opinioes set created_at = (${base.toISOString()}::timestamptz - interval '24 months' - interval '1 day') where tenant_id = ${E.T.tenantId}`);
    expect(await estatisticasDasOpinioes(E.T.ctx, { ...deps, agora: base })).toMatchObject({ media: null, total24: 0, totalGeral: 1 });
    // titular arquivado: sai da média e do total
    await comoDono(sql`update opinioes set created_at = now() where tenant_id = ${E.T.tenantId}`);
    await comoDono(sql`update patients set status = 'arquivado' where id = ${E.p}`);
    expect(await estatisticasDasOpinioes(E.T.ctx, deps)).toMatchObject({ media: null, total24: 0, totalGeral: 0 });
    // ... mas a lista mostra a opinião, com o titular sem acesso (a pedido do titular, T9a)
    expect((await listarOpinioes(E.T.ctx, 'todas', {}, deps)).itens[0]).toMatchObject({ semAcesso: true });
  });

  it('titular menor de 18 anos ou sem data de nascimento: a opinião publicada e autorizada fica "fora do site" (selo); a média do painel não muda', async () => {
    const E = await elegivel();
    const o = await doPaciente(E);
    await publicarOpiniao(E.T.ctx, o.id, o.versao, deps);
    expect((await listarOpinioes(E.T.ctx, 'publicada', {}, deps)).itens[0].foraDoSite).toBeNull();
    await comoDono(sql`update patients set data_nascimento = current_date - interval '10 years' where id = ${E.p}`);
    expect((await listarOpinioes(E.T.ctx, 'publicada', {}, deps)).itens[0].foraDoSite).toBe('menor');
    // sem data de nascimento: o paciente da página pública (o único caso em que o CHECK deixa a data nula)
    const G = await elegivel({ paciente: { dataNascimento: null, sexo: null, origem: 'agendamento_publico' } });
    const og = await doPaciente(G).catch(() => null);
    expect(og).toBeNull(); // sem data, o gatilho nem deixa o paciente opinar (RN-574)
    await comoDono(sql`insert into opinioes (tenant_id, patient_id, nota, nome_no_site, autorizou_publicar_em, autorizacao_versao, situacao, moderada_em)
                       values (${G.T.tenantId}, ${G.p}, 5, 'Paciente', now(), 'opiniao-publicar-1.0', 'publicada', now())`);
    expect((await listarOpinioes(G.T.ctx, 'publicada', {}, deps)).itens[0].foraDoSite).toBe('sem_data');
    expect((await estatisticasDasOpinioes(E.T.ctx, deps)).total24).toBe(1);
  });

  it('configuração: "Mostrar no site" sem "Li o aviso" → recusa sem gravar; com ele grava a data uma vez; a linha do site nasce aqui', async () => {
    const T = await novoTenant(app.db);
    expect(await salvarConfigDasOpinioes(T.ctx, { ativas: true, noSite: true, liAviso: false }, deps)).toEqual({ ok: false, erro: 'aviso' });
    expect(await comoDono(sql`select 1 from site_profissional where tenant_id = ${T.tenantId}`)).toHaveLength(0);
    expect(await salvarConfigDasOpinioes(T.ctx, { ativas: true, noSite: false, liAviso: false }, deps)).toEqual({ ok: true });
    expect((await comoDono(sql`select opinioes_ativas, opinioes_no_site, opinioes_aviso_lido_em from site_profissional where tenant_id = ${T.tenantId}`))[0]).toMatchObject({ opinioes_ativas: true, opinioes_no_site: false, opinioes_aviso_lido_em: null });
    expect(await salvarConfigDasOpinioes(T.ctx, { ativas: true, noSite: true, liAviso: true }, deps)).toEqual({ ok: true });
    const lido = (await comoDono(sql`select opinioes_aviso_lido_em as e from site_profissional where tenant_id = ${T.tenantId}`))[0].e;
    expect(lido).not.toBeNull();
    await salvarConfigDasOpinioes(T.ctx, { ativas: false, noSite: true, liAviso: true }, deps);
    expect((await comoDono(sql`select opinioes_aviso_lido_em as e from site_profissional where tenant_id = ${T.tenantId}`))[0].e).toEqual(lido);
  });

  it('cartão "Opiniões novas" (RN-584): com 2 novas aparece (também com o pedido desligado); sem nenhuma, não', async () => {
    const E = await elegivel({ ativas: false });
    expect(await withTenant(E.T.ctx, (tx) => contarOpinioesNovasNaTransacao(tx), app.db)).toBeNull();
    await comoDono(sql`update site_profissional set opinioes_ativas = true where tenant_id = ${E.T.tenantId}`);
    await doPaciente(E);
    const F = await novoPaciente(app.db, E.T.ctx, {});
    expect(F.id).toBeTruthy();
    await comoDono(sql`insert into opinioes (tenant_id, patient_id, nota, nome_no_site) values (${E.T.tenantId}, ${F.id}, 3, 'Paciente')`);
    await comoDono(sql`update site_profissional set opinioes_ativas = false where tenant_id = ${E.T.tenantId}`);
    expect(await withTenant(E.T.ctx, (tx) => contarOpinioesNovasNaTransacao(tx), app.db)).toBe(2);
  });

  it('apagar a pedido (RN-580): só o titular sem acesso ao portal; o canal é de lista fechada; com acesso, recusa', async () => {
    const E = await elegivel();
    const o = await doPaciente(E);
    expect(await apagarOpiniaoAPedido(E.T.ctx, o.id, 'carta' as never, deps)).toEqual({ ok: false });
    await expect(apagarOpiniaoAPedido(E.T.ctx, o.id, 'email', deps)).rejects.toBeInstanceOf(OpiniaoError); // titular com acesso → 42501 do banco
    expect(await linha(E)).toBeTruthy();
    await comoDono(sql`update patients set status = 'arquivado' where id = ${E.p}`);
    expect(await apagarOpiniaoAPedido(E.T.ctx, o.id, 'whatsapp', deps)).toEqual({ ok: true });
    expect(await linha(E)).toBeUndefined();
    expect(await auditados(E, 'opiniao_apagada_a_pedido')).toHaveLength(1);
  });
});

describe('conferência do plano (Planos e Cobrança, E1-03: site_profissional)', () => {
  const MSG_GENERICA = MSG.falhou;

  it('ativa/essencial: o portal deixa de convidar, o link some, e enviar é recusado com a mensagem genérica sem gravar', async () => {
    const E = await elegivel();
    await definirAssinaturaDeTeste(app.db, E.T.tenantId, 'ativa', 'consultorio');
    expect(mostraLinkDaOpiniao(await situacaoDoPortal(E.P, deps))).toBe(true);
    expect((await withTenant(E.P, (tx) => conviteDaOpiniao(tx, E.P, new Date()), app.db)).convidar).toBe(true);
    await definirAssinaturaDeTeste(app.db, E.T.tenantId, 'ativa', 'essencial');
    expect(mostraLinkDaOpiniao(await situacaoDoPortal(E.P, deps))).toBe(false);
    expect((await withTenant(E.P, (tx) => conviteDaOpiniao(tx, E.P, new Date()), app.db)).convidar).toBe(false);
    expect(await recusa(enviarOpiniao(E.P, entrada(), deps))).toEqual({ geral: MSG_GENERICA });
    expect(await linha(E)).toBeUndefined();
  });

  it('ativa/essencial: alterar a opinião já dada é recusado; retirar a autorização e apagar continuam liberados (LGPD)', async () => {
    const E = await elegivel();
    await enviarOpiniao(E.P, entrada({ autorizar: 'on' }), deps);
    await definirAssinaturaDeTeste(app.db, E.T.tenantId, 'ativa', 'essencial');
    expect(await recusa(alterarOpiniao(E.P, entrada({ comentario: 'Mudei.' }), deps))).toEqual({ geral: MSG_GENERICA });
    expect((await linha(E)).comentario).toBe('Atendimento atencioso.');
    expect(mostraLinkDaOpiniao(await situacaoDoPortal(E.P, deps))).toBe(true); // tem opinião: o link segue para retirar/apagar
    await retirarAutorizacao(E.P, deps);
    expect((await linha(E)).autorizacao_versao).toBeNull();
    await apagarOpiniao(E.P, deps);
    expect(await linha(E)).toBeUndefined();
  });

  it('isenta continua passando: convida, envia e altera (nada muda para as contas atuais)', async () => {
    const E = await elegivel();
    await definirAssinaturaDeTeste(app.db, E.T.tenantId, 'isenta', null);
    expect((await withTenant(E.P, (tx) => conviteDaOpiniao(tx, E.P, new Date()), app.db)).convidar).toBe(true);
    await enviarOpiniao(E.P, entrada(), deps);
    await alterarOpiniao(E.P, entrada({ comentario: 'Mudei.' }), deps);
    expect((await linha(E)).comentario).toBe('Mudei.');
  });
});
