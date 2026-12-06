import { MSG_TAREFAS } from '@/modules/tarefas/constantes';
import { tarefasDoPaciente } from '@/modules/tarefas/tarefas';
import type { SecaoDaFicha } from '../tipos';

/**
 * Plano 29 (RN-608, TN-D43): as tarefas abertas do paciente — o rótulo genérico "Tarefa", o prazo (ou o dia da criação) e a
 * situação; o título livre fica na lista e na tela da tarefa. Titular bloqueado ou anonimizado: nada (RN-604, pela
 * visibilidade de `tarefasDoPaciente`). Sem `leitura` (a seção não devolve dado auditado) e sem `noApp` (o paciente não vê as
 * tarefas). A nova tarefa sai do Adicionar, no grupo "Outros", com o paciente da ficha (TN-D74).
 */
export const secaoTarefas: SecaoDaFicha = {
  id: 'tarefas',
  titulo: MSG_TAREFAS.titulo,
  aba: '',
  verTodos: (patientId) => `/painel/tarefas?paciente=${patientId}`,
  disponivel: () => true,
  async resumo(tx, patientId, fuso) {
    const r = await tarefasDoPaciente(tx, patientId, fuso);
    return {
      total: r.total,
      ultimos: r.ultimos.map((t) => ({ id: t.id, rotulo: MSG_TAREFAS.rotuloSecao, data: t.data, situacao: t.situacao, href: `/painel/tarefas/${t.id}` })),
    };
  },
  adicionar: [{ grupo: 'outros', rotulo: MSG_TAREFAS.adicionar, destino: { hrefDoPaciente: (patientId) => `/painel/tarefas/nova?paciente=${patientId}` } }],
};
