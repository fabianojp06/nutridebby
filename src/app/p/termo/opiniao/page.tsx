import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CabecalhoSair } from '@/components/portal/cabecalho-sair';
import { requirePaciente, TERMO_PATH } from '@/lib/paciente-session';
import { situacaoDoTermo } from '@/modules/portal/termo';
import { MSG_DO_RETORNO, MSG_OPINIAO_PACIENTE as MSG, TELA_DA_OPINIAO, TELA_TERMO_PENDENTE } from '@/modules/site/constantes';
import { minhaOpiniao } from '@/modules/site/opinioes';
import { CartaoDaOpiniao, retornoDaBusca } from '../../(portal)/opiniao/cartao';
import { AcaoDaOpiniao, RetornoNaTela } from '../../(portal)/opiniao/opiniao-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: MSG.titulo };

/** Só os retornos destas duas ações. */
const RETORNOS_DA_VISAO_MINIMA = ['retirada', 'apagada'] as const;

/**
 * Plano 28, normas I-2 da T7 (LGPD, art. 8º, § 5º: a revogação por procedimento gratuito e facilitado): a visão mínima da
 * opinião com o termo do app pendente — fora do layout do portal (que leva ao termo), como `/p/termo`. Mostra só a
 * opinião, "Retirar autorização de publicar" e "Apagar minha opinião"; não deixa enviar nem alterar (as ações de enviar e
 * alterar exigem o termo aceito). Com o termo aceito, volta a `/p/opiniao`; sem opinião (e sem o retorno de uma ação
 * desta tela), a `/p/termo`. A leitura é `minhaOpiniao` (com `auditRead`).
 * Só esta página e as ações de retirar e apagar usam `permitirTermoPendente` fora de `/p/termo` (guarda em
 * `src/app/p/termo-pendente.test.ts`).
 */
export default async function OpiniaoComTermoPendente({ searchParams }: PageProps<'/p/termo/opiniao'>) {
  const { ctx, data, tenant } = await requirePaciente(TELA_TERMO_PENDENTE, { permitirTermoPendente: true });
  const { aceito } = await situacaoDoTermo(data.user.id, tenant.id);
  if (aceito) redirect(TELA_DA_OPINIAO);
  const [dados, busca] = await Promise.all([minhaOpiniao(ctx), searchParams]);
  const retorno = retornoDaBusca(busca, RETORNOS_DA_VISAO_MINIMA, MSG_DO_RETORNO);
  const o = dados.opiniao;
  // re-revisão da T7 (M-b): sem opinião (URL digitada, apagada em outra aba), o termo; o retorno do "Apagar" fica aqui
  if (!o && !retorno.texto) redirect(TERMO_PATH);
  return (
    <>
      <CabecalhoSair />
      <main className="mx-auto w-full max-w-md flex-1 space-y-4 px-4 pb-4 pt-2">
        <h1 className="font-portal-titulo text-2xl font-extrabold">{MSG.titulo}</h1>
        <RetornoNaTela texto={retorno.texto} marca={retorno.marca} />
        {o && (
          <>
            <p>{MSG.termoPendente}</p>
            <CartaoDaOpiniao opiniao={o} noSite={dados.noSite} fuso={tenant.fuso} />
            {o.autorizacaoVersao && <AcaoDaOpiniao tipo="retirar" falhou={MSG.falhouRetirar} tela={TELA_TERMO_PENDENTE} />}
            <AcaoDaOpiniao tipo="apagar" falhou={MSG.falhouApagar} tela={TELA_TERMO_PENDENTE} />
          </>
        )}
        <p>
          <Link href={TERMO_PATH} className="inline-flex min-h-11 items-center font-semibold text-link underline">
            {MSG.voltarAoTermo}
          </Link>
        </p>
      </main>
    </>
  );
}
