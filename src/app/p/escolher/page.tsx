import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ESCOLHER_PATH, SEM_ACESSO_PATH } from '@/lib/paciente-session';
import { requireUser } from '@/lib/session';
import { SUSPENDED_PATH } from '@/lib/session-rules';
import { vinculosDaConta } from '@/modules/portal/vinculos';
import { Botao } from '@/components/ui/botao';
import { CARTAO } from '@/components/portal/estilos';
import { FocarTitulo } from '@/components/portal/focar-titulo';
import { CabecalhoSair } from '@/components/portal/cabecalho-sair';
import { EsquecerPlanoGuardado } from '../esquecer-plano';
import { escolherAction } from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Escolher nutricionista' };

/**
 * D3: conta com mais de um vínculo ativo escolhe com qual nutricionista entrar (fica num cookie por 30 dias). RN-15:
 * consultório suspenso aparece sem botão, com "Conta temporariamente indisponível"; com todos suspensos, /indisponivel.
 */
export default async function EscolherNutri({ searchParams }: PageProps<'/p/escolher'>) {
  const { user } = await requireUser(['paciente'], ESCOLHER_PATH);
  const vinculos = await vinculosDaConta(user.id);
  if (!vinculos.length) redirect(SEM_ACESSO_PATH);
  if (!vinculos.some((v) => v.tenantStatus === 'ativa')) redirect(SUSPENDED_PATH);
  const { volta } = await searchParams;
  return (
    <>
      <CabecalhoSair />
      <main className="mx-auto w-full max-w-md flex-1 space-y-4 px-4 pb-4 pt-2">
        {/* S-6 (RN-15): a cópia offline pode ser do consultório suspenso — sai já aqui, não só depois da escolha; a do
            consultório ativo fica (achado 4 do /code-review: só sai a de quem não está entre os escolhíveis) */}
        <EsquecerPlanoGuardado manter={vinculos.filter((v) => v.tenantStatus === 'ativa').map((v) => v.patientId)} />
        <FocarTitulo />
        <section aria-labelledby="titulo-da-tela" className={`${CARTAO} space-y-4`}>
          <h1 id="titulo-da-tela" tabIndex={-1} className="font-portal-titulo text-2xl font-extrabold">
            Com qual nutricionista você quer entrar?
          </h1>
          <ul className="space-y-3">
          {vinculos.map((v) => (
            <li key={v.tenantId}>
              {v.tenantStatus === 'ativa' ? (
                <form action={escolherAction.bind(null, v.tenantId, typeof volta === 'string' ? volta : '/p/inicio')}>
                  <Botao variante="secundario" className="w-full justify-start py-3 text-left">{v.nomeNutri}</Botao>
                </form>
              ) : (
                <div className="min-h-11 w-full rounded-2xl border border-borda bg-linha px-4 py-3 text-suave">
                  <p>{v.nomeNutri}</p>
                  <p className="text-sm">Conta temporariamente indisponível</p>
                </div>
              )}
            </li>
          ))}
          </ul>
        </section>
      </main>
    </>
  );
}
