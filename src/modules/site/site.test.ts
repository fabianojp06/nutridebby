import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../test/planos';
import { RecursoForaDoPlano } from '@/modules/planos/recursos';
import { ESTILOS_DO_SITE as ESTILOS_DO_SCHEMA, siteProfissional, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { logger } from '@/lib/logger';
import sharp from 'sharp';
import { ESTILOS_DO_SITE, MSG_SITE } from './constantes';
import { trocarFotoDoSite } from './foto';
import { carregarSite, lerFormularioDoSite, perfilIncompleto, publicarSite, salvarSite, SiteError, SiteFalhaError, tirarDoAr, type EntradaDoSite } from './site';

/**
 * Plano 28 (US-560, US-562, RN-560 a RN-566, RN-569): o editor do site no módulo — só a sessão `nutri` (antes da
 * transação), a linha nasce no primeiro "Salvar", a validação (limites, repetição sem acento, hosts das redes, sinais de
 * resultado) recusa sem gravar, "Publicar site" salva e publica na mesma transação e exige CRN e nome profissional, e o
 * erro forçado não leva o texto digitado ao log (regra 3).
 */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());
const deps = { db: app.db };

const entrada = (extra: Partial<EntradaDoSite> = {}): EntradaDoSite => ({
  chamada: 'Nutricionista clínica e esportiva',
  apresentacao: 'Atendo adultos no consultório e on-line.',
  areas: ['Nutrição esportiva', 'Saúde da mulher'],
  formacao: ['Graduação em Nutrição — Universidade X (2015)'],
  links: { linkInstagram: '', linkFacebook: '', linkTiktok: '', linkYoutube: '', linkLinkedin: '', linkSite: '' },
  estilo: 'claro',
  indexavel: true,
  mostrarEmail: false,
  mostrarTelefone: false,
  mostrarWhatsapp: false,
  mostrarLocais: true,
  ...extra,
});
const links = (l: Partial<EntradaDoSite['links']>) => ({ ...entrada().links, ...l });
const linha = (T: TenantDeTeste) => withTenant(T.ctx, (tx) => tx.select().from(siteProfissional).where(eq(siteProfissional.tenantId, T.tenantId)), app.db).then((r) => r[0]);
const comPerfil = async (T: TenantDeTeste, perfil: { crn: string | null; nomeProfissional: string | null }) => {
  await app.db.update(tenants).set(perfil).where(eq(tenants.id, T.tenantId));
};
/** Espera (até ~5 s) o upsert de "Publicar" ficar parado numa trava; falha o teste se não chegar lá. */
const esperarUpsertNaTrava = async () => {
  const limite = Date.now() + 5000;
  while (Date.now() < limite) {
    const { rows } = await app.pool.query<{ n: number }>(
      `select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query ilike 'insert into "site_profissional"%'`,
    );
    if (rows[0].n > 0) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('o upsert de "Publicar" não chegou à trava da linha do site');
};
const recusa = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(SiteError);
  return (e as SiteError).erros;
};

describe('site profissional — módulo (RN-560 a RN-569)', () => {
  it('ESTILOS_DO_SITE das constantes (cliente) é a mesma lista do schema', () => {
    expect([...ESTILOS_DO_SITE]).toEqual([...ESTILOS_DO_SCHEMA]);
  });

  it('RN-560: só a sessão nutri — Error antes de abrir a transação', async () => {
    const T = await novoTenant(app.db);
    const paciente = { tenantId: T.tenantId, role: 'paciente' as const, patientId: randomUUID(), actorUserId: randomUUID() };
    const worker = { tenantId: T.tenantId, role: 'worker' as const };
    const nenhum = { query: vi.fn(), transaction: vi.fn() } as never; // um db que acusaria qualquer acesso
    for (const ctx of [paciente, worker, { tenantId: T.tenantId, role: 'publico' as const }]) {
      await expect(salvarSite(ctx, entrada(), { db: nenhum })).rejects.toThrow('site: só a sessão nutri');
      await expect(publicarSite(ctx, entrada(), { db: nenhum })).rejects.toThrow('site: só a sessão nutri');
      await expect(tirarDoAr(ctx, { db: nenhum })).rejects.toThrow('site: só a sessão nutri');
      await expect(carregarSite(ctx, { db: nenhum })).rejects.toThrow('site: só a sessão nutri');
    }
  });

  it('RN-561: sem linha, carregarSite devolve os padrões e não cria a linha; o primeiro "Salvar" cria', async () => {
    const T = await novoTenant(app.db);
    const c = await carregarSite(T.ctx, deps);
    expect(c.existe).toBe(false);
    expect(c.site).toMatchObject({ publicadoEm: null, estilo: 'claro', indexavel: true, chamada: '', apresentacao: '', areas: [], formacao: [], fotoPath: null });
    expect(await linha(T)).toBeUndefined();
    const r = await salvarSite(T.ctx, entrada({ estilo: 'verde', links: links({ linkInstagram: 'https://www.instagram.com/nutri.exemplo' }) }), deps);
    expect(r).toEqual({ publicado: false });
    const l = await linha(T);
    expect(l).toMatchObject({
      publicadoEm: null,
      estilo: 'verde',
      chamada: 'Nutricionista clínica e esportiva',
      areasAtuacao: ['Nutrição esportiva', 'Saúde da mulher'],
      formacao: ['Graduação em Nutrição — Universidade X (2015)'],
      linkInstagram: 'https://www.instagram.com/nutri.exemplo',
      linkFacebook: null,
    });
    // salvar de novo atualiza a mesma linha
    await salvarSite(T.ctx, entrada({ chamada: '  ', areas: [] }), deps);
    expect(await linha(T)).toMatchObject({ chamada: null, areasAtuacao: [] });
    expect((await carregarSite(T.ctx, deps)).existe).toBe(true);
  });

  it('RN-562/RN-563: limites, itens curtos, máximo de 8 e repetição sem acento nem maiúsculas — nada gravado', async () => {
    const T = await novoTenant(app.db);
    const erros = await recusa(
      salvarSite(
        T.ctx,
        entrada({
          chamada: 'x'.repeat(81),
          apresentacao: 'y'.repeat(1501),
          areas: ['Nutrição esportiva', 'NUTRICAO  ESPORTIVA', 'a'],
          formacao: Array.from({ length: 9 }, (_, i) => `Curso ${i + 1}`),
        }),
        deps,
      ),
    );
    expect(erros).toMatchObject({
      chamada: MSG_SITE.maximoCaracteres(80),
      apresentacao: MSG_SITE.maximoCaracteres(1500),
      'areas.1': MSG_SITE.itemRepetido,
      'areas.2': MSG_SITE.entreCaracteres(60),
      formacao: MSG_SITE.maximoItens,
    });
    expect(erros['areas.0']).toBeUndefined();
    expect(await linha(T)).toBeUndefined();
    // a contagem é por code point (um emoji conta 1, como o char_length do banco)
    await salvarSite(T.ctx, entrada({ chamada: '🌿'.repeat(80) }), deps);
    expect([...(await linha(T)).chamada!].length).toBe(80);
  });

  it('RN-564: o host de cada rede; https obrigatório; "Outro site" recusa o host do NutriDeby', async () => {
    const T = await novoTenant(app.db);
    const casos: [Partial<EntradaDoSite['links']>, Record<string, string>][] = [
      [{ linkInstagram: 'https://exemplo.com/perfil' }, { linkInstagram: 'Informe um endereço do Instagram (https://www.instagram.com/…).' }],
      [{ linkFacebook: 'https://www.instagram.com/x' }, { linkFacebook: MSG_SITE.linkDaRede('Facebook', 'https://www.facebook.com/…') }],
      [{ linkTiktok: 'https://tiktok.com.evil.example/@x' }, { linkTiktok: MSG_SITE.linkDaRede('TikTok', 'https://www.tiktok.com/@…') }],
      [{ linkYoutube: 'https://vimeo.com/x' }, { linkYoutube: MSG_SITE.linkDaRede('YouTube', 'https://www.youtube.com/…') }],
      [{ linkLinkedin: 'https://linkedin.example/in/x' }, { linkLinkedin: MSG_SITE.linkDaRede('LinkedIn', 'https://www.linkedin.com/in/…') }],
      [{ linkInstagram: 'http://www.instagram.com/x' }, { linkInstagram: MSG_SITE.linkHttps }],
      [{ linkSite: 'https://meu site.com' }, { linkSite: MSG_SITE.linkHttps }],
      [{ linkSite: `https://exemplo.com/${'a'.repeat(200)}` }, { linkSite: MSG_SITE.maximoCaracteres(200) }],
      [{ linkSite: 'https://localhost:3000/n/outra' }, { linkSite: MSG_SITE.linkDoNutriDeby }],
    ];
    for (const [l, esperado] of casos) expect(await recusa(salvarSite(T.ctx, entrada({ links: links(l) }), deps))).toEqual(esperado);
    expect(await linha(T)).toBeUndefined();
    await salvarSite(
      T.ctx,
      entrada({
        links: links({
          linkInstagram: 'https://instagram.com/a',
          linkFacebook: 'https://www.facebook.com/a',
          linkTiktok: 'https://www.tiktok.com/@a',
          linkYoutube: 'https://youtu.be/a',
          linkLinkedin: 'https://www.linkedin.com/in/a',
          linkSite: 'https://exemplo.com.br/sobre',
        }),
      }),
      deps,
    );
    expect(await linha(T)).toMatchObject({ linkYoutube: 'https://youtu.be/a', linkSite: 'https://exemplo.com.br/sobre' });
  });

  it('RN-566: texto com sinal de resultado é recusado em cada campo, com os trechos entre aspas, sem gravar', async () => {
    const T = await novoTenant(app.db);
    const erros = await recusa(
      salvarSite(
        T.ctx,
        entrada({
          chamada: 'Resultado garantido',
          apresentacao: 'Emagreça 10 kg em 2 meses, resultado garantido',
          areas: ['Nutrição esportiva', 'Antes e depois'],
          formacao: ['Curso: como perdi 8 quilos'],
        }),
        deps,
      ),
    );
    expect(erros).toEqual({
      chamada: MSG_SITE.resultado(['garantido']),
      apresentacao: 'O Código de Ética do nutricionista não permite prometer ou garantir resultado nem divulgar resultado de pacientes. Revise: “10 kg”, “garantido”.',
      'areas.1': MSG_SITE.resultado(['Antes e depois']),
      'formacao.0': MSG_SITE.resultado(['perdi', '8 quilos']),
    });
    expect(await linha(T)).toBeUndefined();
    // "Atendo com bioimpedância" passa no site (técnica, não resultado)
    await salvarSite(T.ctx, entrada({ apresentacao: 'Atendo com bioimpedância.' }), deps);
    expect((await linha(T)).apresentacao).toBe('Atendo com bioimpedância.');
  });

  it('RN-569: publicar sem CRN ou sem nome profissional não grava nada (nem o que veio no envio)', async () => {
    const T = await novoTenant(app.db);
    for (const perfil of [{ crn: null, nomeProfissional: 'Débora Silva' }, { crn: 'CRN-3 12345', nomeProfissional: null }]) {
      await comPerfil(T, perfil);
      expect(await recusa(publicarSite(T.ctx, entrada(), deps))).toEqual({ publicar: MSG_SITE.publicarSemPerfil });
      expect(await linha(T)).toBeUndefined();
    }
    // com uma linha que já existia: a recusa não troca o texto nem publica
    await salvarSite(T.ctx, entrada({ chamada: 'Antiga' }), deps);
    expect(await recusa(publicarSite(T.ctx, entrada({ chamada: 'Nova chamada' }), deps))).toEqual({ publicar: MSG_SITE.publicarSemPerfil });
    expect(await linha(T)).toMatchObject({ chamada: 'Antiga', publicadoEm: null });
  });

  it('RN-569 (SP-D45): publicar salva o que veio no envio e publica na mesma ação; salvar com o site no ar continua publicado; tirar do ar', async () => {
    const T = await novoTenant(app.db);
    await salvarSite(T.ctx, entrada({ chamada: 'Antiga' }), deps);
    await comPerfil(T, { crn: 'CRN-3 12345', nomeProfissional: 'Débora Silva' });
    await publicarSite(T.ctx, entrada({ chamada: 'Nova chamada' }), deps);
    const publicada = await linha(T);
    expect(publicada.chamada).toBe('Nova chamada');
    expect(publicada.publicadoEm).toBeInstanceOf(Date);
    expect(await salvarSite(T.ctx, entrada({ chamada: 'De novo' }), deps)).toEqual({ publicado: true });
    expect((await linha(T)).publicadoEm).toEqual(publicada.publicadoEm);
    await tirarDoAr(T.ctx, deps);
    expect(await linha(T)).toMatchObject({ publicadoEm: null, chamada: 'De novo' });
    // publicar direto, sem linha: cria e publica
    const U = await novoTenant(app.db);
    await comPerfil(U, { crn: 'CRN-3 99999', nomeProfissional: 'Outra Nutri' });
    await publicarSite(U.ctx, entrada(), deps);
    expect((await linha(U)).publicadoEm).toBeInstanceOf(Date);
    // texto com sinal: nem publica
    await tirarDoAr(U.ctx, deps);
    await recusa(publicarSite(U.ctx, entrada({ chamada: 'Cura garantida' }), deps));
    expect((await linha(U)).publicadoEm).toBeNull();
  });

  it('RN-569: o aviso "saiu do ar porque o CRN ou o nome profissional foi apagado" só com o site publicado e o Perfil incompleto', () => {
    const publicado = { publicadoEm: new Date() };
    const nome = 'Débora';
    expect(perfilIncompleto(publicado, { crn: null, nomeProfissional: nome })).toBe(true);
    expect(perfilIncompleto(publicado, { crn: '', nomeProfissional: nome })).toBe(true);
    expect(perfilIncompleto(publicado, { crn: 'CRN-3 1', nomeProfissional: null })).toBe(true);
    expect(perfilIncompleto(publicado, { crn: 'CRN-3 1', nomeProfissional: '  ' })).toBe(true);
    expect(perfilIncompleto(publicado, { crn: 'CRN-3 1', nomeProfissional: nome })).toBe(false);
    expect(perfilIncompleto({ publicadoEm: null }, { crn: null, nomeProfissional: null })).toBe(false);
  });

  it('RN-563: o formulário leva a lista em areas[]/formacao[] (com JS) ou a caixa de um item por linha (sem JS)', () => {
    const comJs = new FormData();
    comJs.set('chamada', ' Chamada ');
    comJs.set('areas_lista', '1');
    comJs.append('areas[]', 'Nutrição esportiva');
    comJs.append('areas[]', 'Saúde da mulher');
    comJs.set('formacao_texto', 'Graduação\n\n  Pós em esporte  \r\n');
    comJs.set('estilo', 'areia');
    comJs.set('indexavel', 'on');
    comJs.set('mostrarTelefone', 'on');
    comJs.set('linkSite', ' https://exemplo.com ');
    const e = lerFormularioDoSite(comJs);
    expect(e).toMatchObject({
      chamada: ' Chamada ',
      areas: ['Nutrição esportiva', 'Saúde da mulher'],
      formacao: ['Graduação', 'Pós em esporte'],
      estilo: 'areia',
      indexavel: true,
      mostrarTelefone: true,
      mostrarEmail: false,
    });
    expect(e.links.linkSite).toBe(' https://exemplo.com ');
    // a lista com JS esvaziada não cai na caixa de texto
    const vazia = new FormData();
    vazia.set('areas_lista', '1');
    vazia.set('areas_texto', 'não vale');
    expect(lerFormularioDoSite(vazia).areas).toEqual([]);
    // item em branco ("Acrescentar área" sem escrever) sai nos dois caminhos
    const brancos = new FormData();
    brancos.set('areas_lista', '1');
    for (const a of ['Nutrição esportiva', '', '   ', 'Saúde da mulher']) brancos.append('areas[]', a);
    brancos.set('formacao_texto', '\n  \nGraduação\n\t\n');
    expect(lerFormularioDoSite(brancos)).toMatchObject({ areas: ['Nutrição esportiva', 'Saúde da mulher'], formacao: ['Graduação'] });
  });

  it('ordem de travas (revisão de banco da T5, I1): "Publicar" ao mesmo tempo que a troca da foto parada entre a trava da linha e a cota — nenhum dos dois dá 40P01', async () => {
    const T = await novoTenant(app.db);
    await comPerfil(T, { crn: 'CRN-3 77777', nomeProfissional: 'Nutri da Trava' });
    await salvarSite(T.ctx, entrada(), deps);
    let travou!: () => void;
    let soltar!: () => void;
    const linhaTravada = new Promise<void>((r) => (travou = r));
    const sinal = new Promise<void>((r) => (soltar = r));
    const png = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2E7D32' } }).png().toBuffer();
    const foto = trocarFotoDoSite(T.ctx, png, {
      db: app.db,
      depoisDaTravaDaLinha: async () => {
        travou();
        await sinal;
      },
    });
    await linhaTravada;
    const publicar = publicarSite(T.ctx, entrada(), deps);
    // "Publicar" espera a linha do site (a foto a segura); na ordem antiga, já seguraria o tenant `for share`. Só solta a
    // foto quando o upsert de "Publicar" está de fato parado na trava (espera ativa em `pg_stat_activity`, com teto): um
    // tempo fixo podia soltar antes de "Publicar" chegar lá e passar mesmo na ordem antiga (falso verde).
    await esperarUpsertNaTrava();
    soltar();
    const [f, p] = await Promise.allSettled([foto, publicar]);
    expect(f.status === 'rejected' ? String((f.reason as { code?: string }).code ?? f.reason) : 'ok').toBe('ok');
    expect(p.status === 'rejected' ? String(p.reason) : 'ok').toBe('ok');
    const l = await linha(T);
    expect(l.publicadoEm).toBeInstanceOf(Date);
    expect(l.fotoPath).toMatch(new RegExp(`^${T.tenantId}/site_foto/`));
  });
});

describe('regra 3: o erro forçado não leva o texto ao log', () => {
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

  it('salvar e publicar num consultório que não existe (FK 23503): SiteFalhaError sem o texto, e o log só com o nome do erro e o código', async () => {
    const ctx = { tenantId: randomUUID(), role: 'nutri' as const, actorUserId: randomUUID(), ip: null };
    const texto = entrada({ chamada: 'Chamada Zuleika', apresentacao: 'Apresentação Prado', areas: ['Área Quixabeira'], formacao: ['Formação Juazeiro'] });
    for (const acao of [() => salvarSite(ctx, texto, deps), () => tirarDoAr(ctx, deps)]) {
      const e = await acao().then(() => null, (x: unknown) => x);
      if (e === null) continue; // tirarDoAr sem linha não falha (UPDATE de nada)
      expect(e).toBeInstanceOf(SiteFalhaError);
      expect(`${(e as Error).message} ${String((e as Error).stack)}`).not.toMatch(/Zuleika|Prado|Quixabeira|Juazeiro/);
    }
    const log = capturado.join('\n');
    expect(log).toMatch(/23503/); // o registro da falha existe, com o código (controle positivo da captura)
    expect(log).not.toMatch(/Zuleika|Prado|Quixabeira|Juazeiro|Failed query|params/i);
  });
});

describe('site profissional — conferência do plano (Planos e Cobrança, E1-03)', () => {
  const comPerfilCompleto = async (T: TenantDeTeste) => comPerfil(T, { crn: 'CRN-3 12345', nomeProfissional: 'Débora Silva' });

  it('ativa/essencial: não salva nem publica, nada é gravado; tirar do ar continua liberado', async () => {
    const T = await novoTenant(app.db);
    await comPerfilCompleto(T);
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'consultorio');
    await publicarSite(T.ctx, entrada(), deps);
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'essencial');
    await expect(salvarSite(T.ctx, entrada({ chamada: 'Outra chamada' }), deps)).rejects.toBeInstanceOf(RecursoForaDoPlano);
    await expect(publicarSite(T.ctx, entrada({ chamada: 'Outra chamada' }), deps)).rejects.toBeInstanceOf(RecursoForaDoPlano);
    expect((await linha(T))?.chamada).toBe('Nutricionista clínica e esportiva');
    await tirarDoAr(T.ctx, deps);
    expect((await linha(T))?.publicadoEm).toBeNull();
  });

  it('ativa/essencial sem linha: nenhuma linha nasce', async () => {
    const T = await novoTenant(app.db);
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'essencial');
    await expect(salvarSite(T.ctx, entrada(), deps)).rejects.toBeInstanceOf(RecursoForaDoPlano);
    expect(await linha(T)).toBeUndefined();
  });

  it('ativa/consultorio salva e publica; isenta continua passando (nada muda para as contas atuais)', async () => {
    for (const [estado, plano] of [['ativa', 'consultorio'], ['isenta', null]] as const) {
      const T = await novoTenant(app.db);
      await comPerfilCompleto(T);
      await definirAssinaturaDeTeste(app.db, T.tenantId, estado, plano);
      expect(await salvarSite(T.ctx, entrada(), deps)).toEqual({ publicado: false });
      await publicarSite(T.ctx, entrada(), deps);
      expect((await linha(T))?.publicadoEm).not.toBeNull();
    }
  });
});
