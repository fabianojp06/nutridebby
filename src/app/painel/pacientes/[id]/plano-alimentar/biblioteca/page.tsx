import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ListaDoPaciente } from '@/components/biblioteca/lista-do-paciente';
import { bibliotecaAberta, buscarNaBiblioteca } from '@/modules/biblioteca/consulta';
import { metaDoPaciente } from '@/modules/biblioteca/usar';
import { MSG_BLOQUEADO } from '@/modules/pacientes/base';
import { kcalTexto } from '@/modules/plano-alimentar/calculo';
import { carregarProntuario } from '../../prontuario';

export const dynamic = 'force-dynamic';

/**
 * Biblioteca NutriDeby dentro do paciente. Com cálculo de gasto, a energia mais próxima da meta vem primeiro (nada é
 * escondido); sem cálculo, os mais usados. Sem nenhum plano no ar, a rota não existe.
 */
export default async function BibliotecaDoPacientePage({ params }: PageProps<'/painel/pacientes/[id]/plano-alimentar/biblioteca'>) {
  const { id } = await params;
  const { ctx, tenant, paciente } = await carregarProntuario(id); // nutricionista e paciente do consultório
  if (!(await bibliotecaAberta())) notFound(); // antes do cálculo: sem biblioteca, o prontuário não é lido à toa
  const meta = await metaDoPaciente(ctx, paciente.id, tenant.fuso);
  const planos = await buscarNaBiblioteca({}, { metaKcal: meta?.kcal });
  const voltar = `/painel/pacientes/${paciente.id}/plano-alimentar`;
  return (
    <section aria-labelledby="biblioteca-do-paciente" className="space-y-4">
      <Link href={voltar} className="inline-flex min-h-11 items-center text-sm underline">Voltar às versões</Link>
      <h2 id="biblioteca-do-paciente" className="text-xl font-semibold">Biblioteca NutriDeby para o paciente</h2>
      {paciente.status === 'bloqueado' && <p role="status">{MSG_BLOQUEADO}</p>}
      {meta && (
        <p className="flex flex-wrap justify-between gap-x-4">
          <span>Meta do último cálculo: {kcalTexto(meta.kcal)} kcal</span>
          <span className="text-suave">Ordenado pela energia mais próxima</span>
        </p>
      )}
      <ListaDoPaciente planos={planos} base={`${voltar}/biblioteca`} />
    </section>
  );
}
