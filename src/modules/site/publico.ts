import { eq, sql } from 'drizzle-orm';
import type { Metadata } from 'next';
import { cache } from 'react';
import { getDb, type Db, type Tx } from '@/db/client';
import { siteProfissional, tenants, type SiteProfissionalRow, type TenantRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { exigirRecurso, podeUsar } from '@/modules/planos/recursos';
import { COR_PADRAO } from '@/modules/plataforma/marca-constantes';
import { buscarTenantPorSlug } from '@/modules/plataforma/tenant-status';
import { locaisAtivos, locaisParaAgendamento, locaisVisiveis, type LocalProjetado } from '@/modules/agenda/locais';
import { MSG_SITE_PUBLICO, REDES, type CampoDeRede, type EstiloDoSite } from './constantes';
import { opinioesParaPrevia, OPINIOES_NO_SITE, SEM_OPINIOES_NO_SITE, type OpinioesDoSite } from './opinioes';
import { perfilCompleto } from './site';

/**
 * Plano 28 (US-563, RN-565, RN-570, RN-571, RN-573, RNF-560): o site como o visitante vê. O objeto tem as chaves fechadas
 * abaixo — nada de `patient_id`, e-mail de paciente ou coluna da linha que a página não mostra (`publicado_em`, as chaves
 * das opiniões, datas). Os contatos (RN-565) só entram com a chave ligada e o dado no Perfil; o WhatsApp vai como
 * `https://wa.me/{número}`, sem texto pronto. As opiniões (T9b) vêm só das funções de projeção (o `publico` não lê `opinioes`);
 * "Onde atendo" (T10a, RN-572) vem só de `app_locais_para_agendamento()` (nunca a sala nem local arquivado).
 */
export type SitePublico = {
  tenantId: string;
  /** `{nome profissional}`: `nome_profissional` (na prévia sem ele, o nome de exibição). */
  nome: string;
  /** Vazio só na prévia de um Perfil sem CRN (o público nunca vê site sem CRN). */
  crn: string;
  /** A cor do consultório (botões; nos links, só quando passa contra o fundo do estilo, `corDoLinkNoSite`). */
  cor: string;
  estilo: EstiloDoSite;
  indexavel: boolean;
  /** Caminho em `stored_files`; a página assina no render (`signFileUrl`, 5 min, regra 9). */
  fotoPath: string | null;
  chamada: string | null;
  apresentacao: string | null;
  areas: string[];
  formacao: string[];
  redes: { campo: CampoDeRede; rotulo: string; url: string }[];
  contatos: { email?: string; telefone?: string; whatsapp?: string };
  /** US-569, RN-582: a média (com 5 notas ou mais) e até 6 opiniões publicadas, autorizadas e de titular com acesso e maior de idade. */
  opinioes: OpinioesDoSite;
  /** RN-572, SP-D74: "Onde atendo", na ordem da projeção; vazio com a chave desligada. Chaves fechadas, sem `link_sala`. */
  locais: LocalDoSite[];
};

/** Um local do site: o online vem como "{nome} · Online", sem cidade nem endereço; o endereço só com `mostrar_endereco`. */
export type LocalDoSite = { nome: string; cidade: string | null; endereco: string | null };

type Deps = { db?: Db };

/** A linha do site (ou nenhuma: os padrões) e o tenant, no objeto de chaves fechadas. */
function projetar(l: SiteProfissionalRow | undefined, t: TenantRow, opinioes: OpinioesDoSite, locais: LocalProjetado[]): SitePublico {
  const contatos: SitePublico['contatos'] = {};
  if (l?.mostrarEmail && t.contatoEmail) contatos.email = t.contatoEmail;
  if (l?.mostrarTelefone && t.contatoTelefoneE164) contatos.telefone = t.contatoTelefoneE164;
  if (l?.mostrarWhatsapp && t.contatoTelefoneE164) contatos.whatsapp = `https://wa.me/${t.contatoTelefoneE164.replace(/\D/g, '')}`;
  return {
    tenantId: t.id,
    nome: t.nomeProfissional?.trim() || t.nomeExibicao,
    crn: t.crn?.trim() ?? '',
    cor: t.corPrimaria ?? COR_PADRAO,
    estilo: l?.estilo ?? 'claro',
    indexavel: l?.indexavel ?? true,
    fotoPath: l?.fotoPath ?? null,
    chamada: l?.chamada ?? null,
    apresentacao: l?.apresentacao ?? null,
    areas: [...(l?.areasAtuacao ?? [])],
    formacao: [...(l?.formacao ?? [])],
    redes: REDES.flatMap((r) => {
      const url = l?.[r.campo];
      return url ? [{ campo: r.campo, rotulo: r.rotulo, url }] : [];
    }),
    contatos,
    opinioes,
    locais: (l?.mostrarLocais ?? true) ? locaisDoSite(locais) : [],
  };
}

/**
 * RN-572 (SP-D74): os locais da projeção que aceitam agendamento pelo paciente (`locaisVisiveis`, na ordem da projeção), com
 * as chaves fechadas. Presencial: nome, cidade e o endereço que a projeção liberou; online: "{nome} · Online" e nada mais.
 */
export function locaisDoSite(ls: LocalProjetado[]): LocalDoSite[] {
  return locaisVisiveis(ls).map((l) =>
    l.tipo === 'online' ? { nome: MSG_SITE_PUBLICO.localOnline(l.nome), cidade: null, endereco: null } : { nome: l.nome, cidade: l.cidade, endereco: l.endereco },
  );
}

/**
 * US-569, RN-582: as duas funções de projeção, na transação do `publico` do site (RNF-560). `app_opinioes_resumo()` devolve
 * sempre uma linha (`null, null` abaixo de 5 e em toda recusa); `app_opinioes_publicadas(6)`, só as de chaves fechadas.
 */
async function opinioesPublicadas(tx: Tx): Promise<OpinioesDoSite> {
  const [r] = (await tx.execute<{ media: string | null; total: number | null }>(sql`select media::text as media, total from app_opinioes_resumo()`)).rows;
  const itens = await tx.execute<{ nota: number; comentario: string | null; nome_no_site: string; mes: string; resposta: string | null }>(
    sql`select nota, comentario, nome_no_site, to_char(mes, 'YYYY-MM') as mes, resposta from app_opinioes_publicadas(${OPINIOES_NO_SITE})`,
  );
  return {
    media: r?.media ? r.media.replace('.', ',') : null,
    total: r?.total ?? null,
    itens: itens.rows.map((o) => ({ nota: o.nota, comentario: o.comentario, nome: o.nome_no_site, mes: o.mes, resposta: o.resposta })),
  };
}

/**
 * RN-570: o site de `/n/<slug>`, ou `null` (a página de hoje). `null` com o tenant inexistente ou suspenso (a página decide
 * 404 e "conta indisponível" antes), sem CRN ou sem nome profissional, e sem a linha publicada — a RESTRICTIVE
 * `site_so_publicado_ao_publico` só entrega ao `publico` a linha com `publicado_em`. Uma transação no contexto `publico`
 * (RNF-560; as funções de projeção das opiniões, na T9b, entram nela).
 */
export async function carregarSitePublico(slug: string, deps: Deps = {}): Promise<SitePublico | null> {
  const db = deps.db ?? getDb();
  const t = await buscarTenantPorSlug(db, slug);
  // Planos e Cobrança: o site é do Consultório em diante; fora do plano, o mesmo caminho do site não publicado (só o agendamento)
  if (!t || t.status !== 'ativa' || !perfilCompleto(t) || !podeUsar(t, 'site_profissional')) return null;
  const ctx: TenantContext = { tenantId: t.id, role: 'publico' };
  const { l, opinioes, locais } = await withTenant(
    ctx,
    async (tx) => {
      const [linha] = await tx.select().from(siteProfissional).where(eq(siteProfissional.tenantId, t.id));
      const publicado = !!linha?.publicadoEm;
      return {
        l: linha,
        opinioes: publicado ? await opinioesPublicadas(tx) : SEM_OPINIOES_NO_SITE,
        locais: publicado && linha.mostrarLocais ? await locaisParaAgendamento(tx) : [],
      };
    },
    db,
  );
  if (!l?.publicadoEm) return null;
  return projetar(l, t, opinioes, locais);
}

/**
 * RNF-560: o `generateMetadata` e a página de `/n/[slug]` leem o site por aqui — o `cache()` do React guarda o resultado
 * só durante a requisição (nada é compartilhado entre requisições: a retirada e o "Tirar do ar" valem na próxima).
 */
export const sitePublicoDaRequisicao = cache((slug: string) => carregarSitePublico(slug));

/**
 * US-562: a prévia (`/painel/site/previa`), só para a sessão `nutri` (conferida antes da transação, RN-560): o que está
 * salvo, publicado ou não (sem linha, os padrões), no mesmo objeto do público. `perfilCompleto` falso = o site não iria
 * ao ar assim; `agendamento` = a seção "Agendar consulta" aparece.
 */
export async function carregarPreviaDoSite(ctx: TenantContext, deps: Deps = {}): Promise<{ site: SitePublico; perfilCompleto: boolean; agendamento: boolean }> {
  if (ctx.role !== 'nutri') throw new Error('site: só a sessão nutri');
  return withTenant(
    ctx,
    async (tx) => {
      const [t] = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId));
      exigirRecurso(t, 'site_profissional');
      const [l] = await tx.select().from(siteProfissional).where(eq(siteProfissional.tenantId, ctx.tenantId));
      // a projeção só responde a publico/paciente: a prévia (nutri) monta os mesmos campos dos locais ativos, pela mesma regra
      const ativos = await locaisAtivos(tx);
      const locais: LocalProjetado[] = ativos.map((a) => ({
        id: a.id,
        nome: a.agendamentoOnline ? a.nome : null,
        tipo: a.tipo as LocalProjetado['tipo'],
        cidade: a.agendamentoOnline ? a.cidade : null,
        endereco: a.agendamentoOnline && a.mostrarEndereco ? a.endereco : null,
        principal: a.principal,
        agendamentoOnline: a.agendamentoOnline,
        criadoEm: a.createdAt,
      }));
      return { site: projetar(l, t, await opinioesParaPrevia(tx), locais), perfilCompleto: perfilCompleto(t), agendamento: t.agendamentoPublicoAtivo };
    },
    deps.db ?? getDb(),
  );
}

const TAMANHO_DA_DESCRICAO = 155;

/**
 * RN-571: título "{nome profissional} · Nutricionista"; descrição = a chamada ou os primeiros 155 caracteres da
 * apresentação (por code point, com os espaços juntados); `noindex` com "Deixar o Google encontrar este site" desmarcado e
 * sempre na prévia. Sem Open Graph com imagem (SP-D12).
 */
export function metadadosDoSite(site: SitePublico, opts: { previa?: boolean } = {}): Metadata {
  const description = site.chamada ?? (site.apresentacao ? [...site.apresentacao.replace(/\s+/g, ' ').trim()].slice(0, TAMANHO_DA_DESCRICAO).join('') : null);
  return {
    title: MSG_SITE_PUBLICO.titulo(site.nome),
    ...(description ? { description } : {}),
    ...(!site.indexavel || opts.previa ? { robots: { index: false } } : {}),
  };
}
