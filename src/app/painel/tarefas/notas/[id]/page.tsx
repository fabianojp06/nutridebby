import Link from 'next/link';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_NOTAS } from '@/modules/tarefas/constantes';
import { abrirNota } from '@/modules/tarefas/notas';
import { ExcluirNota } from '../excluir-nota';
import { NotaForm } from '../nota-form';
import { textoDaAtualizacao } from '../url';

export const dynamic = 'force-dynamic';

const M = MSG_NOTAS;
const ID_DO_TITULO = 'titulo-nota';
const VOLTAR = 'inline-flex min-h-11 items-center text-link underline';

/**
 * US-602 (§7, RN-610, TN-D58): a tela da nota — "Atualizada em …", o formulário (título e texto completo, com o aviso no
 * topo), "Salvar nota" e "Excluir nota". Sem "Fixar" (só no cartão da lista). Nota de outro consultório, inexistente ou id
 * inválido: "Nota não encontrada." com o link, na própria página. Sem região de `?ok=`: toda action das notas volta à lista.
 */
export default async function NotaPage({ params }: PageProps<'/painel/tarefas/notas/[id]'>) {
  const { ctx, tenant } = await requireNutri('/painel/tarefas/notas');
  const { id } = await params;
  const n = await abrirNota(ctx, id);
  const titulo = (
    <h1 id={ID_DO_TITULO} tabIndex={-1} className="font-titulo text-2xl font-semibold">
      {M.tituloNota}
    </h1>
  );
  const voltar = (
    <Link href="/painel/tarefas/notas" className={VOLTAR}>
      {M.voltar}
    </Link>
  );
  if (!n) {
    return (
      <>
        {titulo}
        <p>{M.naoEncontrada}</p>
        {voltar}
      </>
    );
  }
  return (
    <>
      {titulo}
      <p className="text-sm text-suave">{textoDaAtualizacao(n.atualizadaEm, tenant.fuso)}</p>
      <NotaForm id={n.id} inicial={{ titulo: n.titulo, texto: n.texto }} />
      <ExcluirNota id={n.id} idDoTitulo={ID_DO_TITULO} />
      {voltar}
    </>
  );
}
