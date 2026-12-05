import { eq } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { siteProfissional } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger, nomeDoErro } from '@/lib/logger';
import { processarCapa } from '@/modules/conteudo/capa';
import { apagarArquivo, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { FOTO_LADO_MAX, FOTO_MAX_BYTES, MSG_SITE } from './constantes';

/**
 * Plano 28 (US-561, RN-568, regra 9): a foto do site profissional (tipo `site_foto`, do consultório, sem dono). Entra só
 * por `trocarFotoDoSite` (`salvarArquivo`, ponteiro no `registrar`) e sai só por `removerFotoDoSite` ou pela troca
 * (`apagarArquivo`, ponteiro conferido no `naMesmaTransacao`); servida só por `signFileUrl`. Molde de `conteudo/arquivos.ts`.
 */

type Deps = {
  db?: Db;
  dataDir?: string;
  /** Só para os testes: chamado no `antesDaReserva`, com a linha do site já travada e antes da cota (prova da ordem de travas). */
  depoisDaTravaDaLinha?: () => Promise<void>;
};

export class FotoGrandeError extends Error {
  constructor() {
    super(MSG_SITE.fotoGrande);
    this.name = 'FotoGrandeError';
  }
}

const exigirNutri = (ctx: TenantContext) => {
  if (ctx.role !== 'nutri') throw new Error('site: só a sessão nutri');
};

/** RN-568: JPG ou PNG (tipo pelo conteúdo; HEIC e WebP fora) → JPEG ≤ 800 px, sem EXIF, transparência sobre branco. */
export const processarFotoDoSite = (conteudo: Buffer): Promise<Buffer> => processarCapa(conteudo, ['jpg', 'png'], FOTO_LADO_MAX);

/**
 * Troca (ou envia a primeira) foto. A foto pode chegar antes do primeiro "Salvar" (SP-D65): no `antesDaReserva`, a linha
 * nasce com os padrões (`on conflict do nothing`) e é travada (`for update`) — dois envios ao mesmo tempo se enfileiram, e
 * a anterior de cada um é apagada depois do commit: sobra uma foto só, e a cota conta só ela. Ordem de travas de
 * `salvarArquivo`: linha do site → tenant (cota) → registro.
 */
export async function trocarFotoDoSite(ctx: TenantContext, conteudo: Buffer, deps: Deps = {}): Promise<string> {
  exigirNutri(ctx);
  if (conteudo.length > FOTO_MAX_BYTES) throw new FotoGrandeError();
  const jpeg = await processarFotoDoSite(conteudo);
  let antiga: string | null = null;
  const salvo = await salvarArquivo(
    ctx,
    {
      tipo: 'site_foto',
      conteudo: jpeg,
      permitidos: ['jpg'],
      antesDaReserva: async (tx) => {
        await tx.insert(siteProfissional).values({ tenantId: ctx.tenantId }).onConflictDoNothing({ target: siteProfissional.tenantId });
        const [l] = await tx.select({ fotoPath: siteProfissional.fotoPath }).from(siteProfissional).where(eq(siteProfissional.tenantId, ctx.tenantId)).for('update');
        antiga = l?.fotoPath ?? null;
        await deps.depoisDaTravaDaLinha?.();
      },
      registrar: async (tx, a) => {
        await tx.update(siteProfissional).set({ fotoPath: a.caminho, updatedAt: new Date() }).where(eq(siteProfissional.tenantId, ctx.tenantId));
      },
    },
    deps,
  );
  if (antiga) await apagarSolta(ctx, antiga, deps);
  return salvo.caminho;
}

/**
 * Apaga a foto que o site deixou de apontar (se ainda aponta — outra troca no meio —, fica). Roda depois do commit da
 * troca: a falha aqui não desfaz a foto nova (a resposta continua "Foto atualizada."); o log leva só o nome do erro e o
 * consultório, e o arquivo que sobrar fica para a varredura de `site_foto` órfã (backlog, runbook do Plano 28).
 */
async function apagarSolta(ctx: TenantContext, caminho: string, deps: Deps): Promise<void> {
  try {
    await apagarArquivoSolto(ctx, caminho, deps);
  } catch (e) {
    logger.warn({ tenantId: ctx.tenantId, erro: nomeDoErro(e) }, 'foto anterior do site não apagada');
  }
}

async function apagarArquivoSolto(ctx: TenantContext, caminho: string, deps: Deps): Promise<void> {
  await apagarArquivo(ctx, { caminho }, {
    ...deps,
    naMesmaTransacao: async (tx: Tx) => {
      const [l] = await tx.select({ fotoPath: siteProfissional.fotoPath }).from(siteProfissional).where(eq(siteProfissional.tenantId, ctx.tenantId)).for('update');
      return !l || l.fotoPath !== caminho;
    },
  });
}

/** "Remover foto": o ponteiro sai no `naMesmaTransacao` de `apagarArquivo`, com a linha travada (regra 9). */
export async function removerFotoDoSite(ctx: TenantContext, deps: Deps = {}): Promise<boolean> {
  exigirNutri(ctx);
  const [l] = await withTenant(
    ctx,
    (tx) => tx.select({ fotoPath: siteProfissional.fotoPath }).from(siteProfissional).where(eq(siteProfissional.tenantId, ctx.tenantId)),
    deps.db ?? getDb(),
  );
  if (!l?.fotoPath) return false;
  const caminho = l.fotoPath;
  return apagarArquivo(ctx, { caminho }, {
    ...deps,
    naMesmaTransacao: async (tx) => {
      const [x] = await tx.select({ fotoPath: siteProfissional.fotoPath }).from(siteProfissional).where(eq(siteProfissional.tenantId, ctx.tenantId)).for('update');
      if (!x || x.fotoPath !== caminho) return false;
      await tx.update(siteProfissional).set({ fotoPath: null, updatedAt: new Date() }).where(eq(siteProfissional.tenantId, ctx.tenantId));
      return true;
    },
  });
}
