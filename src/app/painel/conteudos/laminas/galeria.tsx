import Link from 'next/link';
import { MODELOS_DE_LAMINA, MSG_LAMINA, RESSALVA_LAMINA } from '@/modules/conteudo/lamina-modelos';
import { IconeDoModelo } from './icone-modelo';

/** A galeria dos modelos de lâmina (pura: testada com renderToStaticMarkup). Cada cartão é um link para a edição. */
export function Galeria() {
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <Link href="/painel/conteudos" className="text-sm underline">
        Voltar aos conteúdos
      </Link>
      <h1 className="font-titulo text-2xl font-semibold">{MSG_LAMINA.galeria}</h1>
      <p className="max-w-3xl text-suave">{MSG_LAMINA.galeriaAjuda}</p>
      <p className="max-w-3xl text-sm text-suave">{`${MSG_LAMINA.marcaAjuda} Toda lâmina sai com a ressalva: "${RESSALVA_LAMINA}"`}</p>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Modelos de lâmina">
        {MODELOS_DE_LAMINA.map((m) => (
          <li key={m.id}>
            <Link href={`/painel/conteudos/laminas/${m.id}`} className="flex h-full min-h-11 gap-4 rounded-2xl border border-borda bg-cartao p-4 text-texto hover:bg-linha">
              <span className="shrink-0 text-marca">
                <IconeDoModelo icone={m.icone} />
              </span>
              <span className="space-y-1">
                <span className="block font-semibold">{m.nome}</span>
                <span className="block text-sm text-suave">{m.descricao}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
