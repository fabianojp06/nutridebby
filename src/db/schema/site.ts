import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, pgTable, smallint, text, timestamp, unique, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { patients } from './pacientes';
import { storedFiles, tenants } from './platform';

/** Plano 28 (RN-567): os três estilos do site profissional. */
export const ESTILOS_DO_SITE = ['claro', 'verde', 'areia'] as const;
export type EstiloDoSite = (typeof ESTILOS_DO_SITE)[number];
/** Plano 28 (RN-579): a situação da opinião na moderação da nutricionista. */
export const SITUACOES_OPINIAO = ['nova', 'publicada', 'nao_publicada'] as const;
export type SituacaoOpiniao = (typeof SITUACOES_OPINIAO)[number];
/** Plano 28 (RN-577): como o paciente aparece no site (`anonimo` por padrão, D2). */
export const MOSTRAR_COMO = ['iniciais', 'anonimo'] as const;
export type MostrarComo = (typeof MOSTRAR_COMO)[number];

const lista = (valores: readonly string[]) => sql.raw(valores.map((v) => `'${v}'`).join(', '));

/** Link de rede ou site: só `https://`, sem espaço, até 200 caracteres (o host de cada rede é conferido no módulo, RN-564). */
const linkValido = (nome: string, coluna: AnyPgColumn) =>
  check(`site_profissional_${nome}_valido`, sql`${coluna} is null or (${coluna} ~ '^https://\\S+$' and char_length(${coluna}) <= 200)`);

/**
 * Plano 28 (spec §9.1, RN-561 a RN-573): o site profissional do consultório, uma linha por tenant, nascida no primeiro
 * "Salvar" (ou na primeira foto). `staff_only`: o rascunho não é do paciente. O `publico` lê só a linha publicada
 * (`app_allow_publico('site_profissional', 'select')` + RESTRICTIVE `site_so_publicado_ao_publico`, rls_site_opinioes).
 * Sem `patient_id` e sem gatilho de auditoria (RN-599). A foto (`site_foto`, regra 9) só por `trocarFotoDoSite`/
 * `removerFotoDoSite`; a FK `ON DELETE SET NULL` solta o ponteiro quando o arquivo sai.
 */
export const siteProfissional = pgTable(
  'site_profissional',
  {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => tenants.id),
    /** Nulo = não publicado (o endereço mostra a página de agendamento de hoje). */
    publicadoEm: timestamp('publicado_em', { withTimezone: true }),
    /** "Deixar o Google encontrar este site" (RN-571). */
    indexavel: boolean('indexavel').notNull().default(true),
    estilo: text('estilo').$type<EstiloDoSite>().notNull().default('claro'),
    fotoPath: text('foto_path').references(() => storedFiles.caminho, { onDelete: 'set null' }),
    chamada: text('chamada'),
    apresentacao: text('apresentacao'),
    areasAtuacao: text('areas_atuacao').array().notNull().default(sql`'{}'::text[]`),
    formacao: text('formacao').array().notNull().default(sql`'{}'::text[]`),
    linkInstagram: text('link_instagram'),
    linkFacebook: text('link_facebook'),
    linkTiktok: text('link_tiktok'),
    linkYoutube: text('link_youtube'),
    linkLinkedin: text('link_linkedin'),
    linkSite: text('link_site'),
    /** RN-565: os contatos vêm de `tenants`; sem a chave (ou sem o dado no Perfil), não entram no objeto público. */
    mostrarEmail: boolean('mostrar_email').notNull().default(false),
    mostrarTelefone: boolean('mostrar_telefone').notNull().default(false),
    mostrarWhatsapp: boolean('mostrar_whatsapp').notNull().default(false),
    /** RN-572: "Onde atendo" (sem efeito antes do Plano 23 na página). */
    mostrarLocais: boolean('mostrar_locais').notNull().default(true),
    /** "Pedir a opinião dos pacientes no app" (US-564). */
    opinioesAtivas: boolean('opinioes_ativas').notNull().default(false),
    /** "Mostrar opiniões no site" (US-564); só com "Li o aviso" (CHECK). */
    opinioesNoSite: boolean('opinioes_no_site').notNull().default(false),
    opinioesAvisoLidoEm: timestamp('opinioes_aviso_lido_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('site_profissional_foto_path_unique').on(t.fotoPath),
    check('site_profissional_estilo_valido', sql`${t.estilo} in (${lista(ESTILOS_DO_SITE)})`),
    // starts_with, não like: no like o `_` de `site_foto` é curinga (M1 da revisão da T4a)
    check('site_profissional_foto_do_tenant', sql`${t.fotoPath} is null or starts_with(${t.fotoPath}, ${t.tenantId}::text || '/site_foto/')`),
    check('site_profissional_chamada_tamanho', sql`${t.chamada} is null or char_length(${t.chamada}) <= 80`),
    check('site_profissional_apresentacao_tamanho', sql`${t.apresentacao} is null or char_length(${t.apresentacao}) <= 1500`),
    // o tamanho de cada item é do módulo (siteSchema)
    check('site_profissional_areas_limite', sql`cardinality(${t.areasAtuacao}) <= 8`),
    check('site_profissional_formacao_limite', sql`cardinality(${t.formacao}) <= 8`),
    linkValido('link_instagram', t.linkInstagram),
    linkValido('link_facebook', t.linkFacebook),
    linkValido('link_tiktok', t.linkTiktok),
    linkValido('link_youtube', t.linkYoutube),
    linkValido('link_linkedin', t.linkLinkedin),
    linkValido('link_site', t.linkSite),
    check('site_profissional_opinioes_aviso_lido', sql`not ${t.opinioesNoSite} or ${t.opinioesAvisoLidoEm} is not null`),
  ],
);
export type SiteProfissionalRow = typeof siteProfissional.$inferSelect;

/**
 * Plano 28 (spec §9.2, RN-574 a RN-582): a opinião do paciente sobre o atendimento, uma por paciente. `patient_rls`
 * (o paciente vê só a dele), auditada (entidade `opinioes`, regra 8) e negada à sessão de paciente sem conta (RESTRICTIVE
 * `paciente_opiniao_com_conta`). O `publico` nunca lê a tabela: só pelas funções de projeção (spec §9.3). A autorização
 * de publicar mora na própria linha (`autorizou_publicar_em` + `autorizacao_versao`, SP-D16), com os eventos no
 * `audit_log`. `moderada_por` e `respondida_por` são a usuária da sessão, sem FK para `user` (molde `criado_por` do
 * Plano 20: a semente do E2E recria as contas).
 */
export const opinioes = pgTable(
  'opinioes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    patientId: uuid('patient_id').notNull(),
    nota: smallint('nota').notNull(),
    comentario: text('comentario'),
    autorizouPublicarEm: timestamp('autorizou_publicar_em', { withTimezone: true }),
    /** A versão do texto da autorização que a tela mostrou (`opiniao-publicar-{n}.{n}`, SP-D67). */
    autorizacaoVersao: text('autorizacao_versao'),
    /** D2 (decisão do dono de 24/11/2026; LGPD art. 46, § 2º): nasce anônima; as iniciais só se o paciente escolher. */
    mostrarComo: text('mostrar_como').$type<MostrarComo>().notNull().default('anonimo'),
    /** "Ana S." ou "Paciente" (RN-577). */
    nomeNoSite: text('nome_no_site').notNull(),
    situacao: text('situacao').$type<SituacaoOpiniao>().notNull().default('nova'),
    /** Quem publicou ou não publicou; nulo quando a saída do site foi a retirada da autorização pelo paciente. */
    moderadaPor: uuid('moderada_por'),
    moderadaEm: timestamp('moderada_em', { withTimezone: true }),
    resposta: text('resposta'),
    respondidaPor: uuid('respondida_por'),
    respondidaEm: timestamp('respondida_em', { withTimezone: true }),
    /** Sobe a cada mudança do paciente; as ações da nutricionista conferem a versão (RN-579). */
    versao: integer('versao').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('opinioes_tenant_paciente_unique').on(t.tenantId, t.patientId),
    foreignKey({ columns: [t.tenantId, t.patientId], foreignColumns: [patients.tenantId, patients.id], name: 'opinioes_paciente_fk' }),
    check('opinioes_nota_faixa', sql`${t.nota} between 1 and 5`),
    check('opinioes_comentario_tamanho', sql`${t.comentario} is null or char_length(${t.comentario}) <= 600`),
    check('opinioes_autorizacao_par', sql`(${t.autorizouPublicarEm} is null) = (${t.autorizacaoVersao} is null)`),
    check('opinioes_autorizacao_versao_formato', sql`${t.autorizacaoVersao} is null or ${t.autorizacaoVersao} ~ '^opiniao-publicar-[0-9]+\\.[0-9]+$'`),
    check('opinioes_mostrar_como_valido', sql`${t.mostrarComo} in (${lista(MOSTRAR_COMO)})`),
    check('opinioes_nome_no_site_tamanho', sql`char_length(${t.nomeNoSite}) <= 40`),
    check('opinioes_situacao_valida', sql`${t.situacao} in (${lista(SITUACOES_OPINIAO)})`),
    check('opinioes_publicada_autorizada', sql`${t.situacao} <> 'publicada' or ${t.autorizouPublicarEm} is not null`),
    check('opinioes_moderada_por_com_data', sql`${t.moderadaPor} is null or ${t.moderadaEm} is not null`),
    check('opinioes_moderada_em_situacao', sql`(${t.situacao} = 'nova') = (${t.moderadaEm} is null)`),
    check('opinioes_resposta_tamanho', sql`${t.resposta} is null or char_length(${t.resposta}) <= 600`),
    check(
      'opinioes_resposta_completa',
      sql`(${t.resposta} is null) = (${t.respondidaPor} is null) and (${t.resposta} is null) = (${t.respondidaEm} is null)`,
    ),
    // a lista e o contador ("Novas"); as estatísticas (24 meses)
    index('opinioes_situacao_idx').on(t.tenantId, t.situacao, t.createdAt.desc()),
    index('opinioes_criada_idx').on(t.tenantId, t.createdAt),
  ],
);
export type OpiniaoRow = typeof opinioes.$inferSelect;
