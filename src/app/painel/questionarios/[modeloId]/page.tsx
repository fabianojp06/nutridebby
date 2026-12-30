import { notFound } from 'next/navigation';
import { ModeloEditor } from '@/app/painel/anamnese/modelos/modelo-editor';
import { RecursoBloqueado } from '@/components/recurso-bloqueado';
import { planoEfetivo, podeUsar } from '@/modules/planos/recursos';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_QUESTIONARIO as M } from '@/modules/questionarios/constantes';
import { buscarQuestionario } from '@/modules/questionarios/modelos';
import { salvarQuestionarioAction } from '../actions';

export const dynamic = 'force-dynamic';

/** US-520: editar um modelo ativo de questionário (arquivado, de anamnese ou de outro consultório → 404). */
export default async function EditarQuestionarioPage({ params }: PageProps<'/painel/questionarios/[modeloId]'>) {
  const { modeloId } = await params;
  const { ctx, tenant } = await requireNutri(`/painel/questionarios/${modeloId}`);
  if (!podeUsar(tenant, 'questionarios_pre_consulta')) return <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6"><RecursoBloqueado recurso="questionarios_pre_consulta" planoAtual={planoEfetivo(tenant)} nivel={1} /></main>;
  const modelo = await buscarQuestionario(ctx, modeloId);
  if (!modelo) notFound();
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <h1 className="font-titulo text-2xl font-semibold">{M.editarTitulo}</h1>
      <p className="text-sm text-suave">{M.snapshot}</p>
      <ModeloEditor
        acao={salvarQuestionarioAction.bind(null, modelo.id)}
        inicial={{ nome: modelo.nome, perguntas: modelo.schema.perguntas, introducao: modelo.schema.introducao }}
        finalidade="questionario"
      />
    </main>
  );
}
