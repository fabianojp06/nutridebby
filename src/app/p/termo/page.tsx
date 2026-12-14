import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requirePaciente, TERMO_PATH, voltaDoTermo } from '@/lib/paciente-session';
import { TERMO_PACIENTE_MUDOU, TERMO_PACIENTE_TITULO } from '@/modules/pacientes/termo-paciente';
import { TERMO_PACIENTE_PARAGRAFOS } from '@/modules/pacientes/termo-paciente-textos';
import { situacaoDoTermo } from '@/modules/portal/termo';
import { MSG_OPINIAO_PACIENTE, TELA_TERMO_PENDENTE } from '@/modules/site/constantes';
import { temOpiniao } from '@/modules/site/opinioes';
import { CARTAO } from '@/components/portal/estilos';
import { CabecalhoSair } from '@/components/portal/cabecalho-sair';
import { TermoForm } from './termo-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: TERMO_PACIENTE_TITULO };

/**
 * US-011 "Nova versão do termo": o termo mudou (ou é o primeiro acesso a este consultório) → novo aceite. Plano 28 (normas
 * I-2 da T7; LGPD, art. 8º, § 5º): com opinião dada, o link "Sua opinião" leva à visão mínima (retirar e apagar sem
 * aceitar antes); a falha da consulta só esconde o link.
 */
export default async function NovoTermo({ searchParams }: PageProps<'/p/termo'>) {
  const { data, tenant, ctx } = await requirePaciente(TERMO_PATH, { permitirTermoPendente: true });
  const { volta: pedida } = await searchParams;
  // S-1: o destino que levou ao termo (link da exportação, push) — só página do portal, sem o `?v=`
  const volta = voltaDoTermo(typeof pedida === 'string' ? pedida : null);
  // P08-06: quem já aceitou uma versão anterior volta ao termo sem aviso de por quê; o aviso diz que o termo mudou
  const { aceito, anterior: mudou } = await situacaoDoTermo(data.user.id, tenant.id);
  if (aceito) redirect(volta);
  const comOpiniao = await temOpiniao(ctx).catch(() => false);
  return (
    <>
      <CabecalhoSair />
      <main className="mx-auto w-full max-w-md flex-1 space-y-4 px-4 pb-4 pt-2">
        <section className={`${CARTAO} space-y-4`}>
          <h1 className="font-portal-titulo text-2xl font-extrabold">{TERMO_PACIENTE_TITULO}</h1>
          <p className="text-sm text-suave">{`Acompanhamento com ${tenant.nomeExibicao}`}</p>
          {mudou && (
            <p role="status" className="rounded-2xl border border-borda bg-fundo p-3 font-medium">
              {TERMO_PACIENTE_MUDOU}
            </p>
          )}
          {TERMO_PACIENTE_PARAGRAFOS.map((t) => (
            <p key={t}>{t}</p>
          ))}
          <TermoForm volta={volta} />
        </section>
        {comOpiniao && (
          <p>
            <Link href={TELA_TERMO_PENDENTE} className="inline-flex min-h-11 items-center font-semibold text-link underline">
              {MSG_OPINIAO_PACIENTE.linkNoTermo}
            </Link>
          </p>
        )}
      </main>
    </>
  );
}
