import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { eq, sql, type SQL } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../test/planos';
import { RecursoForaDoPlano } from '@/modules/planos/recursos';
import { tenants, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { COR_PADRAO } from '@/modules/plataforma/marca-constantes';
import { salvarLocal, arquivarLocal } from '@/modules/agenda/locais';
import { opinioesParaPrevia } from './opinioes';
import { carregarPreviaDoSite, carregarSitePublico, metadadosDoSite, type SitePublico } from './publico';
import { publicarSite, salvarSite, tirarDoAr, type EntradaDoSite } from './site';

/**
 * Plano 28 (US-563, RN-565, RN-570, RN-571, RN-573, RNF-560): o objeto público do site. Lido no contexto `publico` (a
 * RESTRICTIVE `site_so_publicado_ao_publico` só entrega a linha publicada), numa transação, com as chaves fechadas: sem
 * `patient_id`, sem e-mail de paciente, e os contatos com a chave desligada (ou sem o dado no Perfil) nem entram no objeto.
 * Sem CRN ou sem nome profissional não há site (a mesma condição de `perfilIncompleto` e das funções `app_opinioes_*`).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});
const deps = { db: app.db };

const PERFIL = { crn: 'CRN-3 12345', nomeProfissional: 'Débora Silva', agendamentoPublicoAtivo: true };
const entrada = (extra: Partial<EntradaDoSite> = {}): EntradaDoSite => ({
  chamada: 'Nutricionista clínica e esportiva',
  apresentacao: 'Atendo adultos no consultório e on-line.',
  areas: ['Nutrição esportiva', 'Saúde da mulher'],
  formacao: ['Graduação em Nutrição — Universidade X (2015)'],
  links: { linkInstagram: 'https://www.instagram.com/nutri.exemplo', linkFacebook: '', linkTiktok: '', linkYoutube: '', linkLinkedin: '', linkSite: 'https://exemplo.com.br/sobre' },
  estilo: 'verde',
  indexavel: true,
  mostrarEmail: false,
  mostrarTelefone: false,
  mostrarWhatsapp: false,
  mostrarLocais: true,
  ...extra,
});

async function consultorio(perfil: Partial<typeof tenants.$inferInsert> = PERFIL): Promise<TenantDeTeste & { slug: string }> {
  const T = await novoTenant(app.db);
  const [t] = await app.db.update(tenants).set(perfil).where(eq(tenants.id, T.tenantId)).returning({ slug: tenants.slug });
  return { ...T, slug: t.slug };
}
async function publicado(extra: Partial<EntradaDoSite> = {}, perfil: Partial<typeof tenants.$inferInsert> = {}) {
  const T = await consultorio({ ...PERFIL, ...perfil });
  await publicarSite(T.ctx, entrada(extra), deps);
  return T;
}
const CHAVES = ['apresentacao', 'areas', 'chamada', 'contatos', 'cor', 'crn', 'estilo', 'formacao', 'fotoPath', 'indexavel', 'locais', 'nome', 'opinioes', 'redes', 'tenantId'];

describe('carregarSitePublico (RN-570, chaves fechadas)', () => {
  it('site publicado: o objeto tem só as chaves do site, com os valores salvos e os do Perfil', async () => {
    const T = await publicado();
    const s = (await carregarSitePublico(T.slug, deps))!;
    expect(Object.keys(s).sort()).toEqual(CHAVES);
    expect(s).toMatchObject({
      tenantId: T.tenantId,
      nome: 'Débora Silva',
      crn: 'CRN-3 12345',
      cor: COR_PADRAO,
      estilo: 'verde',
      indexavel: true,
      fotoPath: null,
      chamada: 'Nutricionista clínica e esportiva',
      apresentacao: 'Atendo adultos no consultório e on-line.',
      areas: ['Nutrição esportiva', 'Saúde da mulher'],
      formacao: ['Graduação em Nutrição — Universidade X (2015)'],
      contatos: {},
    });
    // as redes vazias não entram; a ordem é a da tela
    expect(s.redes).toEqual([
      { campo: 'linkInstagram', rotulo: 'Instagram', url: 'https://www.instagram.com/nutri.exemplo' },
      { campo: 'linkSite', rotulo: 'Outro site', url: 'https://exemplo.com.br/sobre' },
    ]);
    for (const r of s.redes) expect(Object.keys(r).sort()).toEqual(['campo', 'rotulo', 'url']);
  });

  it('nunca patient_id nem e-mail de paciente (nem com pacientes no consultório)', async () => {
    const T = await publicado({ mostrarEmail: true }, { contatoEmail: 'contato@consultorio.com.br' });
    const p = await novoPaciente(app.db, T.ctx, { email: `paciente-${randomUUID().slice(0, 8)}@ex.com` });
    const json = JSON.stringify(await carregarSitePublico(T.slug, deps));
    expect(json).not.toMatch(/patient/i);
    expect(json).not.toContain(p.id);
    expect(json).not.toContain(p.email!);
    expect(json).toContain('contato@consultorio.com.br');
  });

  it('não publicado (sem linha, ou tirado do ar) → null: a página de hoje', async () => {
    const semLinha = await consultorio();
    expect(await carregarSitePublico(semLinha.slug, deps)).toBeNull();
    const rascunho = await consultorio();
    await salvarSite(rascunho.ctx, entrada(), deps);
    expect(await carregarSitePublico(rascunho.slug, deps)).toBeNull();
    const T = await publicado();
    await tirarDoAr(T.ctx, deps);
    expect(await carregarSitePublico(T.slug, deps)).toBeNull();
  });

  it('sem CRN ou sem nome profissional → null, mesmo publicado (a condição de perfilIncompleto)', async () => {
    const semCrn = await publicado();
    await app.db.update(tenants).set({ crn: null }).where(eq(tenants.id, semCrn.tenantId));
    expect(await carregarSitePublico(semCrn.slug, deps)).toBeNull();
    const crnEmBranco = await publicado();
    await app.db.update(tenants).set({ crn: '   ' }).where(eq(tenants.id, crnEmBranco.tenantId));
    expect(await carregarSitePublico(crnEmBranco.slug, deps)).toBeNull();
    const semNome = await publicado();
    await app.db.update(tenants).set({ nomeProfissional: null }).where(eq(tenants.id, semNome.tenantId));
    expect(await carregarSitePublico(semNome.slug, deps)).toBeNull();
  });

  it('consultório suspenso → null (a página mostra "conta indisponível", como hoje); slug inexistente ou inválido → null', async () => {
    const T = await publicado();
    await app.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, T.tenantId));
    expect(await carregarSitePublico(T.slug, deps)).toBeNull();
    expect(await carregarSitePublico('nao-existe-28', deps)).toBeNull();
    expect(await carregarSitePublico('../x', deps)).toBeNull();
  });

  it('RN-565: com as chaves desligadas, o e-mail e o telefone do Perfil nem entram no objeto', async () => {
    const T = await publicado({}, { contatoEmail: 'contato@consultorio.com.br', contatoTelefoneE164: '+5511912345678' });
    const s = (await carregarSitePublico(T.slug, deps))!;
    expect(s.contatos).toEqual({});
    const json = JSON.stringify(s);
    expect(json).not.toContain('contato@consultorio.com.br');
    expect(json).not.toContain('912345678');
  });

  it('RN-565: com a chave ligada e sem o dado no Perfil, o contato não entra', async () => {
    const T = await publicado({ mostrarEmail: true, mostrarTelefone: true, mostrarWhatsapp: true }, { contatoEmail: null, contatoTelefoneE164: null });
    expect((await carregarSitePublico(T.slug, deps))!.contatos).toEqual({});
  });

  it('RN-565: com as chaves ligadas, e-mail, telefone e o WhatsApp como https://wa.me/{número}, sem texto pronto', async () => {
    const T = await publicado({ mostrarEmail: true, mostrarTelefone: true, mostrarWhatsapp: true }, { contatoEmail: 'contato@consultorio.com.br', contatoTelefoneE164: '+5511912345678' });
    const { contatos } = (await carregarSitePublico(T.slug, deps))!;
    expect(contatos).toEqual({ email: 'contato@consultorio.com.br', telefone: '+5511912345678', whatsapp: 'https://wa.me/5511912345678' });
    expect(contatos.whatsapp).not.toContain('?');
    // só o WhatsApp: o telefone não entra
    const W = await publicado({ mostrarWhatsapp: true }, { contatoTelefoneE164: '+5511912345678' });
    expect((await carregarSitePublico(W.slug, deps))!.contatos).toEqual({ whatsapp: 'https://wa.me/5511912345678' });
  });

  it('a cor do consultório vem do Perfil (sem cor, a padrão)', async () => {
    const T = await publicado({}, { corPrimaria: '#7a2e8a' });
    expect((await carregarSitePublico(T.slug, deps))!.cor).toBe('#7a2e8a');
  });

  it('RNF-560: uma transação por chamada, no contexto publico', async () => {
    const T = await publicado();
    const transacao = vi.spyOn(app.db, 'transaction');
    try {
      await carregarSitePublico(T.slug, deps);
      expect(transacao).toHaveBeenCalledTimes(1);
    } finally {
      transacao.mockRestore();
    }
  });

  it('RNF-560: a página e o generateMetadata leem pelo mesmo cache() do React (uma transação por requisição)', () => {
    const src = readFileSync('src/modules/site/publico.ts', 'utf8');
    expect(src).toMatch(/export const sitePublicoDaRequisicao = cache\(\(slug: string\) => carregarSitePublico\(slug\)\)/);
    const pagina = readFileSync('src/app/n/[slug]/page.tsx', 'utf8');
    expect(pagina).toMatch(/export const dynamic = 'force-dynamic'/);
    expect(pagina).not.toMatch(/export const metadata\b/);
    // o generateMetadata e a página chamam sitePublicoDaRequisicao; ninguém em src/app chama carregarSitePublico direto
    expect(pagina.slice(pagina.indexOf('export async function generateMetadata'))).toMatch(/sitePublicoDaRequisicao\(/);
    expect(pagina.slice(pagina.indexOf('export default async function'))).toMatch(/sitePublicoDaRequisicao\(/);
    expect(pagina).not.toMatch(/\bcarregarSitePublico\b/);
  });
});

describe('metadadosDoSite (RN-571)', () => {
  const site = (extra: Partial<SitePublico> = {}): SitePublico => ({
    tenantId: randomUUID(),
    nome: 'Débora Silva',
    crn: 'CRN-3 12345',
    cor: COR_PADRAO,
    estilo: 'claro',
    indexavel: true,
    fotoPath: null,
    chamada: 'Nutricionista clínica e esportiva',
    apresentacao: null,
    areas: [],
    formacao: [],
    redes: [],
    contatos: {},
    opinioes: { media: null, total: null, itens: [] },
    locais: [],
    ...extra,
  });

  it('título "{nome profissional} · Nutricionista" e descrição = chamada; indexável → sem robots', () => {
    expect(metadadosDoSite(site())).toEqual({ title: 'Débora Silva · Nutricionista', description: 'Nutricionista clínica e esportiva' });
  });

  it('sem chamada: os primeiros 155 caracteres da apresentação (por code point, com os espaços juntados)', () => {
    const longa = `Atendo adultos.\n\n${'a'.repeat(200)}`;
    const m = metadadosDoSite(site({ chamada: null, apresentacao: longa }));
    expect([...String(m.description)]).toHaveLength(155);
    expect(String(m.description)).toMatch(/^Atendo adultos\. a+$/);
    expect(metadadosDoSite(site({ chamada: null, apresentacao: null })).description).toBeUndefined();
  });

  it('"Deixar o Google encontrar este site" desmarcado → noindex; a prévia é sempre noindex', () => {
    expect(metadadosDoSite(site({ indexavel: false })).robots).toEqual({ index: false });
    expect(metadadosDoSite(site(), { previa: true }).robots).toEqual({ index: false });
  });
});

describe('carregarPreviaDoSite (US-562)', () => {
  it('só a sessão nutri: Error antes de abrir a transação', async () => {
    const T = await consultorio();
    const nenhum = { query: vi.fn(), transaction: vi.fn() } as never;
    for (const ctx of [
      { tenantId: T.tenantId, role: 'publico' as const },
      { tenantId: T.tenantId, role: 'worker' as const },
      { tenantId: T.tenantId, role: 'paciente' as const, patientId: randomUUID(), actorUserId: randomUUID() },
    ]) {
      await expect(carregarPreviaDoSite(ctx, { db: nenhum })).rejects.toThrow('site: só a sessão nutri');
    }
  });

  it('mostra o que está salvo, publicado ou não, com as mesmas chaves do público', async () => {
    const T = await consultorio({ ...PERFIL, contatoEmail: 'contato@consultorio.com.br' });
    await salvarSite(T.ctx, entrada({ mostrarEmail: true }), deps);
    const p = await carregarPreviaDoSite(T.ctx, deps);
    expect(Object.keys(p.site).sort()).toEqual(CHAVES);
    expect(p).toMatchObject({ perfilCompleto: true, agendamento: true, site: { chamada: 'Nutricionista clínica e esportiva', contatos: { email: 'contato@consultorio.com.br' } } });
    // publicada, a prévia e o público devolvem o mesmo objeto
    await publicarSite(T.ctx, entrada({ mostrarEmail: true }), deps);
    expect((await carregarPreviaDoSite(T.ctx, deps)).site).toEqual(await carregarSitePublico(T.slug, deps));
  });

  it('sem linha: os padrões; sem CRN, perfilCompleto falso e o nome de exibição no lugar do nome profissional', async () => {
    const T = await consultorio({ crn: null, nomeProfissional: null, agendamentoPublicoAtivo: false });
    const p = await carregarPreviaDoSite(T.ctx, deps);
    expect(p.perfilCompleto).toBe(false);
    expect(p.agendamento).toBe(false);
    expect(p.site).toMatchObject({ nome: T.tenant.nomeExibicao, crn: '', estilo: 'claro', indexavel: true, chamada: null, apresentacao: null, areas: [], formacao: [], redes: [], contatos: {} });
  });
});


/**
 * T9b (US-569, RN-582, SP-D40, item 23): as opiniões no objeto do site — só pelas funções de projeção (o `publico` não lê
 * `opinioes`) e, na prévia, por `opinioesParaPrevia`. Semente pelo dono (contexto vazio: o gatilho deixa as datas e a moderação).
 */
describe('Onde atendo (T10a, RN-572, SP-D74)', () => {
  type Ctx = Awaited<ReturnType<typeof consultorio>>['ctx'];
  const local = (ctx: Ctx, input: Record<string, unknown>) => salvarLocal(ctx, null, input, deps);

  it('só os locais com agendamento pelo paciente, na ordem da projeção; endereço só com "Mostrar o endereço"; online como "{nome} · Online"', async () => {
    const T = await consultorio();
    await local(T.ctx, { nome: 'Clínica Centro', tipo: 'presencial', cidade: 'São Paulo', endereco: 'Rua A, 10', mostrarEndereco: 'on', agendamentoOnline: 'on' });
    await local(T.ctx, { nome: 'Consultório Norte', tipo: 'presencial', cidade: 'Campinas', endereco: 'Rua B, 20', agendamentoOnline: 'on' });
    await local(T.ctx, { nome: 'Sala interna', tipo: 'presencial', cidade: 'Santos', endereco: 'Rua C, 30', mostrarEndereco: 'on' }); // sem agendamento: fora
    await local(T.ctx, { nome: 'Teleconsulta', tipo: 'online', linkSala: 'https://meet.exemplo.com/sala-secreta', agendamentoOnline: 'on' });
    await publicarSite(T.ctx, entrada(), deps);
    const s = (await carregarSitePublico(T.slug, deps))!;
    expect(s.locais).toEqual([
      { nome: 'Clínica Centro', cidade: 'São Paulo', endereco: 'Rua A, 10' },
      { nome: 'Consultório Norte', cidade: 'Campinas', endereco: null },
      { nome: 'Teleconsulta · Online', cidade: null, endereco: null },
    ]);
    // chaves fechadas: nunca o link da sala, nem o nome do local sem agendamento
    const json = JSON.stringify(s);
    expect(json).not.toContain('sala-secreta');
    expect(json).not.toContain('Sala interna');
    expect(json).not.toContain('Santos');
    for (const l of s.locais) expect(Object.keys(l).sort()).toEqual(['cidade', 'endereco', 'nome']);
  });

  it('local arquivado não aparece', async () => {
    const T = await consultorio();
    await local(T.ctx, { nome: 'Clínica Nova', tipo: 'presencial', cidade: 'Niterói', agendamentoOnline: 'on' }); // o primeiro vira o principal
    const a = await local(T.ctx, { nome: 'Clínica Antiga', tipo: 'presencial', cidade: 'Rio', endereco: 'Rua D', mostrarEndereco: 'on', agendamentoOnline: 'on' });
    await arquivarLocal(T.ctx, a.id, deps);
    await publicarSite(T.ctx, entrada(), deps);
    expect((await carregarSitePublico(T.slug, deps))!.locais.map((l) => l.nome)).toEqual(['Clínica Nova']);
  });

  it('chave "Mostrar onde atendo" desligada → a seção some; sem a linha do site, o padrão é ligada', async () => {
    const T = await consultorio();
    await local(T.ctx, { nome: 'Clínica Centro', tipo: 'presencial', cidade: 'São Paulo', agendamentoOnline: 'on' });
    await publicarSite(T.ctx, entrada({ mostrarLocais: false }), deps);
    expect((await carregarSitePublico(T.slug, deps))!.locais).toEqual([]);
    await salvarSite(T.ctx, entrada({ mostrarLocais: true }), deps);
    expect((await carregarSitePublico(T.slug, deps))!.locais).toHaveLength(1);
    const semLinha = await consultorio();
    await local(semLinha.ctx, { nome: 'Outro', tipo: 'presencial', cidade: 'Recife', agendamentoOnline: 'on' });
    expect((await carregarPreviaDoSite(semLinha.ctx, deps)).site.locais).toHaveLength(1);
  });

  it('prévia × público: o mesmo objeto de locais; nenhuma consulta a audit_log', async () => {
    const T = await consultorio();
    await local(T.ctx, { nome: 'Clínica Centro', tipo: 'presencial', cidade: 'São Paulo', endereco: 'Rua A, 10', mostrarEndereco: 'on', agendamentoOnline: 'on' });
    await local(T.ctx, { nome: 'Teleconsulta', tipo: 'online', linkSala: 'https://meet.exemplo.com/x', agendamentoOnline: 'on' });
    await local(T.ctx, { nome: 'Só interno', tipo: 'presencial', cidade: 'Y', endereco: 'Z' });
    await publicarSite(T.ctx, entrada(), deps);
    const total = async () => ((await owner.db.execute<{ n: number }>(sql`select count(*)::int as n from audit_log where tenant_id = ${T.tenantId}`)).rows[0]).n;
    const antes = await total();
    const previa = (await carregarPreviaDoSite(T.ctx, deps)).site;
    expect(previa.locais).toEqual((await carregarSitePublico(T.slug, deps))!.locais);
    expect(previa.locais).toHaveLength(2);
    expect(await total()).toBe(antes);
  });
});

describe('as opiniões no site (US-569)', () => {
  const comoDono = async (q: SQL) => (await owner.db.execute(q)).rows as Record<string, unknown>[];
  type Op = { nota?: number; comentario?: string | null; nome?: string; publicada?: boolean; autorizada?: boolean; resposta?: string; moderada?: string; paciente?: Parameters<typeof novoPaciente>[2]; semConta?: boolean };
  async function opiniao(T: TenantDeTeste, o: Op = {}) {
    const conta = randomUUID();
    if (!o.semConta) await app.db.insert(user).values({ id: conta, name: 'Paciente Teste', email: `site-${conta.slice(0, 8)}@teste.dev`, appRole: 'paciente' });
    const p = await novoPaciente(app.db, T.ctx, { ...(o.semConta ? {} : { userId: conta }), ...o.paciente });
    const publicada = o.publicada ?? true;
    const autorizada = o.autorizada ?? true;
    await comoDono(
      sql`insert into opinioes (tenant_id, patient_id, nota, comentario, autorizou_publicar_em, autorizacao_versao, nome_no_site, situacao, moderada_em, resposta, respondida_por, respondida_em)
          values (${T.tenantId}, ${p.id}, ${o.nota ?? 5}, ${o.comentario === undefined ? 'Atendimento atencioso.' : o.comentario}, ${autorizada ? sql`now()` : sql`null`}, ${autorizada ? 'opiniao-publicar-1.0' : null},
                  ${o.nome ?? 'Ana S.'}, ${publicada ? 'publicada' : 'nova'}, ${publicada ? sql`${o.moderada ?? '2026-11-20T12:00:00Z'}::timestamptz` : sql`null`},
                  ${o.resposta ?? null}, ${o.resposta ? sql`gen_random_uuid()` : sql`null`}, ${o.resposta ? sql`now()` : sql`null`})`,
    );
    return p.id;
  }
  /** O CHECK `patients_nascimento_e_sexo` só aceita data nula com `origem = 'agendamento_publico'`. */
  const SEM_DATA = { dataNascimento: null, sexo: null, origem: 'agendamento_publico' } as const;
  async function comOpinioesNoSite(extra: Partial<EntradaDoSite> = {}) {
    const T = await publicado(extra);
    await comoDono(sql`update site_profissional set opinioes_ativas = true, opinioes_no_site = true, opinioes_aviso_lido_em = now() where tenant_id = ${T.tenantId}`);
    return T;
  }

  it('limiar: com 4 notas, só as opiniões publicadas e nenhuma média; com 5, a média (uma casa, vírgula) e o total', async () => {
    const T = await comOpinioesNoSite();
    for (const nota of [5, 4, 5, 4]) await opiniao(T, { nota, publicada: nota === 5 });
    const s4 = (await carregarSitePublico(T.slug, deps))!;
    expect(s4.opinioes.media).toBeNull();
    expect(s4.opinioes.total).toBeNull();
    expect(s4.opinioes.itens).toHaveLength(2);
    await opiniao(T, { nota: 4, publicada: false });
    const s5 = (await carregarSitePublico(T.slug, deps))!;
    expect(s5.opinioes).toMatchObject({ media: '4,4', total: 5 });
    expect(s5.opinioes.itens).toHaveLength(2); // a média conta todas as notas; a lista, só as publicadas
  });

  it('chaves fechadas (nota, comentário, nome, mês e resposta), ordem pela moderação mais nova e no máximo 6', async () => {
    const T = await comOpinioesNoSite();
    for (let i = 0; i < 8; i++) await opiniao(T, { nome: `Paciente ${i}`, moderada: `2026-11-${10 + i}T12:00:00Z`, ...(i === 7 ? { resposta: 'Obrigada!' } : {}) });
    const { itens } = (await carregarSitePublico(T.slug, deps))!.opinioes;
    expect(itens).toHaveLength(6);
    expect(itens.map((o) => o.nome)).toEqual(['Paciente 7', 'Paciente 6', 'Paciente 5', 'Paciente 4', 'Paciente 3', 'Paciente 2']);
    expect(Object.keys(itens[0]).sort()).toEqual(['comentario', 'mes', 'nome', 'nota', 'resposta']);
    expect(itens[0]).toMatchObject({ resposta: 'Obrigada!', nota: 5 });
    expect(itens[0].mes).toMatch(/^\d{4}-\d{2}$/);
  });

  it('sem autorização, titular arquivado ou sem conta: fora do site e da média (SP-D40)', async () => {
    const T = await comOpinioesNoSite();
    await opiniao(T);
    await opiniao(T, { autorizada: false, publicada: false });
    const arquivado = await opiniao(T, { nome: 'Arquivado' });
    await comoDono(sql`update patients set status = 'arquivado' where id = ${arquivado}`);
    await opiniao(T, { nome: 'Sem conta', semConta: true });
    const { itens } = (await carregarSitePublico(T.slug, deps))!.opinioes;
    expect(itens.map((o) => o.nome)).toEqual(['Ana S.']);
  });

  it('titular menor de 18 anos ou sem data de nascimento: fora do site e da média, sem apagar; volta com a data corrigida (item 23)', async () => {
    const T = await comOpinioesNoSite();
    for (let i = 0; i < 4; i++) await opiniao(T, { publicada: false });
    const menor = await opiniao(T, { nome: 'Menor' });
    expect((await carregarSitePublico(T.slug, deps))!.opinioes).toMatchObject({ media: '5,0', total: 5 });
    await comoDono(sql`update patients set data_nascimento = current_date - interval '10 years' where id = ${menor}`);
    const fora = (await carregarSitePublico(T.slug, deps))!.opinioes;
    expect(fora.itens).toEqual([]);
    expect(fora.media).toBeNull(); // 4 notas: abaixo do limiar
    expect(await comoDono(sql`select 1 from opinioes where patient_id = ${menor}`)).toHaveLength(1);
    await comoDono(sql`update patients set data_nascimento = '1990-05-05' where id = ${menor}`);
    expect((await carregarSitePublico(T.slug, deps))!.opinioes).toMatchObject({ media: '5,0', total: 5 });
    // sem data de nascimento (paciente da página pública, o único caso em que o CHECK deixa a data nula): fora do site
    const T2 = await comOpinioesNoSite();
    await opiniao(T2, { nome: 'Sem data', paciente: SEM_DATA });
    expect((await carregarSitePublico(T2.slug, deps))!.opinioes.itens).toEqual([]);
  });

  it('com "Mostrar opiniões no site" desligada, ou o site não publicado: nenhuma opinião no objeto', async () => {
    const T = await comOpinioesNoSite();
    for (let i = 0; i < 5; i++) await opiniao(T);
    await comoDono(sql`update site_profissional set opinioes_no_site = false where tenant_id = ${T.tenantId}`);
    expect((await carregarSitePublico(T.slug, deps))!.opinioes).toEqual({ media: null, total: null, itens: [] });
  });

  it('prévia × público: o mesmo objeto sobre a mesma semente (com um titular menor e um sem data semeados); `opinioesParaPrevia` não grava no audit_log', async () => {
    const T = await comOpinioesNoSite();
    for (let i = 0; i < 5; i++) await opiniao(T, { nome: `Nome ${i}`, nota: 3 + (i % 3), moderada: `2026-11-${10 + i}T12:00:00Z`, ...(i === 1 ? { resposta: 'Obrigada pela confiança!' } : {}) });
    const menor = await opiniao(T, { nome: 'Menor' });
    await comoDono(sql`update patients set data_nascimento = current_date - interval '9 years' where id = ${menor}`);
    await opiniao(T, { nome: 'Sem data', paciente: SEM_DATA });
    const antes = await comoDono(sql`select count(*)::int as n from audit_log where tenant_id = ${T.tenantId}`);
    const publico = (await carregarSitePublico(T.slug, deps))!;
    const previa = await carregarPreviaDoSite(T.ctx, deps);
    expect(previa.site.opinioes).toEqual(publico.opinioes);
    expect(publico.opinioes.itens.map((o) => o.nome)).not.toContain('Menor');
    expect(publico.opinioes.itens.map((o) => o.nome)).not.toContain('Sem data');
    expect(await withTenant(T.ctx, (tx) => opinioesParaPrevia(tx), app.db)).toEqual(publico.opinioes);
    expect(await comoDono(sql`select count(*)::int as n from audit_log where tenant_id = ${T.tenantId}`)).toEqual(antes);
  });

  it('a prévia mostra o que o site mostraria mesmo com o site não publicado', async () => {
    const T = await consultorio();
    await comoDono(sql`insert into site_profissional (tenant_id, opinioes_ativas, opinioes_no_site, opinioes_aviso_lido_em) values (${T.tenantId}, true, true, now())`);
    await opiniao(T, { nome: 'Rascunho' });
    expect((await carregarPreviaDoSite(T.ctx, deps)).site.opinioes.itens.map((o) => o.nome)).toEqual(['Rascunho']);
    expect(await carregarSitePublico(T.slug, deps)).toBeNull();
  });
});

describe('carregarSitePublico — conferência do plano (Planos e Cobrança, E1-03; Review Focus 5)', () => {
  it('site publicado de tenant que cai para o Essencial: nulo (o mesmo caminho do site não publicado); a linha continua publicada', async () => {
    const T = await publicado();
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'consultorio');
    expect(await carregarSitePublico(T.slug, deps)).not.toBeNull();
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'essencial');
    expect(await carregarSitePublico(T.slug, deps)).toBeNull();
    // o agendamento público continua fora do mapa: o tenant segue ativo e com a agenda ligada
    const [t] = await app.db.select({ ag: tenants.agendamentoPublicoAtivo }).from(tenants).where(eq(tenants.id, T.tenantId));
    expect(t.ag).toBe(true);
    // voltou ao plano: o site volta
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'completo');
    expect(await carregarSitePublico(T.slug, deps)).not.toBeNull();
  });

  it('isenta continua mostrando o site (nada muda para as contas atuais)', async () => {
    const T = await publicado();
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'isenta', null);
    expect(await carregarSitePublico(T.slug, deps)).not.toBeNull();
  });

  it('a prévia do tenant fora do plano é recusada no módulo', async () => {
    const T = await consultorio();
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'essencial');
    await expect(carregarPreviaDoSite(T.ctx, deps)).rejects.toBeInstanceOf(RecursoForaDoPlano);
  });
});
