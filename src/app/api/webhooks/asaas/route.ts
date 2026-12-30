import { getEnv } from '@/env';
import { receberWebhookAsaas } from '@/modules/cobranca/webhook';

export const dynamic = 'force-dynamic';

/**
 * Planos e Cobrança, Entrega 3 (E3-02): o webhook do Asaas. Sem sessão; autenticado pelo cabeçalho `asaas-access-token`
 * (`ASAAS_WEBHOOK_TOKEN`). O proxy não atua em /api. Sem GET (o Next responde 405).
 * Sem token configurado: 404 · token ausente ou errado: 401 · > 64 KB: 413 · JSON inválido: 400 · senão 200 `{ ok: true }`.
 */
export function POST(req: Request) {
  return receberWebhookAsaas(req, { token: getEnv().ASAAS_WEBHOOK_TOKEN });
}
