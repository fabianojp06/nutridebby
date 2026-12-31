import { notFound } from 'next/navigation';
import { filtroDaUrl, queryDoFiltro } from '@/components/biblioteca/filtros';
import { PreviaDoPlano } from '@/components/biblioteca/previa';
import { requireNutri } from '@/lib/tenant-session';
import { buscarNaBiblioteca, previaDaBiblioteca } from '@/modules/biblioteca/consulta';
import { copiarParaModelosAction } from '../actions';
import { CopiarParaModelos } from '../copiar';

export const dynamic = 'force-dynamic';

const BASE = '/painel/planos/biblioteca';

export default async function PreviaPage({ params, searchParams }: PageProps<'/painel/planos/biblioteca/[codigo]'>) {
  const { codigo } = await params;
  await requireNutri(`${BASE}/${codigo}`);
  const previa = await previaDaBiblioteca(codigo); // retirado ou inexistente → null (vale também sem plano no ar)
  if (!previa) notFound();
  // só o filtro validado volta para a lista, sempre na rota fixa
  const energias = (await buscarNaBiblioteca({})).map((p) => p.energiaKcal);
  const volta = BASE + queryDoFiltro(filtroDaUrl(await searchParams, energias));
  return (
    <main className="mx-auto w-full max-w-[1360px] p-4 md:p-6">
      <PreviaDoPlano previa={previa} voltarHref={volta} acoes={<CopiarParaModelos acao={copiarParaModelosAction.bind(null, previa.codigo)} />} />
    </main>
  );
}
