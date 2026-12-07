import { and, eq, isNotNull } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { iaTarefas, tenants, type IaTarefaRow } from '@/db/schema';
import { estornar, marcarIncerto } from '../cota';

/**
 * Plano 21B (RN-644, RN-664, RN-655): o encerramento da importação do relatório da balança — a tarefa de IA é a dona do
 * relatório pendente (`laudo_path`) até a avaliação ser salva (o ponteiro passa para o laudo da avaliação) ou o relatório
 * ser solto. Aqui, só o PR 1: `travarImportacao` e `encerrarImportacao`; o pedido, a abertura e o descarte vêm no PR 2.
 *
 * ORDEM DE TRAVAS ÚNICA (LB-D30): paciente → tenant → tarefa, em todo caminho que mexe na tarefa dona do relatório (pedido,
 * portão, gravação do resultado, "Salvar", "Remover", "Tentar de novo", varredura, anonimização, rede). Quem chama trava o
 * PACIENTE antes (FOR UPDATE; `carregarPacienteParaEscrita` onde o bloqueio importa, nada na varredura, na rede e na
 * anonimização, que lidam com bloqueado). NUNCA `cancelarTarefas` para encerrar uma importação: ele cancela só `na_fila` e
 * `pronta`, trava a tarefa depois de outras e não solta o ponteiro.
 */
export type TarefaBia = IaTarefaRow & { laudoPath: string };

/** Dentro de withTenant, depois de travar o paciente: tenant `FOR NO KEY UPDATE` → a tarefa `FOR UPDATE` (do paciente, do tipo, com relatório). */
export async function travarImportacao(tx: Tx, o: { tenantId: string; patientId: string; tarefaId: string }): Promise<TarefaBia | null> {
  await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, o.tenantId)).for('no key update');
  const [t] = await tx
    .select()
    .from(iaTarefas)
    .where(and(eq(iaTarefas.id, o.tarefaId), eq(iaTarefas.patientId, o.patientId), eq(iaTarefas.tipo, 'leitura_bioimpedancia'), isNotNull(iaTarefas.laudoPath)))
    .for('update');
  return (t as TarefaBia | undefined) ?? null;
}

const FINAIS = new Set(['falhou', 'aplicada', 'descartada', 'expirada', 'cancelada']);

/**
 * Molde do ramo `semAutorizacao` de `expirarTarefasDoTenant`, sempre num UPDATE só com `laudo_path := null` (o CHECK
 * `ia_tarefas_bia_com_laudo` recusa `na_fila`/`processando`/`pronta` sem ponteiro, por isso o estado muda junto):
 * - `na_fila` → `cancelada` e a reserva estornada;
 * - `processando` → `cancelada`; com `enviado_em` a reserva fica como custo (resultado incerto), sem ele é estornada;
 * - `pronta` → `aplicada` com `linhas_aplicadas` (só o "Salvar", com `aplicadas > 0`) ou `descartada`; o resultado esvaziado;
 * - estados finais: só o ponteiro vai a nulo (o estado e o conteúdo já esvaziado ficam).
 */
export async function encerrarImportacao(
  tx: Tx,
  t: TarefaBia,
  o: { agora: Date; por: string | null; aplicadas?: number },
): Promise<{ status: IaTarefaRow['status']; estornou: boolean; incerta: boolean }> {
  if (FINAIS.has(t.status)) {
    await tx.update(iaTarefas).set({ laudoPath: null, updatedAt: o.agora }).where(eq(iaTarefas.id, t.id));
    return { status: t.status, estornou: false, incerta: false };
  }
  const esvaziar = { resultado: null, parametros: null, encerradoEm: o.agora, encerradoPor: o.por, updatedAt: o.agora, laudoPath: null } as const;
  if (t.status === 'pronta') {
    const aplicada = (o.aplicadas ?? 0) > 0;
    await tx
      .update(iaTarefas)
      .set(aplicada ? { ...esvaziar, status: 'aplicada', linhasAplicadas: o.aplicadas } : { ...esvaziar, status: 'descartada' })
      .where(eq(iaTarefas.id, t.id));
    return { status: aplicada ? 'aplicada' : 'descartada', estornou: false, incerta: false };
  }
  // na_fila ou processando
  await tx.update(iaTarefas).set({ ...esvaziar, status: 'cancelada' }).where(eq(iaTarefas.id, t.id));
  if (t.status === 'processando' && t.enviadoEm) {
    await marcarIncerto(tx, t.id, o.agora);
    return { status: 'cancelada', estornou: false, incerta: true };
  }
  await estornar(tx, t.id, o.agora);
  return { status: 'cancelada', estornou: true, incerta: false };
}
