import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Botao } from '@/components/ui/botao';
import { MSG_ANTROPO, POSICOES_DE_FOTO } from '@/modules/pacientes/antropometria-constantes';
import { compararFotos } from '@/modules/pacientes/avaliacao-arquivos';
import { formatarData } from '@/modules/pacientes/datas';
import { carregarProntuario } from '../../prontuario';

export const dynamic = 'force-dynamic';

const M = MSG_ANTROPO;
const CAMPO = 'block min-h-11 w-full rounded-xl border border-campo bg-cartao px-3 text-texto';
const texto = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

/**
 * Plano 21 (US-339, RN-349, spec §7): "Comparar fotos" — duas avaliações do paciente com foto ("{dd/mm/aaaa} · {fase} ·
 * {método}") e uma posição (padrão: a primeira e a última com foto em "Frente"), num formulário GET. A mesma avaliação nos
 * dois → `duasDiferentes` em `role="alert"`, ligado ao segundo seletor. As duas fotos lado a lado a partir de 768 px (uma
 * sobre a outra abaixo disso), cada uma com a data e a fase. Só na tela: sem link para a imagem, sem `download`, sem
 * imprimir nem montagem; o contêiner com `print:hidden` e `naoImprime` só na impressão. `compararFotos` grava o `ler` só
 * quando mostra foto; id de avaliação de outro paciente → 404, sem `ler`.
 */
export default async function CompararFotosPage({ params, searchParams }: PageProps<'/painel/pacientes/[id]/evolucao/fotos'>) {
  const { id } = await params;
  const busca = await searchParams;
  const { ctx, paciente } = await carregarProntuario(id);
  const r = await compararFotos(ctx, paciente.id, { a: texto(busca.a), b: texto(busca.b), posicao: texto(busca.posicao) });
  if (!r) notFound();
  const lados = [r.a, r.b].filter((x) => x !== null);
  const posicaoMinuscula = M.posicoes[r.posicao].toLowerCase();
  return (
    <section aria-labelledby="comparar-titulo" className="max-w-5xl space-y-4">
      <h2 id="comparar-titulo" tabIndex={-1} className="text-lg font-semibold">
        {M.compararFotos}
      </h2>
      <p>
        <Link href={`/painel/pacientes/${paciente.id}/evolucao`} className="inline-flex min-h-11 items-center text-link underline">
          {M.arquivos.voltarParaEvolucao}
        </Link>
      </p>
      {r.opcoes.length === 0 ? (
        <p>{M.semFotosNaPosicao}</p>
      ) : (
        <form method="get" className="grid gap-3 sm:grid-cols-3 print:hidden">
          <div className="space-y-1">
            <label htmlFor="a" className="block font-medium">
              {M.primeiraAvaliacao}
            </label>
            <select id="a" name="a" defaultValue={r.escolhidas.a ?? undefined} className={CAMPO}>
              {r.opcoes.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="b" className="block font-medium">
              {M.segundaAvaliacao}
            </label>
            <select
              id="b"
              name="b"
              defaultValue={r.escolhidas.b ?? r.opcoes.at(-1)?.id}
              aria-invalid={r.erro ? true : undefined}
              aria-describedby={r.erro ? 'comparar-erro' : undefined}
              className={CAMPO}
            >
              {r.opcoes.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.rotulo}
                </option>
              ))}
            </select>
            {r.erro && (
              <p id="comparar-erro" role="alert" className="text-sm text-erro">
                {r.erro}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor="posicao" className="block font-medium">
              {M.posicaoLegenda}
            </label>
            <select id="posicao" name="posicao" defaultValue={r.posicao} className={CAMPO}>
              {POSICOES_DE_FOTO.map((p) => (
                <option key={p} value={p}>
                  {M.posicoes[p]}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <Botao type="submit">{M.comparar}</Botao>
          </div>
        </form>
      )}
      {r.opcoes.length > 0 && !r.erro && lados.length === 0 && <p>{M.semFotosNaPosicao}</p>}
      {lados.length > 0 && (
        <>
          <p className="print:hidden">{M.soNaTela}</p>
          <p className="hidden print:block">{M.naoImprime}</p>
          <div className="grid gap-4 md:grid-cols-2 print:hidden">
            {[r.a, r.b].map((lado, i) =>
              lado ? (
                <figure key={i} className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element -- URL assinada de 5 min (signFileUrl), fora do otimizador de imagens */}
                  <img src={lado.url} alt={M.arquivos.altFoto(posicaoMinuscula, formatarData(lado.data))} className="w-full rounded border border-borda" />
                  <figcaption className="text-sm">{M.arquivos.legendaFoto(formatarData(lado.data), M.fases[lado.fase])}</figcaption>
                </figure>
              ) : (
                <p key={i} className="text-sm text-suave">
                  {M.arquivos.semFotoNaPosicao}
                </p>
              ),
            )}
          </div>
          <p className="text-sm text-suave print:hidden">{M.expira}</p>
        </>
      )}
    </section>
  );
}
