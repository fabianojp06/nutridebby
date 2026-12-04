import { notFound } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_METAS } from '@/modules/metas/constantes';
import { buscarModeloMeta } from '@/modules/metas/modelos';
import { salvarModeloMetaAction } from '../actions';
import { ModeloMetaForm } from '../modelo-form';

export const dynamic = 'force-dynamic';

const M = MSG_METAS.modelos;

/** US-527: editar um modelo ativo (arquivado, de outro consultório ou id inválido → 404). As metas já dadas não mudam. */
export default async function EditarModeloMetaPage({ params }: PageProps<'/painel/metas/[modeloId]'>) {
  const { modeloId } = await params;
  const { ctx } = await requireNutri(`/painel/metas/${modeloId}`);
  const modelo = await buscarModeloMeta(ctx, modeloId);
  if (!modelo) notFound();
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <h1 className="font-titulo text-2xl font-semibold">{M.editarTitulo}</h1>
      <p className="text-sm text-suave">{M.snapshot}</p>
      <ModeloMetaForm
        acao={salvarModeloMetaAction.bind(null, modelo.id)}
        inicial={{ titulo: modelo.titulo, comoFazer: modelo.comoFazer ?? '', categoria: modelo.categoria, lembreteSugerido: modelo.lembreteSugerido ?? '' }}
      />
    </main>
  );
}
