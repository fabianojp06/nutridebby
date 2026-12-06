import Link from 'next/link';
import { MSG_TAREFAS } from '@/modules/tarefas/constantes';
import { hrefDaLista, type ParametrosDaLista } from './url';

const P = MSG_TAREFAS.paginacao;
const LINK = 'inline-flex min-h-11 items-center px-2 text-link underline';

/**
 * §4.1 (50 por página): "Anterior" e "Próxima" são links, ausentes na primeira e na última página; "Página {n} de {total}"
 * leva o `aria-current="page"`. Com uma página só, nada.
 */
export function Paginacao({ pagina, totalPaginas, parametros }: { pagina: number; totalPaginas: number; parametros: Omit<ParametrosDaLista, 'pagina'> }) {
  if (totalPaginas <= 1) return null;
  return (
    <nav aria-label={P.rotulo}>
      <ul className="flex flex-wrap items-center gap-3">
        {pagina > 1 && (
          <li>
            <Link href={hrefDaLista({ ...parametros, pagina: pagina - 1 })} className={LINK}>
              {P.anterior}
            </Link>
          </li>
        )}
        <li>
          <span aria-current="page" className="font-semibold">
            {P.pagina(pagina, totalPaginas)}
          </span>
        </li>
        {pagina < totalPaginas && (
          <li>
            <Link href={hrefDaLista({ ...parametros, pagina: pagina + 1 })} className={LINK}>
              {P.proxima}
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}
