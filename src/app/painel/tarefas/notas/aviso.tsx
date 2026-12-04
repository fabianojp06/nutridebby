import { MSG_NOTAS } from '@/modules/tarefas/constantes';

/**
 * TN-D57 (§7): o aviso fixo das Notas, no topo da lista e do formulário da nota, numa caixa neutra com os tokens que já
 * existem. Não é o `Aviso` (que só tem erro, aviso e ok): o âmbar faria um texto permanente parecer alerta, e ele não é
 * região viva (está na tela desde o carregamento).
 */
export function AvisoDasNotas() {
  return <p className="rounded-2xl border border-borda bg-linha p-3 text-texto">{MSG_NOTAS.aviso}</p>;
}
