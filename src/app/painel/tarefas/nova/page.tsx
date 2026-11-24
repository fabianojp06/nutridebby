import Link from 'next/link';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_TAREFAS } from '@/modules/tarefas/constantes';
import { pacientesParaTarefa } from '@/modules/tarefas/tarefas';
import { TarefaForm } from '../tarefa-form';
import { pacienteDaUrl } from '../url';

export const dynamic = 'force-dynamic';

const M = MSG_TAREFAS;

/**
 * US-600/US-601 (§4.1, §7): "Nova tarefa" (`?paciente=<id>`, vindo da ficha pelo "Adicionar"). O paciente da URL vem
 * escolhido se estiver no seletor (ativo ou arquivado do consultório); inválido, bloqueado, anonimizado ou de outro
 * consultório fica sem seleção. A action confere tudo de novo sob a trava (RN-604).
 */
export default async function NovaTarefaPage({ searchParams }: PageProps<'/painel/tarefas/nova'>) {
  const { ctx } = await requireNutri('/painel/tarefas/nova');
  const sp = await searchParams;
  const pacientes = await pacientesParaTarefa(ctx);
  const pedido = pacienteDaUrl(sp.paciente);
  const escolhido = pedido && pacientes.some((p) => p.id === pedido) ? pedido : '';
  return (
    <>
      <h1 id="titulo-tarefa" tabIndex={-1} className="font-titulo text-2xl font-semibold">
        {M.nova}
      </h1>
      <TarefaForm pacientes={pacientes} inicial={{ titulo: '', detalhes: '', prazo: '', paciente: escolhido }} />
      <Link href="/painel/tarefas" className="inline-flex min-h-11 items-center text-link underline">
        {M.voltar}
      </Link>
    </>
  );
}
