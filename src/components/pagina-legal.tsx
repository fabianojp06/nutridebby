import Link from 'next/link';
import { formatarData } from '@/modules/pacientes/datas';
import type { PaginaLegal } from '@/modules/plataforma/textos-publicos';

/**
 * A página pública de um texto legal (`/privacidade`, `/termos`): h1 com o título, a introdução e uma seção (h2) por
 * assunto. Texto puro, sem HTML vindo de fora; `wrap-break-word` para as URLs e o e-mail longos não fazerem a página
 * rolar na horizontal no celular. Server Component, sem login (o `proxy.ts` só protege os prefixos de `PROTECTED`).
 */
export function PaginaLegalView({ pagina, relacionados }: { pagina: PaginaLegal; relacionados: readonly { href: string; rotulo: string }[] }) {
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-6">
      <header className="space-y-3 wrap-break-word">
        <h1 className="text-2xl font-semibold">{pagina.titulo}</h1>
        <p className="text-sm text-suave">{`Versão ${pagina.versao}, de ${formatarData(pagina.data)}`}</p>
        {pagina.introducao.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </header>
      {pagina.secoes.map((s, i) => (
        <section key={s.titulo} aria-labelledby={`secao-${i}`} className="space-y-3 wrap-break-word">
          <h2 id={`secao-${i}`} className="text-lg font-semibold">
            {s.titulo}
          </h2>
          {s.paragrafos.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </section>
      ))}
      <nav aria-label="Outros textos" className="border-t border-borda pt-4">
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          {relacionados.map((r) => (
            <li key={r.href}>
              <Link href={r.href} className="inline-flex min-h-11 items-center text-link underline">
                {r.rotulo}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </main>
  );
}
