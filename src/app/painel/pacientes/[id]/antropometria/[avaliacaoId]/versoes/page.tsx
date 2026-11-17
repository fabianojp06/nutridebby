import Link from 'next/link';
import { notFound } from 'next/navigation';
import { avaliacaoDetalhada, versoesDaAvaliacao } from '@/modules/pacientes/antropometria';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { formatarData } from '@/modules/pacientes/datas';
import { carregarProntuario } from '../../../prontuario';

export const dynamic = 'force-dynamic';

const M = MSG_ANTROPO;
/** Os campos de texto livre: "antes" e "depois" em dois blocos, um abaixo do outro (spec §7). */
const TEXTO_LIVRE = new Set<string>([M.tituloObservacao]);

/** "17/11/2026 14:30" no fuso do consultório. */
function dataHora(d: Date, fuso: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/**
 * Plano 21 (US-337, RN-343): "Versões anteriores", da mais recente para a mais antiga — "Versão {n} · {data e hora} ·
 * {quem}", a justificativa e os campos que mudaram. Lê por `versoesDaAvaliacao` (auditada, `antropometria_versoes`) e o
 * título pela `avaliacaoDetalhada` (auditada: a comparação mostra os valores atuais da avaliação). Só a equipe vê.
 */
export default async function VersoesDaAvaliacaoPage({ params }: PageProps<'/painel/pacientes/[id]/antropometria/[avaliacaoId]/versoes'>) {
  const { id, avaliacaoId } = await params;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const r = await avaliacaoDetalhada(ctx, paciente.id, avaliacaoId);
  if (!r) notFound();
  const versoes = await versoesDaAvaliacao(ctx, paciente.id, avaliacaoId);
  if (!versoes) notFound();
  return (
    <section aria-labelledby="versoes-titulo" className="max-w-3xl space-y-4">
      <h2 id="versoes-titulo" tabIndex={-1} className="text-lg font-semibold">
        {M.tela.tituloVersoes(formatarData(r.avaliacao.data))}
      </h2>
      <p>
        <Link href={`/painel/pacientes/${paciente.id}/antropometria`} className="inline-flex min-h-11 items-center text-link underline">
          {M.voltar}
        </Link>
      </p>
      {versoes.length === 0 ? (
        <p>{M.semVersoes}</p>
      ) : (
        <ol className="space-y-4">
          {versoes.map((v) => (
            <li key={v.versao} className="space-y-2 rounded-2xl border border-borda bg-cartao p-4">
              <h3 className="font-semibold">{M.versaoLinha(v.versao, dataHora(v.alteradoEm, tenant.fuso), v.quem)}</h3>
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">{M.justificativa(v.justificativa)}</p>
              <ul className="space-y-1">
                {v.mudancas.map((m) =>
                  TEXTO_LIVRE.has(m.campo) ? (
                    <li key={m.campo} className="space-y-1">
                      <p className="font-medium">{m.campo}</p>
                      <div className="space-y-1 pl-3">
                        <p className="text-sm text-suave">{M.tela.antes}</p>
                        <p className="whitespace-pre-line [overflow-wrap:anywhere]">{m.antes}</p>
                        <p className="text-sm text-suave">{M.tela.depois}</p>
                        <p className="whitespace-pre-line [overflow-wrap:anywhere]">{m.depois}</p>
                      </div>
                    </li>
                  ) : (
                    <li key={m.campo} className="[overflow-wrap:anywhere]">
                      {M.mudanca(m.campo, m.antes, m.depois)}
                    </li>
                  ),
                )}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
