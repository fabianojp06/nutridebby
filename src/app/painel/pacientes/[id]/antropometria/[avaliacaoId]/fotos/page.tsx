import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { fotosDaAvaliacao } from '@/modules/pacientes/avaliacao-arquivos';
import { formatarData } from '@/modules/pacientes/datas';
import { carregarProntuario } from '../../../prontuario';

export const dynamic = 'force-dynamic';

const M = MSG_ANTROPO;

/**
 * Plano 21 (US-338 "Ver fotos", RN-349, spec §7): as fotos da avaliação por posição, com a URL de `signFileUrl` (5 minutos),
 * lidas por `fotosDaAvaliacao` (um `ler` de `antropometria_arquivos` por abertura; outro paciente ou id fora do formato →
 * 404, sem `ler`). Só na tela: nenhum `<a href>` para a imagem, nenhum `download`, nenhum botão de imprimir; o contêiner
 * das imagens tem `print:hidden` e só a impressão mostra `naoImprime`; `soNaTela` acima e `expira` no rodapé. A página é
 * dinâmica (o Next responde com `Cache-Control: no-store`).
 */
export default async function FotosDaAvaliacaoPage({ params }: PageProps<'/painel/pacientes/[id]/antropometria/[avaliacaoId]/fotos'>) {
  const { id, avaliacaoId } = await params;
  const { ctx, paciente } = await carregarProntuario(id);
  const r = await fotosDaAvaliacao(ctx, paciente.id, avaliacaoId);
  if (!r) notFound();
  const data = formatarData(r.data);
  return (
    <section aria-labelledby="fotos-titulo" className="max-w-5xl space-y-4">
      <h2 id="fotos-titulo" tabIndex={-1} className="text-lg font-semibold">
        {M.arquivos.tituloFotos(data)}
      </h2>
      <p>
        <Link href={`/painel/pacientes/${paciente.id}/antropometria/${avaliacaoId}`} className="inline-flex min-h-11 items-center text-link underline">
          {M.arquivos.voltarParaAvaliacao}
        </Link>
      </p>
      {r.fotos.length === 0 ? (
        <p>{M.arquivos.semFotos}</p>
      ) : (
        <>
          <p className="print:hidden">{M.soNaTela}</p>
          <p className="hidden print:block">{M.naoImprime}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 print:hidden">
            {r.fotos.map((f) => (
              <figure key={f.posicao} className="space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- URL assinada de 5 min (signFileUrl), fora do otimizador de imagens */}
                <img src={f.url} alt={M.arquivos.altFoto(M.posicoes[f.posicao].toLowerCase(), data)} className="w-full rounded border border-borda" />
                <figcaption className="text-sm">{M.posicoes[f.posicao]}</figcaption>
              </figure>
            ))}
          </div>
          <p className="text-sm text-suave print:hidden">{M.expira}</p>
        </>
      )}
    </section>
  );
}
