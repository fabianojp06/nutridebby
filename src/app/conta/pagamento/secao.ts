import type { TenantRow } from '@/db/schema';
import type { TenantContext } from '@/db/tenant';
import type { AmbienteAsaas } from '@/modules/cobranca/asaas/config';
import type { CobrancaAberta } from '@/modules/cobranca/pagamento';

/**
 * E3-03 (Task 5): o que a página `/conta/pagamento` passa a cada seção das trilhas (Troca de plano, Task 7; Renovação, Task 8;
 * Histórico, Task 9). A página é só da Task 5 ("Arquivos disputados" do plano): cada trilha lê daqui o que precisa e busca o
 * resto dentro do próprio componente, sem mudar a página. `liberado`: `pagamentoLiberado` (Decisão 28) já decidido.
 */
export type PropsDaSecao = {
  ctx: TenantContext;
  tenant: TenantRow;
  /** O ambiente do Asaas do app; `null` sem o Asaas configurado. */
  ambiente: AmbienteAsaas | null;
  liberado: boolean;
  /** A cobrança aberta mais recente do consultório no ambiente (`cobrancaAberta`), já lida pela página. */
  aberta: CobrancaAberta | null;
  /** Hoje em Brasília (`AAAA-MM-DD`). */
  hoje: string;
  /** (integração) A recusa do cancelar ou do desfazer que acabou de voltar (`recusaDoCodigo` do `?recusa=`). */
  recusa?: string | null;
};
