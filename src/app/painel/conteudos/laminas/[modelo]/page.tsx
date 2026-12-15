import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { modeloPorId, MSG_LAMINA } from '@/modules/conteudo/lamina-modelos';
import { gerarLaminaAction } from '../actions';
import { FaixaDaMarca } from '../faixa-da-marca';
import { IconeDoModelo } from '../icone-modelo';
import { LaminaForm } from './lamina-form';

export const dynamic = 'force-dynamic';

/** Lâminas com a marca (PD-136): a edição do modelo escolhido. O modelo vem da URL (desconhecido → 404). */
export default async function EditarLamina({ params }: PageProps<'/painel/conteudos/laminas/[modelo]'>) {
  const { modelo: id } = await params;
  const { tenant } = await requireNutri(`/painel/conteudos/laminas/${id}`);
  const modelo = modeloPorId(id);
  if (!modelo) notFound();
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <Link href="/painel/conteudos/laminas" className="text-sm underline">
        Voltar aos modelos
      </Link>
      <div className="flex items-center gap-3">
        <span className="text-marca">
          <IconeDoModelo icone={modelo.icone} />
        </span>
        <h1 className="font-titulo text-2xl font-semibold">{modelo.nome}</h1>
      </div>
      <p className="max-w-3xl text-suave">{MSG_LAMINA.editarAjuda}</p>
      <FaixaDaMarca nome={tenant.nomeExibicao} nutricionista={tenant.nomeProfissional} crn={tenant.crn} cor={tenant.corPrimaria} temLogo={Boolean(tenant.logoPath)} />
      <LaminaForm modeloId={modelo.id} acao={gerarLaminaAction.bind(null, modelo.id)} />
    </main>
  );
}
