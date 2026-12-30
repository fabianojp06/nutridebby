import { and, count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Db, type Tx } from '@/db/client';
import { opinioes, siteProfissional, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getEnv } from '@/env';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { COLUNAS_DA_ASSINATURA, exigirRecurso, RecursoForaDoPlano } from '@/modules/planos/recursos';
import { ESTILOS_DO_SITE, LIMITES_DO_SITE, MSG_SITE, REDES, type CampoDeRede, type EstiloDoSite } from './constantes';
import { sinaisDeResultado } from './textos';

/**
 * Plano 28 (US-560, US-562, RN-560 a RN-569): o editor do site profissional. Só a sessão `nutri` (conferida antes de abrir
 * a transação, RN-560); a linha nasce no primeiro "Salvar" (`insert … on conflict (tenant_id) do update`, RN-561), nunca na
 * abertura da tela; "Publicar site" salva o que veio no envio e publica na mesma transação (SP-D45), só com o CRN e o nome
 * profissional no Perfil (RN-569). Regra 3: chamada, apresentação e itens nunca vão a log — a falha do banco vira
 * `SiteFalhaError` (sem dado) e o log leva só o nome do erro e o SQLSTATE.
 */

type Deps = { db?: Db; hostDoApp?: string };

/** O que o formulário do editor envia, cru (o mesmo objeto volta à tela no erro, com o que foi digitado). */
export type EntradaDoSite = {
  chamada: string;
  apresentacao: string;
  areas: string[];
  formacao: string[];
  links: Record<CampoDeRede, string>;
  estilo: string;
  indexavel: boolean;
  mostrarEmail: boolean;
  mostrarTelefone: boolean;
  mostrarWhatsapp: boolean;
  mostrarLocais: boolean;
};

/** O site como o editor mostra (sem linha: os padrões, RN-561). */
export type SiteDoEditor = {
  publicadoEm: Date | null;
  indexavel: boolean;
  estilo: EstiloDoSite;
  fotoPath: string | null;
  chamada: string;
  apresentacao: string;
  areas: string[];
  formacao: string[];
  links: Record<CampoDeRede, string>;
  mostrarEmail: boolean;
  mostrarTelefone: boolean;
  mostrarWhatsapp: boolean;
  mostrarLocais: boolean;
};

/** Recusa da validação (ou do Perfil, ao publicar): campo → mensagem. Itens das listas: `areas.{i}`, `formacao.{i}`. */
export class SiteError extends Error {
  constructor(readonly erros: Record<string, string>) {
    super('site: dados recusados');
    this.name = 'SiteError';
  }
}

/** Falha do banco ao gravar o site, sem o texto digitado (regra 3). */
export class SiteFalhaError extends Error {
  constructor() {
    super('site: falha ao gravar');
    this.name = 'SiteFalhaError';
  }
}

const exigirNutri = (ctx: TenantContext) => {
  if (ctx.role !== 'nutri') throw new Error('site: só a sessão nutri');
};

const tamanho = (s: string) => [...s].length;
/** Sem acento, sem diferença de maiúsculas e com os espaços repetidos como um (a repetição da RN-563). */
const chaveDoItem = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const LINK = /^https:\/\/\S+$/;
const vazioNulo = (s: string) => (s.trim() === '' ? null : s.trim());

const CAMPOS_DE_REDE = REDES.map((r) => r.campo);
const linksVazios = (): Record<CampoDeRede, string> => Object.fromEntries(CAMPOS_DE_REDE.map((c) => [c, ''])) as Record<CampoDeRede, string>;

const texto = (fd: FormData, campo: string) => {
  const v = fd.get(campo);
  return typeof v === 'string' ? v : '';
};
const lista = (fd: FormData, nome: 'areas' | 'formacao') =>
  // com JS, a lista vem em `areas[]` (o marcador `areas_lista` diz que a lista existe, mesmo vazia); sem JS, a caixa de
  // texto com um item por linha (RN-563). Nos dois caminhos, o item em branco é descartado ("Acrescentar área" sem
  // escrever não vira o erro "Escreva de 2 a 60 caracteres.")
  fd.has(`${nome}_lista`)
    ? fd.getAll(`${nome}[]`).filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    : texto(fd, `${nome}_texto`).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** O formulário do editor (`editor-form.tsx`) como `EntradaDoSite`. */
export function lerFormularioDoSite(fd: FormData): EntradaDoSite {
  return {
    chamada: texto(fd, 'chamada'),
    apresentacao: texto(fd, 'apresentacao'),
    areas: lista(fd, 'areas'),
    formacao: lista(fd, 'formacao'),
    links: Object.fromEntries(CAMPOS_DE_REDE.map((c) => [c, texto(fd, c)])) as Record<CampoDeRede, string>,
    estilo: texto(fd, 'estilo'),
    indexavel: fd.get('indexavel') === 'on',
    mostrarEmail: fd.get('mostrarEmail') === 'on',
    mostrarTelefone: fd.get('mostrarTelefone') === 'on',
    mostrarWhatsapp: fd.get('mostrarWhatsapp') === 'on',
    mostrarLocais: fd.get('mostrarLocais') === 'on',
  };
}

type Problema = (path: (string | number)[], message: string) => void;

function conferirTexto(valor: string, max: number, campo: (string | number)[], problema: Problema) {
  if (tamanho(valor) > max) return problema(campo, MSG_SITE.maximoCaracteres(max));
  const sinais = sinaisDeResultado(valor);
  if (sinais.length) problema(campo, MSG_SITE.resultado(sinais));
}

function conferirLista(itens: string[], nome: 'areas' | 'formacao', faixa: { min: number; max: number }, problema: Problema) {
  if (itens.length > LIMITES_DO_SITE.itens) problema([nome], MSG_SITE.maximoItens);
  const vistos = new Set<string>();
  itens.forEach((item, i) => {
    const n = tamanho(item.trim());
    if (n < faixa.min || n > faixa.max) return problema([nome, i], MSG_SITE.entreCaracteres(faixa.max));
    const chave = chaveDoItem(item);
    if (vistos.has(chave)) return problema([nome, i], MSG_SITE.itemRepetido);
    vistos.add(chave);
    const sinais = sinaisDeResultado(item);
    if (sinais.length) problema([nome, i], MSG_SITE.resultado(sinais));
  });
}

function conferirLink(valor: string, campo: CampoDeRede, hostDoApp: string, problema: Problema) {
  const v = valor.trim();
  if (!v) return;
  if (tamanho(v) > LIMITES_DO_SITE.link) return problema([campo], MSG_SITE.maximoCaracteres(LIMITES_DO_SITE.link));
  if (!LINK.test(v) || !URL.canParse(v)) return problema([campo], MSG_SITE.linkHttps);
  const host = new URL(v).hostname.toLowerCase();
  const rede = REDES.find((r) => r.campo === campo)!;
  if (rede.hosts === null) {
    if (host === hostDoApp || host.endsWith(`.${hostDoApp}`)) problema([campo], MSG_SITE.linkDoNutriDeby);
  } else if (!rede.hosts.includes(host)) problema([campo], MSG_SITE.linkDaRede(rede.rotulo, rede.exemplo));
}

/**
 * RN-562 a RN-566: o schema do editor. Os limites e as listas do banco (CHECKs da §9.1) são conferidos aqui antes de gravar
 * (o 23514 levaria a linha ao log do Postgres); o tamanho de cada item e o host de cada rede só aqui.
 */
export const siteSchema = (hostDoApp: string) =>
  z
    .object({
      chamada: z.string(),
      apresentacao: z.string(),
      areas: z.array(z.string()),
      formacao: z.array(z.string()),
      links: z.record(z.enum(CAMPOS_DE_REDE as [CampoDeRede, ...CampoDeRede[]]), z.string()),
      estilo: z.enum(ESTILOS_DO_SITE).catch('claro'), // fora da lista só num envio forjado: o padrão
      indexavel: z.boolean(),
      mostrarEmail: z.boolean(),
      mostrarTelefone: z.boolean(),
      mostrarWhatsapp: z.boolean(),
      mostrarLocais: z.boolean(),
    })
    .superRefine((d, c) => {
      const problema: Problema = (path, message) => c.addIssue({ code: 'custom', path, message });
      conferirTexto(d.chamada.trim(), LIMITES_DO_SITE.chamada, ['chamada'], problema);
      conferirTexto(d.apresentacao.trim(), LIMITES_DO_SITE.apresentacao, ['apresentacao'], problema);
      conferirLista(d.areas, 'areas', LIMITES_DO_SITE.area, problema);
      conferirLista(d.formacao, 'formacao', LIMITES_DO_SITE.formacao, problema);
      for (const campo of CAMPOS_DE_REDE) conferirLink(d.links[campo] ?? '', campo, hostDoApp, problema);
    });

/** As colunas gravadas pelo editor (nunca `publicado_em`, a foto nem as chaves das opiniões). */
function validar(entrada: EntradaDoSite, hostDoApp: string) {
  const r = siteSchema(hostDoApp).safeParse({ ...entrada, links: { ...linksVazios(), ...entrada.links } });
  if (!r.success) {
    const erros: Record<string, string> = {};
    for (const i of r.error.issues) {
      const chave = i.path.length ? i.path.join('.') : 'geral';
      erros[chave] ??= i.message;
    }
    throw new SiteError(erros);
  }
  const d = r.data;
  return {
    chamada: vazioNulo(d.chamada),
    apresentacao: vazioNulo(d.apresentacao.replace(/\r\n/g, '\n')),
    areasAtuacao: d.areas.map((a) => a.trim()),
    formacao: d.formacao.map((f) => f.trim()),
    linkInstagram: vazioNulo(d.links.linkInstagram ?? ''),
    linkFacebook: vazioNulo(d.links.linkFacebook ?? ''),
    linkTiktok: vazioNulo(d.links.linkTiktok ?? ''),
    linkYoutube: vazioNulo(d.links.linkYoutube ?? ''),
    linkLinkedin: vazioNulo(d.links.linkLinkedin ?? ''),
    linkSite: vazioNulo(d.links.linkSite ?? ''),
    estilo: d.estilo,
    indexavel: d.indexavel,
    mostrarEmail: d.mostrarEmail,
    mostrarTelefone: d.mostrarTelefone,
    mostrarWhatsapp: d.mostrarWhatsapp,
    mostrarLocais: d.mostrarLocais,
  };
}

const hostDoApp = (deps: Deps) => (deps.hostDoApp ?? new URL(getEnv().APP_URL).hostname).toLowerCase();

/** A transação do site: a falha do banco sai sem o texto (regra 3); a recusa da validação passa como está. */
async function naTransacao<T>(ctx: TenantContext, acao: string, fn: (tx: Tx) => Promise<T>, deps: Deps): Promise<T> {
  try {
    return await withTenant(ctx, fn, deps.db ?? getDb());
  } catch (e) {
    if (e instanceof SiteError || e instanceof RecursoForaDoPlano) throw e;
    logger.error({ tenantId: ctx.tenantId, acao, erro: nomeDoErro(e), codigo: sqlstateDoErro(e) ?? null }, 'falha no site profissional');
    throw new SiteFalhaError();
  }
}

async function gravar(tx: Tx, tenantId: string, dados: ReturnType<typeof validar>, publicar: boolean) {
  const agora = new Date();
  const set = { ...dados, updatedAt: agora, ...(publicar ? { publicadoEm: agora } : {}) };
  const [r] = await tx
    .insert(siteProfissional)
    .values({ tenantId, ...set })
    .onConflictDoUpdate({ target: siteProfissional.tenantId, set })
    .returning({ publicadoEm: siteProfissional.publicadoEm });
  return r;
}

/** "Salvar" (RN-561): grava o que veio no envio; devolve se o site está no ar ("Site salvo. As mudanças já aparecem no site."). */
export async function salvarSite(ctx: TenantContext, entrada: EntradaDoSite, deps: Deps = {}): Promise<{ publicado: boolean }> {
  exigirNutri(ctx);
  const dados = validar(entrada, hostDoApp(deps));
  const r = await naTransacao(
    ctx,
    'salvar',
    async (tx) => {
      const r = await gravar(tx, ctx.tenantId, dados, false);
      // mesma ordem de travas do publicar (linha do site → tenant); fora do plano, a recusa desfaz o upsert
      const [t] = await tx.select(COLUNAS_DA_ASSINATURA).from(tenants).where(eq(tenants.id, ctx.tenantId)).for('share');
      exigirRecurso(t, 'site_profissional');
      return r;
    },
    deps,
  );
  return { publicado: r.publicadoEm !== null };
}

/**
 * "Publicar site" (RN-569, SP-D45): salva o que veio no envio e grava `publicado_em = now()`, na mesma transação. Sem CRN
 * ou sem nome profissional no Perfil, nada é gravado (o que foi digitado volta à tela).
 *
 * ORDEM DE TRAVAS: linha do site → tenant, a mesma da foto (`foto.ts`: a linha `for update` no `antesDaReserva`, depois a
 * cota do tenant em `salvarArquivo`/`apagarArquivo`). Por isso a linha é gravada (e travada pelo upsert) antes do
 * `for share` do tenant; a recusa do Perfil vem depois e o rollback desfaz o upsert. Na ordem inversa, "Publicar" e a troca
 * da foto ao mesmo tempo davam 40P01 (revisão de banco da T5, I1).
 */
export async function publicarSite(ctx: TenantContext, entrada: EntradaDoSite, deps: Deps = {}): Promise<void> {
  exigirNutri(ctx);
  const dados = validar(entrada, hostDoApp(deps));
  await naTransacao(
    ctx,
    'publicar',
    async (tx) => {
      await gravar(tx, ctx.tenantId, dados, true);
      const [t] = await tx
        .select({ crn: tenants.crn, nomeProfissional: tenants.nomeProfissional, ...COLUNAS_DA_ASSINATURA })
        .from(tenants)
        .where(eq(tenants.id, ctx.tenantId))
        .for('share');
      exigirRecurso(t, 'site_profissional');
      if (!t?.crn?.trim() || !t.nomeProfissional?.trim()) throw new SiteError({ publicar: MSG_SITE.publicarSemPerfil });
    },
    deps,
  );
}

/** "Tirar do ar" (RN-569): `publicado_em` nulo; o endereço volta à página de hoje. */
export async function tirarDoAr(ctx: TenantContext, deps: Deps = {}): Promise<void> {
  exigirNutri(ctx);
  await naTransacao(
    ctx,
    'tirar_do_ar',
    (tx) => tx.update(siteProfissional).set({ publicadoEm: null, updatedAt: new Date() }).where(eq(siteProfissional.tenantId, ctx.tenantId)),
    deps,
  );
}

/**
 * O editor: o site (ou os padrões, sem linha — a linha não nasce aqui, RN-561) e o número de opiniões novas para a aba
 * "Opiniões ({n})" (§4.1; contagem, sem `auditRead`, como a lista das opiniões no painel, RN-598).
 */
export async function carregarSite(ctx: TenantContext, deps: Deps = {}): Promise<{ existe: boolean; site: SiteDoEditor; opinioesNovas: number }> {
  exigirNutri(ctx);
  return withTenant(
    ctx,
    async (tx) => {
      const [l] = await tx.select().from(siteProfissional).where(eq(siteProfissional.tenantId, ctx.tenantId));
      const [{ n }] = await tx.select({ n: count() }).from(opinioes).where(and(eq(opinioes.tenantId, ctx.tenantId), eq(opinioes.situacao, 'nova')));
      const site: SiteDoEditor = {
        publicadoEm: l?.publicadoEm ?? null,
        indexavel: l?.indexavel ?? true,
        estilo: l?.estilo ?? 'claro',
        fotoPath: l?.fotoPath ?? null,
        chamada: l?.chamada ?? '',
        apresentacao: l?.apresentacao ?? '',
        areas: l?.areasAtuacao ?? [],
        formacao: l?.formacao ?? [],
        links: Object.fromEntries(CAMPOS_DE_REDE.map((c) => [c, l?.[c] ?? ''])) as Record<CampoDeRede, string>,
        mostrarEmail: l?.mostrarEmail ?? false,
        mostrarTelefone: l?.mostrarTelefone ?? false,
        mostrarWhatsapp: l?.mostrarWhatsapp ?? false,
        mostrarLocais: l?.mostrarLocais ?? true,
      };
      return { existe: !!l, site, opinioesNovas: n };
    },
    deps.db ?? getDb(),
  );
}

/**
 * RN-569: o site está publicado, mas o CRN ou o nome profissional sumiu do Perfil — a página pública cai na de hoje e o
 * editor avisa ("Seu site saiu do ar porque o CRN ou o nome profissional foi apagado do Perfil.").
 */
export const perfilIncompleto = (site: { publicadoEm: Date | null }, tenant: { crn: string | null; nomeProfissional: string | null }): boolean =>
  site.publicadoEm !== null && !perfilCompleto(tenant);

/**
 * RN-569/RN-570: o site só existe com o CRN e o nome profissional no Perfil. Condição equivalente à das funções
 * `app_opinioes_*` para os valores que o Perfil aceita (o `btrim` da 0144 tira só espaço ASCII; o `trim` do JS, qualquer
 * espaço Unicode).
 */
export const perfilCompleto = (tenant: { crn: string | null; nomeProfissional: string | null }): boolean => !!tenant.crn?.trim() && !!tenant.nomeProfissional?.trim();
