import Link from 'next/link';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_NOTAS } from '@/modules/tarefas/constantes';
import { NotaForm } from '../nota-form';

export const dynamic = 'force-dynamic';

const M = MSG_NOTAS;

/** US-602 (§4.1, §7): "Nova nota" — o formulário em página, com o aviso no topo. Deu certo → a lista com "Nota criada.". */
export default async function NovaNotaPage() {
  await requireNutri('/painel/tarefas/notas/nova');
  return (
    <>
      <h1 id="titulo-nota" tabIndex={-1} className="font-titulo text-2xl font-semibold">
        {M.nova}
      </h1>
      <NotaForm inicial={{ titulo: '', texto: '' }} />
      <Link href="/painel/tarefas/notas" className="inline-flex min-h-11 items-center text-link underline">
        {M.voltar}
      </Link>
    </>
  );
}
