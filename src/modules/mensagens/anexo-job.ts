import { readFile } from 'node:fs/promises';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Db, Tx } from '@/db/client';
import { chatMensagens, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { apagarArquivo, CotaEsgotadaError, resolverCaminho, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { FotoInvalidaError, fotoParaJpeg, type AbrirHeic } from '@/modules/portal/diario-foto-job';
import type { DadosChatAnexo } from './anexos';

// Só o worker importa este arquivo (sharp + heic-decode/WASM, pelo diario-foto-job): nenhuma rota do Next (guardas de grafo
// em src/modules/pacientes/exportacao.test.ts e src/modules/notificacoes/push.test.ts).
export type { DadosChatAnexo };

/** RN-454: o lado maior do JPEG servido (40 MP no máximo, conferidos pelo cabeçalho em fotoParaJpeg). */
const LADO_MAX = 1600;

/** A mensagem já não está em processamento com este original (a anonimização a levou a `falhou`): o job desiste. */
class MensagemMudouError extends Error {
  override name = 'MensagemMudouError';
}

/** `original`: só soltou o original que sobrou numa mensagem já `pronto`/`falhou` (a varredura conta as solturas, V7). */
export type FimDoAnexo = 'pronto' | 'ignorado' | 'falhou' | 'original';

/**
 * Job `chat-anexo` (RN-454; molde `diario-foto`). Idempotente: age sobre a mensagem `processando` com original (converte) ou
 * `pronto`/`falhou` que ainda aponta para o original (o worker caiu entre as duas transações, CH-D59: só o solta e apaga).
 * Regra 9: o JPEG entra por salvarArquivo e a mensagem aponta para ele no `registrar` (UPDATE `processando → pronto` com o
 * `anexo_path`; o gatilho confere a amarra ao stored_files do mesmo paciente, CH-D60); o original sai por apagarArquivo, com
 * o ponteiro solto por app_chat_soltar_anexo no `naMesmaTransacao` — nunca numa transação separada.
 * ORDEM DE TRAVAS (RN-447; a mesma da anonimização, que trava o paciente FOR UPDATE e leva a mensagem a `falhou`): no
 * antesDaReserva, o paciente (FOR SHARE) e depois a mensagem (FOR UPDATE), e o job DESISTE se ela já não está em
 * `processando` com este original — tudo antes da reserva, que trava o tenant (sem 40P01). Se mesmo assim o gatilho recusar
 * o `registrar` (42501), a transação desfaz o stored_files, `salvarArquivo` apaga o JPEG e o job encerra sem nova tentativa.
 * Imagem que não decodifica, acima de 40 MP, ou JPEG que não cabe na cota (nem pela diferença) → `falhou` na hora e o
 * original sai (UPDATE e soltura na mesma transação). Erro de infraestrutura → o pg-boss tenta de novo; na última, `falhou`.
 * `descartar` (a varredura da T8b): `processando` esquecida vira `falhou` e o original sai, sem nova conversão.
 * Log só com ids, códigos e o motivo técnico (RN-470).
 */
export async function converterAnexo(
  d: DadosChatAnexo,
  deps: {
    db: Db;
    dataDir: string;
    ultimaTentativa: boolean;
    abrirHeic?: AbrirHeic;
    descartar?: boolean;
    /** Só para os testes: depois da primeira leitura, antes de qualquer trava (R5). */
    aposLer?: () => Promise<void>;
    /** Só para os testes: depois da conversão, antes da transação da gravação. */
    aposConverter?: () => Promise<void>;
    /** Só para os testes: no antesDaReserva, com o paciente e a mensagem travados. */
    aposTravar?: (tx: Tx) => Promise<void>;
    /** Só para os testes: simula a queda entre gravar o JPEG e soltar o original. */
    naoSoltarOriginal?: boolean;
  },
): Promise<FimDoAnexo> {
  const ctx: TenantContext = { tenantId: d.tenantId, role: 'worker' };
  const arquivos = { db: deps.db, dataDir: deps.dataDir };
  const daMensagem = and(eq(chatMensagens.tenantId, d.tenantId), eq(chatMensagens.id, d.mensagemId));
  const [m] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ id: chatMensagens.id, patientId: chatMensagens.patientId, status: chatMensagens.anexoStatus, original: chatMensagens.anexoOriginalPath })
        .from(chatMensagens)
        .where(and(daMensagem, isNotNull(chatMensagens.anexoOriginalPath), inArray(chatMensagens.anexoStatus, ['processando', 'pronto', 'falhou']))),
    deps.db,
  );
  if (!m?.original) return 'ignorado';
  const original = m.original;
  await deps.aposLer?.();

  /**
   * Apaga o original e, na MESMA transação, solta o ponteiro por app_chat_soltar_anexo — só se a mensagem (travada) ainda
   * aponta para ele. `falhar`: a mensagem em `processando` vai antes a `falhou` (a função só solta o original fora de
   * `processando`). Ordem: mensagem → tenant (a do apagarArquivo e a da anonimização). Devolve o estado LIDO SOB A TRAVA
   * (rodada da T8a, R5): `pronto` se o job concluiu no meio, `falhou` se falhou (aqui ou antes), `ignorado` se a mensagem já
   * não aponta para o original (outra soltura chegou antes).
   */
  const soltarOriginal = async (falhar: boolean): Promise<FimDoAnexo> => {
    let fim: FimDoAnexo = 'ignorado';
    await apagarArquivo(ctx, { caminho: original }, {
      ...arquivos,
      naMesmaTransacao: async (tx) => {
        const [atual] = await tx.select({ status: chatMensagens.anexoStatus, original: chatMensagens.anexoOriginalPath }).from(chatMensagens).where(daMensagem).for('update');
        if (atual?.original !== original) return false;
        if (atual.status === 'processando') {
          if (!falhar) return false;
          await tx.update(chatMensagens).set({ anexoStatus: 'falhou', updatedAt: new Date() }).where(daMensagem);
        }
        await tx.execute(sql`select app_chat_soltar_anexo(${m.id}, ${original})`);
        fim = atual.status === 'pronto' ? 'pronto' : 'falhou';
        return true;
      },
    });
    return fim;
  };

  if (m.status !== 'processando') {
    // sobra de uma tentativa que caiu depois de gravar (ou de uma falha que não apagou)
    return (await soltarOriginal(false)) === 'ignorado' ? 'ignorado' : 'original';
  }
  /** Falhou (ou `descartar`): `falhou` e o original sai — devolve o estado lido sob a trava (R5). */
  const falhar = (): Promise<FimDoAnexo> => soltarOriginal(true);
  if (deps.descartar) return falhar();

  let convertido = false;
  try {
    const buf = await readFile(resolverCaminho(deps.dataDir, original));
    const jpeg = await fotoParaJpeg(buf, original.slice(original.lastIndexOf('.') + 1), { ladoMax: LADO_MAX, abrirHeic: deps.abrirHeic });
    await deps.aposConverter?.();
    await salvarArquivo(
      ctx,
      {
        tipo: 'chat_anexo',
        conteudo: jpeg,
        permitidos: ['jpg'],
        patientId: m.patientId,
        // o JPEG troca o original (apagado logo abaixo): a cota é conferida pela diferença
        substitui: original,
        antesDaReserva: async (tx) => {
          await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, m.patientId)).for('share');
          const [ainda] = await tx
            .select({ id: chatMensagens.id })
            .from(chatMensagens)
            .where(and(daMensagem, eq(chatMensagens.anexoStatus, 'processando'), eq(chatMensagens.anexoOriginalPath, original)))
            .for('update');
          if (!ainda) throw new MensagemMudouError();
          await deps.aposTravar?.(tx);
        },
        // sem filtro de situação: se a mensagem não estiver mais em `processando`, o gatilho recusa (42501) e tudo desfaz
        registrar: async (tx, arquivo) => {
          await tx.update(chatMensagens).set({ anexoStatus: 'pronto', anexoPath: arquivo.caminho, updatedAt: new Date() }).where(daMensagem);
        },
      },
      arquivos,
    );
    convertido = true;
    if (deps.naoSoltarOriginal) return 'pronto';
    await soltarOriginal(false);
    return 'pronto';
  } catch (err) {
    if (convertido) {
      // o JPEG já está gravado e apontado; a mensagem ainda aponta para o original (não é órfão): outra tentativa o apaga
      logger.warn({ tenantId: d.tenantId, mensagemId: d.mensagemId, motivo: 'original', err: nomeDoErro(err) }, 'original do anexo do chat não apagado');
      if (!deps.ultimaTentativa) throw err;
      return 'pronto';
    }
    if (err instanceof MensagemMudouError || sqlstateDoErro(err) === '42501') {
      // a anonimização chegou antes (RN-466): ela solta o original; nada de nova tentativa. R4 (revisor-rls): TODO 42501 cai
      // aqui — se a mensagem ainda estiver em `processando` (um 42501 por outro motivo), ela fica assim até a varredura
      // `expirar-chat-anexo` (varredura.ts, RN-474), que a leva a `falhou` e solta o original depois de 1 h sem job vivo
      logger.warn({ tenantId: d.tenantId, mensagemId: d.mensagemId, motivo: err instanceof MensagemMudouError ? 'mudou' : 'recusado', sqlstate: sqlstateDoErro(err) }, 'anexo do chat não convertido');
      return 'ignorado';
    }
    const definitivo = err instanceof FotoInvalidaError || err instanceof CotaEsgotadaError || deps.ultimaTentativa;
    const motivo = err instanceof FotoInvalidaError ? err.message : err instanceof CotaEsgotadaError ? 'cota' : 'erro';
    logger.warn({ tenantId: d.tenantId, mensagemId: d.mensagemId, motivo, definitivo, err: nomeDoErro(err), sqlstate: sqlstateDoErro(err) }, 'falha ao converter o anexo do chat');
    if (!definitivo) throw err;
    return falhar();
  }
}
