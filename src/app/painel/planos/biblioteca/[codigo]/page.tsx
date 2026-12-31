import { notFound } from 'next/navigation';
import { PreviaDoPlano } from '@/components/biblioteca/previa';
import { requireNutri } from '@/lib/tenant-session';
import { previaDaBiblioteca } from '@/modules/biblioteca/consulta';
import { copiarParaModelosAction } from '../actions';
import { CopiarParaModelos } from '../copiar';

export const dynamic = 'force-dynamic';

export default async function PreviaPage({ params }: PageProps<'/painel/planos/biblioteca/[codigo]'>) {
  const { codigo } = await params;
  await requireNutri(`/painel/planos/biblioteca/${codigo}`);
  const previa = await previaDaBiblioteca(codigo); // retirado ou inexistente → null (vale também sem plano no ar)
  if (!previa) notFound();
  return (
    <main className="mx-auto w-full max-w-[1360px] p-4 md:p-6">
      <PreviaDoPlano previa={previa} voltarHref="/painel/planos/biblioteca" acoes={<CopiarParaModelos acao={copiarParaModelosAction.bind(null, previa.codigo)} />} />
    </main>
  );
}
