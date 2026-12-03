import { and, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { Db } from '@/db/client';
import { chatMensagens, storedFiles } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { apagarArquivo } from '@/modules/plataforma/armazenamento';
import { listarTenantsParaVarredura } from '@/modules/plataforma/tenant-status';
import { converterAnexo, type DadosChatAnexo } from './anexo-job';

// Só o worker importa este arquivo (pelo anexo-job: sharp e HEIC): nenhuma rota do Next (guardas de grafo).

/** RN-474: uma mensagem em `processando` há mais de 1 h foi abandonada (as tentativas do job somam poucos minutos). */
export const ANEXO_PARADO_MAX_MS = 3600_000;
/** RN-474: arquivo `chat_*` sem mensagem que aponte para ele, com mais de 1 h. */
const ORFAO_MIN_MS = 3600_000;
const JOB_VIVO = new Set(['created', 'retry', 'active']);
/**
 * CH-D81 (revisor-rls da T8b, V2): o job `created` há mais de 1 h não tem consumidor (o worker antigo na volta atrás, §9.9)
 * — conta como morto; `retry` e `active`, e o `created` recente, contam como conversão em andamento (não disputar com ela).
 * Rodada da T9 (revisor-rls da T8, M1): só com este worker de pé há mais de 1 h (`process.uptime()`) — depois de uma queda
 * longa, a fila acumulada ainda vai ser consumida e não vira `falhou` na primeira varredura.
 */
const CREATED_MORTO_MS = 3600_000;
const vivo = (j: { state: string; createdOn: Date }, agora: Date, uptimeMs: number) =>
  JOB_VIVO.has(j.state) && !(j.state === 'created' && uptimeMs > CREATED_MORTO_MS && agora.getTime() - new Date(j.createdOn).getTime() > CREATED_MORTO_MS);

/**
 * Sem dono: nenhuma mensagem do tenant aponta para o arquivo (nem como anexo, nem como original). Colunas de `stored_files`
 * qualificadas à mão (a regressão do Drizzle no PR 2: numa consulta de uma tabela só, o nome da tabela some das colunas).
 */
const semDono = sql`(stored_files.tipo in ('chat_anexo', 'chat_anexo_original')
  and not exists (select 1 from chat_mensagens m where m.tenant_id = stored_files.tenant_id
                    and (m.anexo_path = stored_files.caminho or m.anexo_original_path = stored_files.caminho)))`;

export type ResultadoDaVarredura = { falhas: number; originais: number; orfaos: number };

/**
 * Fila `expirar-chat-anexo`, de 15 em 15 min (RN-474; molde expirarFotosPendentes e exames-enviados-varredura), por tenant:
 * 1. Mensagem presa em `processando` há mais de 1 h, sem job vivo da fila `chat-anexo` para ela → `falhou` e o original sai
 *    (converterAnexo com `descartar`: UPDATE e app_chat_soltar_anexo na transação do apagarArquivo). Não converte de novo:
 *    se a queda foi falta de memória com esta imagem, cada varredura derrubaria o worker outra vez.
 * 2. Original que sobrou numa mensagem `pronto` ou `falhou` (o job caiu entre as transações, CH-D59) → só sai o original
 *    (converterAnexo: soltura por app_chat_soltar_anexo, só fora de `processando`). O `anexo_path` nunca sai aqui: só na
 *    anonimização do titular (RN-466; o banco recusa fora dela).
 * 3. Arquivo `chat_anexo`/`chat_anexo_original` sem mensagem que aponte para ele, com mais de 1 h → apagarArquivo (o "sem
 *    dono" reconferido na transação da remoção).
 * Ordem de travas (onda final do PR 3, revisor-rls R1): mensagem → tenant (o `naMesmaTransacao` do `apagarArquivo`); o
 * paciente só é travado no `antesDaReserva` da conversão do job. Uma transação por item; um item com erro não para os outros nem o tenant com erro os
 * outros tenants (o próximo ciclo tenta de novo). Log só com contagens, ids e o nome/SQLSTATE do erro (RN-470).
 */
export async function varrerAnexosDoChat(
  deps: { db: Db; dataDir: string; boss: Pick<PgBoss, 'findJobs'>; /** CH-D81: há quanto tempo o worker está de pé (padrão: `process.uptime()`). */ uptimeMs?: number },
  agora: Date,
): Promise<ResultadoDaVarredura> {
  const uptimeMs = deps.uptimeMs ?? process.uptime() * 1000;
  const r: ResultadoDaVarredura = { falhas: 0, originais: 0, orfaos: 0 };
  const arquivos = { db: deps.db, dataDir: deps.dataDir };
  const falha = (err: unknown, tenantId: string, etapa: string, id?: string) =>
    logger.error({ err: nomeDoErro(err), sqlstate: sqlstateDoErro(err), tenantId, ...(id ? { id } : {}), etapa }, 'falha na varredura dos anexos do chat');
  for (const t of await listarTenantsParaVarredura(deps.db)) {
    const ctx: TenantContext = { tenantId: t.id, role: 'worker' };
    try {
      const parados = await withTenant(
        ctx,
        (tx) =>
          tx
            .select({ id: chatMensagens.id })
            .from(chatMensagens)
            .where(and(eq(chatMensagens.anexoStatus, 'processando'), lt(chatMensagens.criadaEm, new Date(agora.getTime() - ANEXO_PARADO_MAX_MS)))),
        deps.db,
      );
      for (const m of parados) {
        try {
          const jobs = await deps.boss.findJobs<DadosChatAnexo>('chat-anexo', { data: { mensagemId: m.id } });
          if (jobs.some((j) => vivo(j, agora, uptimeMs))) continue;
          if ((await converterAnexo({ tenantId: t.id, mensagemId: m.id }, { ...arquivos, ultimaTentativa: true, descartar: true })) === 'falhou') r.falhas++;
        } catch (err) {
          falha(err, t.id, 'parado', m.id);
        }
      }

      const sobras = await withTenant(
        ctx,
        (tx) =>
          tx
            .select({ id: chatMensagens.id })
            .from(chatMensagens)
            .where(and(isNotNull(chatMensagens.anexoOriginalPath), inArray(chatMensagens.anexoStatus, ['pronto', 'falhou']))),
        deps.db,
      );
      for (const m of sobras) {
        try {
          // V7: conta só a soltura efetiva (outra soltura pode ter chegado antes)
          if ((await converterAnexo({ tenantId: t.id, mensagemId: m.id }, { ...arquivos, ultimaTentativa: true })) === 'original') r.originais++;
        } catch (err) {
          falha(err, t.id, 'original', m.id);
        }
      }

      const orfaos = await withTenant(
        ctx,
        (tx) =>
          tx
            .select({ id: storedFiles.id, caminho: storedFiles.caminho })
            .from(storedFiles)
            .where(and(inArray(storedFiles.tipo, ['chat_anexo', 'chat_anexo_original']), lt(storedFiles.createdAt, new Date(agora.getTime() - ORFAO_MIN_MS)), semDono)),
        deps.db,
      );
      // log com o id do stored_files, nunca o caminho
      for (const f of orfaos) {
        try {
          const ok = await apagarArquivo(ctx, { caminho: f.caminho }, {
            ...arquivos,
            naMesmaTransacao: async (tx) => (await tx.select({ c: storedFiles.caminho }).from(storedFiles).where(and(eq(storedFiles.caminho, f.caminho), semDono))).length > 0,
          });
          if (ok) r.orfaos++;
        } catch (err) {
          falha(err, t.id, 'orfao', f.id);
        }
      }
    } catch (err) {
      falha(err, t.id, 'tenant');
    }
  }
  if (r.falhas || r.originais || r.orfaos) logger.warn(r, 'varredura dos anexos do chat: parados, originais que sobraram e órfãos');
  return r;
}
