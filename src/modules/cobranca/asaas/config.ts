/**
 * Entrega 3 (Decisão 19): o ambiente do Asaas é fixo por `ASAAS_AMBIENTE`, e a URL da API vem dele. A chave precisa do
 * prefixo do ambiente (`env.ts` confere no boot). `ASAAS_BASE_TESTE` troca a URL pelo simulador do E2E (`e2e/asaas-falso.ts`)
 * e é recusada em produção. Sem o ambiente ou a chave, `configDoAsaas` devolve `null`: a tela mostra "Pagamento indisponível
 * no momento" e os jobs não rodam. Este arquivo não importa nada (o `env.ts` o lê).
 */

export const AMBIENTES_ASAAS = ['sandbox', 'producao'] as const;
export type AmbienteAsaas = (typeof AMBIENTES_ASAAS)[number];

export const URL_DO_ASAAS: Record<AmbienteAsaas, string> = {
  sandbox: 'https://api-sandbox.asaas.com/v3',
  producao: 'https://api.asaas.com/v3',
};

/** O começo da chave de cada ambiente (documentação de chaves do Asaas). O `$` faz parte da chave. */
export const PREFIXO_DA_CHAVE_ASAAS: Record<AmbienteAsaas, string> = {
  sandbox: '$aact_hmlg_',
  producao: '$aact_prod_',
};

export type ConfigAsaas = { ambiente: AmbienteAsaas; apiKey: string; baseUrl: string };

export function configDoAsaas(env: { ASAAS_AMBIENTE?: AmbienteAsaas; ASAAS_API_KEY?: string; ASAAS_BASE_TESTE?: string }): ConfigAsaas | null {
  if (!env.ASAAS_AMBIENTE || !env.ASAAS_API_KEY) return null;
  const base = env.ASAAS_BASE_TESTE || URL_DO_ASAAS[env.ASAAS_AMBIENTE];
  return { ambiente: env.ASAAS_AMBIENTE, apiKey: env.ASAAS_API_KEY, baseUrl: base.replace(/\/+$/, '') };
}
