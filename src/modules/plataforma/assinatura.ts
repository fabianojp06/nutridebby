import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { adminActions } from '@/db/schema';
import { CATALOGO, PLANOS, type Plano } from '@/modules/planos/catalogo';
import { MSG_CONTA_NAO_ENCONTRADA } from './tenant-status';

/** Na Entrega 1 a admin só grava estes três estados; os demais (teste, em_atraso, so_exportar, encerrada) são da Entrega 2. */
export const ESTADOS_DA_ADMIN = ['isenta', 'ativa', 'pausada'] as const;
export type EstadoDaAdmin = (typeof ESTADOS_DA_ADMIN)[number];

export const MSG_ESCOLHA_O_PLANO = 'Escolha o plano da conta ativa.';

export type EntradaDeAssinatura = { adminUserId: string; tenantId: string; estado: EstadoDaAdmin; plano: Plano | null };

/**
 * Planos e Cobrança (E1-07): a admin marca a situação e o plano do consultório. `isenta` grava plano nulo (a tela não mostra
 * um plano que não vale); `ativa` exige plano; `pausada` aceita com ou sem. A data do estado só muda quando o estado muda.
 * Só `tenants` e `admin_actions` (nenhuma tabela 🔒); transação no contexto vazio, como `definirIaLiberada`.
 */
export async function definirAssinatura(db: Db, input: EntradaDeAssinatura): Promise<{ ok: true } | { erro: string }> {
  const { adminUserId, tenantId, estado } = input;
  if (!(ESTADOS_DA_ADMIN as readonly string[]).includes(estado)) return { erro: 'Situação inválida.' };
  const plano = estado === 'isenta' ? null : input.plano;
  if (plano !== null && !(PLANOS as readonly string[]).includes(plano)) return { erro: 'Plano inválido.' };
  if (estado === 'ativa' && plano === null) return { erro: MSG_ESCOLHA_O_PLANO };
  return db.transaction(async (tx) => {
    const r = await tx.execute(sql`update tenants
         set plano = ${plano},
             assinatura_estado_em = case when assinatura_estado is distinct from ${estado} then now() else assinatura_estado_em end,
             assinatura_estado = ${estado},
             updated_at = now()
       where id = ${tenantId}::uuid
       returning id`);
    if (!r.rows.length) return { erro: MSG_CONTA_NAO_ENCONTRADA };
    await tx.insert(adminActions).values({ adminUserId, acao: 'definir_assinatura', alvoTenantId: tenantId, origem: 'admin' });
    return { ok: true as const };
  });
}

const NOME_DO_ESTADO: Record<string, string> = { isenta: 'Isenta', ativa: 'Ativa', pausada: 'Pausada', teste: 'Teste', em_atraso: 'Em atraso', so_exportar: 'Só exportar', encerrada: 'Encerrada' };

/** "Isenta", "Ativa · Essencial": o texto da lista e da página da conta. */
export function rotuloDaAssinatura(c: { assinaturaEstado: string; plano: string | null }): string {
  const estado = NOME_DO_ESTADO[c.assinaturaEstado] ?? c.assinaturaEstado;
  const plano = (PLANOS as readonly string[]).includes(c.plano ?? '') ? CATALOGO[c.plano as Plano].nome : null;
  return plano ? `${estado} · ${plano}` : estado;
}
