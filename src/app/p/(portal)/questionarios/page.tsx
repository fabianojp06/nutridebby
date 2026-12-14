import type { Metadata } from 'next';
import Link from 'next/link';
import { CabecalhoDetalhe } from '@/components/portal/cabecalho-detalhe';
import { BotaoLink } from '@/components/ui/botao';
import { requirePaciente } from '@/lib/paciente-session';
import { MSG_RESPOSTA as M } from '@/modules/questionarios/constantes';
import { dataEHora } from '@/modules/questionarios/envios';
import { meusQuestionarios } from '@/modules/questionarios/paciente';
import { quandoDoQuestionario } from './quando';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: M.meus };

/**
 * US-523 / RN-538 (QP-D41): "Meus questionários" — os abertos ("Responder agora") e os respondidos ("Ver respostas"). Só
 * id, datas e situação: o nome do modelo não aparece e nada é auditado aqui (RN-530); expirado e cancelado não aparecem.
 * Os links levam a telas que gravam a leitura (formulário e "Suas respostas"): sem prefetch.
 */
export default async function MeusQuestionarios() {
  const { ctx, tenant } = await requirePaciente('/p/questionarios');
  const lista = await meusQuestionarios(ctx);
  return (
    <>
      <CabecalhoDetalhe titulo={M.meus} voltar={{ href: '/p/jornada', secao: 'Jornada' }} />
      <main className="flex-1 space-y-4 px-4 pb-4 pt-2">
        {lista.length === 0 ? (
          <p className="rounded-2xl border border-borda bg-cartao p-4">{M.vazio}</p>
        ) : (
          <ul className="space-y-3">
            {lista.map((q) => (
              <li key={q.id} className="space-y-2 rounded-2xl border border-borda bg-cartao p-4">
                {q.situacao === 'enviado' ? (
                  <>
                    <p>{quandoDoQuestionario(q, tenant.fuso)}</p>
                    <BotaoLink href={`/p/questionarios/${q.id}`} prefetch={false}>{M.card.responder}</BotaoLink>
                  </>
                ) : (
                  <>
                    <p>{M.respondidoEm(q.respondidoEm ? dataEHora(q.respondidoEm, tenant.fuso).data : '')}</p>
                    <Link href={`/p/questionarios/${q.id}`} prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-link underline">{M.verRespostas}</Link>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
