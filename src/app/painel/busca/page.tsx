import type { Metadata } from 'next';
import Link from 'next/link';
import { requireEquipe } from '@/lib/tenant-session';
import { textoDaBusca } from '@/lib/texto-da-requisicao';
import { buscar, normalizarTermo } from '@/modules/busca/busca';
import { MSG_BUSCA } from '@/modules/busca/textos';

export const dynamic = 'force-dynamic';

/** `<title>` fixo, sem o termo: ele pode ser nome de paciente (RN-595, regra 3: nada de dado pessoal fora da tela). */
export function generateMetadata(): Metadata {
  return { title: MSG_BUSCA.tituloDaPagina };
}

const GRUPOS = ['pacientes', 'telas', 'conteudos', 'modelos'] as const;

/**
 * Plano 28 (T3, RN-595, US-572): a página de resultados — até 20 por grupo, "Ver todos na lista de pacientes", e "Digite pelo
 * menos 2 letras." para o termo curto. A busca não grava leitura no Histórico de acessos (RN-593).
 */
export default async function BuscaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const { ctx, financeiro } = await requireEquipe('/painel/busca');
  const q = textoDaBusca(sp, 'q');
  const termo = normalizarTermo(q);
  const r = termo ? await buscar(ctx, termo, { limite: 20, financeiro }) : null;
  const total = r ? GRUPOS.reduce((n, g) => n + r[g].length, 0) : 0;
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
      <h1 className="font-titulo text-2xl font-semibold">{termo ? MSG_BUSCA.titulo(termo) : MSG_BUSCA.rotulo}</h1>
      {!termo && <p role="status" className="text-suave">{MSG_BUSCA.termoCurto}</p>}
      {termo && total === 0 && <p role="status" className="text-suave">{MSG_BUSCA.nada(termo)}</p>}
      {r &&
        GRUPOS.filter((g) => r[g].length).map((g) => (
          <section key={g} aria-labelledby={`resultados-${g}`} className="space-y-2">
            <h2 id={`resultados-${g}`} className="font-titulo text-lg font-semibold">{MSG_BUSCA.grupos[g]}</h2>
            <ul className="divide-y divide-linha">
              {r[g].map((i) => (
                <li key={`${i.href}-${i.rotulo}`}>
                  <Link href={i.href} className="flex min-h-11 flex-col justify-center py-1 hover:underline">
                    <span className="font-medium">{i.rotulo}</span>
                    <span className="text-sm text-suave">{i.detalhe}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {g === 'pacientes' && (
              <p>
                <Link href={`/painel/pacientes?aba=todos&busca=${encodeURIComponent(termo!)}`} className="inline-flex min-h-11 items-center underline">{MSG_BUSCA.verTodosPacientes}</Link>
              </p>
            )}
          </section>
        ))}
    </main>
  );
}
