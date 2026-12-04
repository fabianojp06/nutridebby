'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MSG_SITE } from '@/modules/site/constantes';

const A = MSG_SITE.abas;

/**
 * Plano 28 (§4.1): as abas "Site profissional · Opiniões ({n})" em /painel/site e /painel/site/opinioes, no estilo das
 * seções do Financeiro (sublinhado e negrito na atual, não só cor; `aria-current="page"`). `{n}` = opiniões novas; sem
 * novas, só "Opiniões". A prévia não tem abas.
 */
export function AbasDoSite({ novas }: { novas: number }) {
  const caminho = usePathname() ?? '';
  const abas = [
    { href: '/painel/site', rotulo: A.site },
    { href: '/painel/site/opinioes', rotulo: novas > 0 ? A.opinioesComNovas(novas) : A.opinioes },
  ];
  return (
    <nav aria-label={A.rotulo} data-guia="site-abas">
      <ul className="flex flex-wrap border-b border-borda">
        {abas.map((a) => {
          const ativa = caminho === a.href;
          return (
            <li key={a.href}>
              <Link
                href={a.href}
                aria-current={ativa ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center whitespace-nowrap px-3 ${ativa ? 'border-b-2 border-marca font-semibold' : 'text-suave hover:text-texto'}`}
              >
                {a.rotulo}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
