import Link from 'next/link';
import { CATALOGO, NOME_DO_RECURSO, RECURSO_PLANO_MINIMO, type Plano, type Recurso } from '@/modules/planos/catalogo';

/**
 * Recurso pago fora do plano do consultório: diz o que é, em que plano está e o caminho para o plano. Nada de erro, nada some.
 * `nivel` acompanha a página: 1 quando o convite ocupa a tela inteira (o título da página, com foco programático como as telas
 * vizinhas), 2 por padrão, 3 dentro de uma seção de h2.
 */
export function RecursoBloqueado({ recurso, planoAtual, nivel = 2 }: { recurso: Recurso; planoAtual: Plano | null; nivel?: 1 | 2 | 3 }) {
  const minimo = CATALOGO[RECURSO_PLANO_MINIMO[recurso]].nome;
  const id = `recurso-bloqueado-${recurso}`;
  const Titulo = nivel === 1 ? 'h1' : nivel === 3 ? 'h3' : 'h2';
  return (
    <section className="max-w-lg rounded-3xl border border-borda bg-cartao p-5" aria-labelledby={id}>
      <Titulo id={id} tabIndex={nivel === 1 ? -1 : undefined} className={nivel === 1 ? 'font-titulo text-2xl font-semibold' : 'text-base font-semibold'}>
        {NOME_DO_RECURSO[recurso]}
      </Titulo>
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
