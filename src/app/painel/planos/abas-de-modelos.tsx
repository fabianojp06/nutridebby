import Link from 'next/link';

const ABAS = [
  ['biblioteca', '/painel/planos/biblioteca', 'Biblioteca NutriDeby'],
  ['meus', '/painel/planos/modelos', 'Meus modelos'],
] as const;

/** As abas de "Modelos de plano", só com a biblioteca aberta (quem chama confere). Atual: traço, negrito e aria-current. */
export function AbasDeModelos({ atual }: { atual: (typeof ABAS)[number][0] }) {
  return (
    <nav aria-label="Seções dos modelos de plano">
      <ul className="flex flex-wrap border-b border-borda">
        {ABAS.map(([id, href, rotulo]) => (
          <li key={id}>
            <Link
              href={href}
              aria-current={atual === id ? 'page' : undefined}
              className={`inline-flex min-h-11 items-center px-3 ${atual === id ? 'border-b-2 border-marca font-semibold' : 'text-suave hover:text-texto'}`}
            >
              {rotulo}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
