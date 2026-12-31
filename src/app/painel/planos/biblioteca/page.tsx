import { notFound } from 'next/navigation';
import { FiltrosBiblioteca, filtroDaUrl, queryDoFiltro } from '@/components/biblioteca/filtros';
import { contagemDePlanos, ListaBiblioteca } from '@/components/biblioteca/lista';
import { requireNutri } from '@/lib/tenant-session';
import { buscarNaBiblioteca } from '@/modules/biblioteca/consulta';
import { AbasDeModelos } from '../abas-de-modelos';

export const dynamic = 'force-dynamic';

const BASE = '/painel/planos/biblioteca';

/** A biblioteca de planos prontos, na tela "Modelos de plano". Sem nenhum plano no ar, a rota não existe. */
export default async function BibliotecaPage({ searchParams }: PageProps<'/painel/planos/biblioteca'>) {
  await requireNutri(BASE); // a consulta não leva contexto: a porta é a sessão da nutricionista
  const todos = await buscarNaBiblioteca({});
  if (!todos.length) notFound();
  const energias = [...new Set(todos.map((p) => p.energiaKcal))].sort((a, b) => a - b);
  const filtro = filtroDaUrl(await searchParams, energias);
  const planos = Object.keys(filtro).length ? await buscarNaBiblioteca(filtro) : todos;
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <h1 className="font-titulo text-2xl font-semibold">Modelos de plano</h1>
      <AbasDeModelos atual="biblioteca" />
      <FiltrosBiblioteca base={BASE} filtro={filtro} planos={todos} />
      {/* sempre montada: o leitor de tela ouve a quantidade quando a lista muda sem carregar a página */}
      <p role="status" className="sr-only">{contagemDePlanos(planos.length)}</p>
      <ListaBiblioteca planos={planos} base={BASE} query={queryDoFiltro(filtro)} anunciarVazio={false} />
    </main>
  );
}
