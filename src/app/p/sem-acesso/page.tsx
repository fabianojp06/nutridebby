import type { Metadata } from 'next';
import { SEM_ACESSO_PATH } from '@/lib/paciente-session';
import { requireUser } from '@/lib/session';
import { CARTAO } from '@/components/portal/estilos';
import { CabecalhoSair } from '@/components/portal/cabecalho-sair';
import { EsquecerPlanoGuardado } from '../esquecer-plano';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Meu acompanhamento' };

/** RN-08: nenhum vínculo ativo (arquivado, bloqueado ou anonimizado em todos os consultórios). */
export default async function SemAcesso() {
  await requireUser(['paciente'], SEM_ACESSO_PATH);
  return (
    <>
      <CabecalhoSair />
      <main className="mx-auto w-full max-w-md flex-1 space-y-4 px-4 pb-4 pt-2">
        <EsquecerPlanoGuardado />
        <section className={`${CARTAO} space-y-3`}>
          <h1 className="font-portal-titulo text-2xl font-extrabold">Meu acompanhamento</h1>
          <p role="status">Seu acesso ao portal não está ativo. Fale com sua nutricionista.</p>
        </section>
      </main>
    </>
  );
}
