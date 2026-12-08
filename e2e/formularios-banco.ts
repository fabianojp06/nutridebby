import { eq } from 'drizzle-orm';
import * as schema from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { comBanco } from './whatsapp';

/**
 * Plano 29 (RN-622, RN-623): põe a folha de avaliação física da conta `email` de volta em `pendente`, sem job, com `pedido_em`
 * de agora. A semente (`E2E_FORMULARIOS_AXE`) a cria `pendente` na hora do `pnpm e2e:seed`, e o job `expirar-formulario-pdf`
 * do worker (a cada 15 min) leva a `falhou` o pendente há mais de 30 min — o E2E inteiro dura mais que isso (≈ 1 h no CI), então
 * quando o axe dos formulários chega a ela (perto do fim) a linha já virou "Não foi possível gerar o PDF.". O pedido sai pela
 * sessão `nutri` da própria conta (a única que o gatilho `formularios_impressao_regras` deixa pedir), que regrava `pedido_em`
 * com o relógio do banco; nenhum job é enfileirado (como na semente: a tela fica em "Gerando o PDF…" até a expiração).
 */
export async function refazerFolhaDeAvaliacaoFisicaPendente(email: string): Promise<void> {
  const refeitos = await comBanco(async (db) => {
    const [conta] = await db.select({ id: schema.user.id, tenantId: schema.user.tenantId }).from(schema.user).where(eq(schema.user.email, email));
    if (!conta?.tenantId) throw new Error(`conta ${email} não existe (rode pnpm e2e:seed)`);
    return withTenant(
      { tenantId: conta.tenantId, role: 'nutri', actorUserId: conta.id },
      (tx) => tx.update(schema.formulariosImpressao).set({ status: 'pendente', updatedAt: new Date() }).where(eq(schema.formulariosImpressao.tipo, 'avaliacao_fisica')).returning({ id: schema.formulariosImpressao.id }),
      db,
    );
  });
  if (refeitos.length !== 1) throw new Error(`a conta ${email} deveria ter 1 pedido da folha de avaliação física (achei ${refeitos.length})`);
}
