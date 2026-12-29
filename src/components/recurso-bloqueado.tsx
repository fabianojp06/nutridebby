import Link from 'next/link';
import { CATALOGO, NOME_DO_RECURSO, RECURSO_PLANO_MINIMO, type Plano, type Recurso } from '@/modules/planos/catalogo';

/** Recurso pago fora do plano do consultório: diz o que é, em que plano está e o caminho para o plano. Nada de erro, nada some. */
export function RecursoBloqueado({ recurso, planoAtual }: { recurso: Recurso; planoAtual: Plano | null }) {
  const minimo = CATALOGO[RECURSO_PLANO_MINIMO[recurso]].nome;
  return (
    <section className="max-w-lg rounded-3xl border border-borda bg-cartao p-5" aria-labelledby="recurso-bloqueado">
      <h2 id="recurso-bloqueado" className="text-base font-semibold">
        {NOME_DO_RECURSO[recurso]}
      </h2>
      <p className="mt-2 text-sm">
        Este recurso faz parte do plano {minimo}.{planoAtual ? ` O plano do seu consultório é o ${CATALOGO[planoAtual].nome}.` : ''}
      </p>
      <p className="mt-3 text-sm">
        <Link href="/painel/configuracoes/plano" className="underline">
          Ver o plano do consultório
        </Link>
      </p>
    </section>
  );
}
