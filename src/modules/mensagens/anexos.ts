/**
 * Plano 25, T8a (US-441; RN-447, RN-454, RN-470; CH-D7, CH-D60): o anexo da nutricionista na conversa e a leitura do anexo
 * pronto. Regra 9: o arquivo entra só por salvarArquivo (tipo pelo conteúdo, cota reservada na transação) e a mensagem que
 * aponta para ele é gravada no `registrar` — PDF pronto na hora (`chat_anexo`); imagem (JPG, PNG, HEIC) em processamento
 * com o original (`chat_anexo_original`) e o job `chat-anexo` na mesma transação (a conversão, só no worker: anexo-job.ts).
 * O gatilho chat_mensagens_regras (0133) é a rede: estado inicial, carimbo, conversa e caminhos amarrados ao stored_files do
 * mesmo paciente e tipo. Servir só `anexo_path` com `anexo_status = 'pronto'` (nunca o original: EXIF e GPS), por
 * signFileUrl, com auditRead.
 *
 * Travas (RN-447 v0.3, RLS Minor 2): no antesDaReserva de salvarArquivo — dentro da MESMA transação (fora dela, a trava
 * sairia no commit de outra transação e duas nutricionistas passariam de 100) — primeiro a trava do consultório
 * `pg_advisory_xact_lock(hashtext('chat-anexos-tenant'), hashtext(tenantId))`, depois a contagem dos 100 por dia (no fuso),
 * o paciente (FOR SHARE) e a conversa (FOR NO KEY UPDATE); a reserva da cota trava o tenant depois; o `registrar` grava a
 * mensagem e os avisos. Nada daqui vai para log além de códigos e ids (RN-470).
 */
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { fromDrizzle, type PgBoss } from 'pg-boss';
import { getDb, type Db, type Tx } from '@/db/client';
import { chatMensagens } from '@/db/schema';
import { sessaoDePacienteComConta, withTenant, type TenantContext } from '@/db/tenant';
import { semInvalidosNoBanco } from '@/lib/texto-seguro';
import { getBoss } from '@/jobs/boss';
import { detectarTipo } from '@/lib/file-type';
import { idValido, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { CotaEsgotadaError, salvarArquivo, TipoNaoPermitidoError } from '@/modules/plataforma/armazenamento';
import { auditRead, auditReadNaJanela } from '@/modules/plataforma/audit';
import { avisarPaciente } from './avisos';
import { ANEXO_MAX_BYTES, ANEXO_NOME_MAX, LIMITE_ANEXOS_NUTRI_DIA, MSG_MENSAGENS, MSG_PORTAL_MENSAGENS, type CodigoTextoFixo } from './constantes';
import { conferirDoPaciente, conferirEnvioDaNutri, gravarDoPaciente, textoDoEnvio } from './envio';
import { exigirNutri, exigirPacienteComConta } from './sessao';

export type CodigoErroDeAnexo = 'vazio' | 'longo' | 'formato' | 'tamanho' | 'cota' | 'limite' | 'conversa' | 'carimbo' | 'muitas';
/**
 * O erro com o texto exato da §6.2 do lado que enviou ("Conversa: erros" no painel, "Portal: conversa" no app); o código é o
 * do `?erro=` sem JS (ERROS_DO_UPLOAD_PAINEL / ERROS_DO_UPLOAD_PORTAL). `textoFixo` só na foto do paciente recusada por
 * "muitas" com sinal de risco no texto (RN-449: nada gravado, mas o socorro aparece).
 */
export type ErroDeAnexo = { erro: CodigoErroDeAnexo; mensagem: string; textoFixo?: CodigoTextoFixo };
/** Payload do job `chat-anexo` (só ids). */
export type DadosChatAnexo = { tenantId: string; mensagemId: string };

const E = MSG_MENSAGENS.erros;
const TEXTOS: Record<Exclude<CodigoErroDeAnexo, 'muitas'>, string> = {
  vazio: E.semConteudo,
  longo: E.textoLongo,
  formato: E.formato,
  tamanho: E.tamanho,
  cota: E.cota,
  limite: E.limiteAnexos,
  conversa: E.conversaFechada,
  carimbo: E.semCarimbo,
};
const erro = (codigo: Exclude<CodigoErroDeAnexo, 'muitas'>): ErroDeAnexo => ({ erro: codigo, mensagem: TEXTOS[codigo] });
const EP = MSG_PORTAL_MENSAGENS.erros;
const TEXTOS_PORTAL: Record<Exclude<CodigoErroDeAnexo, 'carimbo'>, string> = {
  vazio: EP.semConteudo,
  longo: EP.textoLongo,
  formato: EP.formato,
  tamanho: EP.tamanho,
  cota: EP.cota,
  limite: EP.limiteFotos,
  muitas: EP.muitas,
  conversa: EP.pausadaNoEnvio,
};
const erroPortal = (codigo: Exclude<CodigoErroDeAnexo, 'carimbo'>): ErroDeAnexo => ({ erro: codigo, mensagem: TEXTOS_PORTAL[codigo] });

/** Recusa conferida dentro da transação (antesDaReserva): salvarArquivo desfaz tudo e apaga o `.tmp`. */
class RecusaDoAnexo extends Error {
  override name = 'RecusaDoAnexo';
  constructor(
    readonly codigo: CodigoErroDeAnexo,
    readonly textoFixo?: CodigoTextoFixo,
  ) {
    super('anexo recusado');
  }
}

const IMAGENS = ['jpg', 'png', 'heic'] as const;

/**
 * RN-454: o nome mostrado na conversa ("Arquivo PDF · {nome} · {tamanho}") — só o último segmento (sem a pasta, nas duas
 * barras), sem NUL nem surrogate sem par (semInvalidosNoBanco, SUS-109: o Postgres não guarda NUL em `text`), sem espaços nas pontas e com até 120 caracteres contados como o
 * Postgres conta (pontos de código, CHECK chat_mensagens_anexo_nome). Nunca entra em caminho de arquivo (regra 9).
 */
export function nomeDoAnexo(nome: unknown): string | null {
  if (typeof nome !== 'string') return null;
  const ultimo = (semInvalidosNoBanco(nome).split(/[\\/]/).at(-1) ?? '').trim();
  if (!ultimo) return null;
  return [...ultimo].slice(0, ANEXO_NOME_MAX).join('').trim() || null;
}

/**
 * US-441 / RN-454: a nutricionista envia um anexo (JPG, PNG, HEIC/HEIF ou PDF, pelo conteúdo, até 10 MB) com um texto
 * opcional. PDF → mensagem `pronto` com o `chat_anexo`; imagem → `processando` com o `chat_anexo_original` e o job
 * `chat-anexo` na fila (na mesma transação: sem a fila, nada é gravado). Os avisos ao paciente (RN-456) na mesma transação.
 * Erros com o texto da §6.2, nada gravado (nem no disco): texto longo, formato, tamanho, limite de 100 anexos por dia no
 * consultório, conversa fechada, carimbo e cota. Paciente fora do consultório → PacienteNaoEncontradoError; sessão que não
 * é `nutri` → Error antes de abrir a transação.
 */
export async function salvarAnexoDaNutri(
  ctx: TenantContext,
  patientId: string,
  a: { conteudo: Buffer; nome: string; texto?: string },
  deps: {
    db?: Db;
    dataDir?: string;
    boss?: Pick<PgBoss, 'send'>;
    /** Só para os testes de concorrência: roda no `registrar`, com as travas seguras, antes do commit. */
    aposGravar?: () => Promise<void>;
  } = {},
): Promise<{ id: string } | ErroDeAnexo> {
  exigirNutri(ctx);
  if (!idValido(patientId)) throw new PacienteNaoEncontradoError();
  const t = a.texto === undefined ? 'vazio' : textoDoEnvio(a.texto);
  if (t === 'longo') return erro('longo');
  const texto = t === 'vazio' ? null : t;
  if (!a.conteudo?.length) return erro(texto === null ? 'vazio' : 'formato');
  if (a.conteudo.length > ANEXO_MAX_BYTES) return erro('tamanho');
  const real = detectarTipo(a.conteudo);
  if (!real || (real.ext !== 'pdf' && !(IMAGENS as readonly string[]).includes(real.ext))) return erro('formato');
  const pdf = real.ext === 'pdf';
  const nome = nomeDoAnexo(a.nome);
  // fora da transação: o start do pg-boss não pode esperar segurando as travas do consultório e do paciente
  const boss = deps.boss ?? (await getBoss());
  let id = '';
  let fuso = '';
  try {
    await salvarArquivo(
      ctx,
      {
        tipo: pdf ? 'chat_anexo' : 'chat_anexo_original',
        conteudo: a.conteudo,
        permitidos: pdf ? ['pdf'] : IMAGENS,
        patientId,
        antesDaReserva: async (tx) => {
          // RN-447: a trava do consultório é o PRIMEIRO comando daqui (os set_config do withTenant não travam nada)
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext('chat-anexos-tenant'), hashtext(${ctx.tenantId}))`);
          // os 100 do dia no fuso do consultório, contados no banco (nenhum Date do JS filtra criada_em)
          const [n] = (
            await tx.execute<{ n: number }>(sql`
              select count(*)::int as n
                from chat_mensagens m
               where m.tenant_id = ${ctx.tenantId} and m.autor = 'nutri' and m.anexo_tipo is not null
                 and m.criada_em >= (select date_trunc('day', now() at time zone t.fuso) at time zone t.fuso from tenants t where t.id = ${ctx.tenantId})`)
          ).rows;
          if (n.n >= LIMITE_ANEXOS_NUTRI_DIA) throw new RecusaDoAnexo('limite');
          const ok = await conferirEnvioDaNutri(tx, ctx, patientId);
          if (typeof ok === 'string') throw new RecusaDoAnexo(ok);
          fuso = ok.fuso;
        },
        registrar: async (tx, arquivo) => {
          const [m] = await tx
            .insert(chatMensagens)
            .values({
              tenantId: ctx.tenantId,
              patientId,
              autor: 'nutri',
              autorUserId: ctx.actorUserId!,
              texto,
              anexoStatus: pdf ? 'pronto' : 'processando',
              anexoTipo: pdf ? 'pdf' : 'imagem',
              anexoPath: pdf ? arquivo.caminho : null,
              anexoOriginalPath: pdf ? null : arquivo.caminho,
              anexoNome: nome,
              anexoBytes: arquivo.bytes,
            })
            .returning({ id: chatMensagens.id });
          id = m.id;
          if (!pdf) {
            const job = await boss.send('chat-anexo', { tenantId: ctx.tenantId, mensagemId: m.id } satisfies DadosChatAnexo, { db: fromDrizzle(tx, sql) });
            if (!job) throw new Error('a fila recusou a conversão do anexo');
          }
          // RN-456: push e e-mail ao paciente, agrupados, como no envio de texto
          await avisarPaciente(tx, { tenant: { id: ctx.tenantId, fuso }, patientId, tipo: 'chat_mensagem', agora: new Date() });
          await deps.aposGravar?.();
        },
      },
      { db: deps.db ?? getDb(), dataDir: deps.dataDir },
    );
  } catch (err) {
    if (err instanceof RecusaDoAnexo) return erro(err.codigo as Exclude<CodigoErroDeAnexo, 'muitas'>);
    if (err instanceof TipoNaoPermitidoError) return erro('formato');
    if (err instanceof CotaEsgotadaError) return erro('cota');
    throw err;
  }
  return { id };
}

/**
 * US-443 / RN-455 (T8b): o paciente envia uma foto (JPG, PNG ou HEIC/HEIF, pelo conteúdo, até 10 MB; PDF recusado pelo
 * conteúdo, mesmo com nome `.jpg`) com um texto opcional. Regra 9: `salvarArquivo` do `chat_anexo_original` (o único tipo
 * que a sessão de paciente grava, `paciente_arquivo_insert`) com:
 * - `antesDaReserva` = conferirDoPaciente: o paciente FOR UPDATE e, sob a trava, titular, conversa e limites (30/h, 200/dia,
 *   20 fotos/dia) — antes da reserva, que trava o tenant (paciente → tenant, a ordem do diário e do exame);
 * - `registrar` = gravarDoPaciente (app_chat_aviso_nutri_devido → INSERT `processando` com o original → e-mail à nutricionista)
 *   e o job `chat-anexo` na mesma transação. `anexo_nome` fica nulo (a tela mostra "Foto").
 * Erros com o texto do portal (§6.2), nada gravado (nem no disco). Só a sessão de paciente com conta (RN-440), conferida
 * antes de abrir a transação.
 */
export async function salvarFotoDoPaciente(
  ctx: TenantContext,
  a: { conteudo: Buffer; texto?: string },
  deps: {
    db?: Db;
    dataDir?: string;
    boss?: Pick<PgBoss, 'send'>;
    /** Só para os testes de concorrência: roda no `registrar`, com as travas seguras, antes do commit. */
    aposGravar?: (tx: Tx) => Promise<void>;
  } = {},
): Promise<{ id: string; textoFixo: CodigoTextoFixo | null } | ErroDeAnexo> {
  exigirPacienteComConta(ctx);
  const t = a.texto === undefined ? 'vazio' : textoDoEnvio(a.texto);
  if (t === 'longo') return erroPortal('longo');
  const texto = t === 'vazio' ? null : t;
  if (!a.conteudo?.length) return erroPortal(texto === null ? 'vazio' : 'formato');
  if (a.conteudo.length > ANEXO_MAX_BYTES) return erroPortal('tamanho');
  const real = detectarTipo(a.conteudo);
  if (!real || !(IMAGENS as readonly string[]).includes(real.ext)) return erroPortal('formato');
  const boss = deps.boss ?? (await getBoss());
  let r: { id: string; textoFixo: CodigoTextoFixo | null } | null = null;
  let textoFixo: CodigoTextoFixo | null = null;
  try {
    await salvarArquivo(
      ctx,
      {
        tipo: 'chat_anexo_original',
        conteudo: a.conteudo,
        permitidos: IMAGENS,
        patientId: ctx.patientId,
        antesDaReserva: async (tx) => {
          const ok = await conferirDoPaciente(tx, ctx, { texto, foto: true });
          if (ok === 'limite_fotos') throw new RecusaDoAnexo('limite');
          if ('erro' in ok) throw new RecusaDoAnexo(ok.erro === 'muitas' ? 'muitas' : 'conversa', ok.textoFixo);
          textoFixo = ok.textoFixo;
        },
        registrar: async (tx, arquivo) => {
          r = await gravarDoPaciente(tx, ctx, { texto, textoFixo, foto: { originalPath: arquivo.caminho, bytes: arquivo.bytes } });
          const job = await boss.send('chat-anexo', { tenantId: ctx.tenantId, mensagemId: r.id } satisfies DadosChatAnexo, { db: fromDrizzle(tx, sql) });
          if (!job) throw new Error('a fila recusou a conversão da foto');
          await deps.aposGravar?.(tx);
        },
      },
      { db: deps.db ?? getDb(), dataDir: deps.dataDir },
    );
  } catch (err) {
    if (err instanceof RecusaDoAnexo) {
      const e = erroPortal(err.codigo as Exclude<CodigoErroDeAnexo, 'carimbo'>);
      return err.textoFixo ? { ...e, textoFixo: err.textoFixo } : e;
    }
    if (err instanceof TipoNaoPermitidoError) return erroPortal('formato');
    if (err instanceof CotaEsgotadaError) return erroPortal('cota');
    throw err;
  }
  return r!;
}

/**
 * RN-454 (RLS Minor 5): o caminho do anexo PRONTO de uma mensagem da conversa, para "Abrir" (o download por signFileUrl).
 * Painel (`nutri`): a mensagem é buscada pelo `id` E pelo `patientId` da conversa aberta; portal (paciente com conta): pelo
 * paciente da sessão — o `patientId` recebido é ignorado. Mensagem de outra conversa, sem anexo, em processamento, com
 * falha ou removida, ou id inválido → null (404), sem audit_log. Achou → auditRead (entidade `chat`, a mensagem, o paciente
 * da linha lida) na mesma transação. Nunca devolve `anexo_original_path`.
 */
export async function caminhoDoAnexo(ctx: TenantContext, o: { patientId?: string; mensagemId: string }, db: Db = getDb()): Promise<string | null> {
  let patientId: string | undefined;
  if (ctx.role === 'nutri') patientId = o.patientId;
  else if (sessaoDePacienteComConta(ctx)) patientId = ctx.patientId;
  else throw new Error('mensagens: só a sessão nutri ou a de paciente com conta');
  if (!patientId || !idValido(patientId) || !idValido(o.mensagemId)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [m] = await tx
        .select({ id: chatMensagens.id, patientId: chatMensagens.patientId, caminho: chatMensagens.anexoPath })
        .from(chatMensagens)
        .where(
          and(
            eq(chatMensagens.tenantId, ctx.tenantId),
            eq(chatMensagens.patientId, patientId),
            eq(chatMensagens.id, o.mensagemId),
            eq(chatMensagens.anexoStatus, 'pronto'),
            isNotNull(chatMensagens.anexoPath),
          ),
        );
      if (!m?.caminho) return null;
      await auditRead(tx, { entidade: 'chat', entidadeId: m.id, patientId: m.patientId });
      return m.caminho;
    },
    db,
  );
}

/**
 * Spec 25 v0.5 (CH-D85, RN-453, R-444): a janela da auditoria da foto no balão — uma linha `ler` por pessoa, por foto e por
 * janela. Aqui, e não em `constantes.ts`: é regra do servidor (nenhum texto de tela), e `constantes.ts` é disputado com os
 * componentes da foto (PR 2). O valor foi aprovado com a spec v0.5; a função do banco aceita de 1 s a 24 h.
 */
export const JANELA_AUDITORIA_FOTO_S = 30 * 60;

/**
 * Spec 25 v0.5 (CH-D85; RN-454): o caminho da FOTO pronta de uma mensagem, para o `src` do balão (rota `/foto`, 303 para
 * signFileUrl). O mesmo corpo de `caminhoDoAnexo` — painel (`nutri`) pelo `patientId` da URL; portal (paciente com conta)
 * pelo paciente da sessão, ignorando o recebido; outra sessão → Error antes da transação — com `anexo_tipo = 'imagem'`: PDF,
 * imagem em processamento, com falha ou removida, mensagem de outra conversa ou de outro consultório e id inválido → null
 * (404), sem audit_log. Achou → `auditReadNaJanela` (entidade `chat`, a mensagem, o paciente da linha; uma linha por pessoa
 * e por janela de JANELA_AUDITORIA_FOTO_S) na mesma transação. Nunca devolve `anexo_original_path` (EXIF e GPS).
 */
export async function fotoDoAnexo(ctx: TenantContext, o: { patientId?: string; mensagemId: string }, db: Db = getDb()): Promise<string | null> {
  let patientId: string | undefined;
  if (ctx.role === 'nutri') patientId = o.patientId;
  else if (sessaoDePacienteComConta(ctx)) patientId = ctx.patientId;
  else throw new Error('mensagens: só a sessão nutri ou a de paciente com conta');
  if (!patientId || !idValido(patientId) || !idValido(o.mensagemId)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [m] = await tx
        .select({ id: chatMensagens.id, patientId: chatMensagens.patientId, caminho: chatMensagens.anexoPath })
        .from(chatMensagens)
        .where(
          and(
            eq(chatMensagens.tenantId, ctx.tenantId),
            eq(chatMensagens.patientId, patientId),
            eq(chatMensagens.id, o.mensagemId),
            eq(chatMensagens.anexoTipo, 'imagem'),
            eq(chatMensagens.anexoStatus, 'pronto'),
            isNotNull(chatMensagens.anexoPath),
          ),
        );
      if (!m?.caminho) return null;
      await auditReadNaJanela(tx, { entidade: 'chat', entidadeId: m.id, patientId: m.patientId }, JANELA_AUDITORIA_FOTO_S);
      return m.caminho;
    },
    db,
  );
}

/** Teto de ids numa consulta de processamento (a página mostra no máximo 50 mensagens). */
const MAX_IDS_PROCESSANDO = 50;

/**
 * Revisão da T8b (I9): quantas das mensagens `ids` (as da tela) desta conversa ainda estão em `processando` — para a tela
 * refazer quando alguma terminar. Painel (`nutri`): pelo `patientId` da conversa aberta; app (paciente com conta): pelo da
 * sessão (o recebido é ignorado). Só a contagem: nada de conteúdo, sem auditRead (como a situação, RN-452). Ids inválidos
 * são ignorados; outra sessão → Error antes de abrir a transação.
 */
export async function anexosEmProcessamento(ctx: TenantContext, o: { patientId?: string; ids: readonly string[] }, db: Db = getDb()): Promise<number> {
  let patientId: string | undefined;
  if (ctx.role === 'nutri') patientId = o.patientId;
  else if (sessaoDePacienteComConta(ctx)) patientId = ctx.patientId;
  else throw new Error('mensagens: só a sessão nutri ou a de paciente com conta');
  const ids = o.ids.filter(idValido).slice(0, MAX_IDS_PROCESSANDO);
  if (!patientId || !idValido(patientId) || !ids.length) return 0;
  const [r] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(chatMensagens)
        .where(and(eq(chatMensagens.tenantId, ctx.tenantId), eq(chatMensagens.patientId, patientId), inArray(chatMensagens.id, ids), eq(chatMensagens.anexoStatus, 'processando'))),
    db,
  );
  return r?.n ?? 0;
}
