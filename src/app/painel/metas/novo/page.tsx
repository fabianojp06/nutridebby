import { requireNutri } from '@/lib/tenant-session';
import { MSG_METAS } from '@/modules/metas/constantes';
import { salvarModeloMetaAction } from '../actions';
import { ModeloMetaForm } from '../modelo-form';

export const dynamic = 'force-dynamic';

/** US-527: um modelo de meta novo. */
export default async function NovoModeloMetaPage() {
  await requireNutri('/painel/metas/novo');
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <h1 className="font-titulo text-2xl font-semibold">{MSG_METAS.modelos.novoTitulo}</h1>
      <ModeloMetaForm acao={salvarModeloMetaAction.bind(null, null)} inicial={{ titulo: '', comoFazer: '', categoria: '', lembreteSugerido: '' }} />
    </main>
  );
}
