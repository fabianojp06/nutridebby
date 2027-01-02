import Link from 'next/link';
import { requirePaciente } from '@/lib/paciente-session';
import { MSG_AGENDA, MSG_SOLICITACOES, ROTULO_MODALIDADE } from '@/modules/agenda/constantes';
import { formatarQuando, quandoComFuso } from '@/modules/agenda/fuso';
import { consultasDoPaciente, type ConsultaDoPaciente } from '@/modules/portal/agenda';
import { BotaoLink } from '@/components/ui/botao';
import { CabecalhoDetalhe } from '@/components/portal/cabecalho-detalhe';
import { QuandoLocal } from '../../quando-local';
import { AvisoDaLista } from './aviso-da-lista';
import { DataDaConsulta, SituacaoDaConsulta } from './data-da-consulta';

export const dynamic = 'force-dynamic';

/** A volta de "Desistir do pedido": desistiu, ou o pedido já tinha sido respondido ou vencido (revisão da T8, I-1). */
const AVISOS: Record<string, string> = { 'pedido-cancelado': MSG_SOLICITACOES.portal.cancelado, 'pedido-mudou': MSG_SOLICITACOES.mudou };

export default async function Agenda({ searchParams }: PageProps<'/p/agenda'>) {
  const { ctx, tenant } = await requirePaciente('/p/agenda');
  // Plano 23 (US-408): a volta da desistência (lista fechada: outro valor não mostra nada)
  const ok = (await searchParams).ok;
  const aviso = typeof ok === 'string' && Object.hasOwn(AVISOS, ok) ? AVISOS[ok] : '';
  const { proximas, anteriores, podeAgendar } = await consultasDoPaciente(ctx, tenant, new Date());
  // a primeira das próximas vem em destaque: é a que o paciente procura ao abrir a tela
  const linha = (c: ConsultaDoPaciente, destaque: boolean) => (
    <li key={c.id}>
      <Link href={`/p/agenda/${c.id}`} className={`flex gap-3 rounded-2xl border bg-cartao p-3 hover:bg-linha ${destaque ? 'border-marca' : 'border-borda'}`}>
        <DataDaConsulta inicio={c.inicio} fuso={tenant.fuso} destaque={destaque} />
        <span className="min-w-0 space-y-1 wrap-break-word">
        <span className="block font-semibold">
        <QuandoLocal semFuso={formatarQuando(c.inicio, tenant.fuso)} comFuso={quandoComFuso(c.inicio, tenant.fuso)} fuso={tenant.fuso} /></span>{' '}
        <span className="block text-sm text-suave">{ROTULO_MODALIDADE[c.modalidade]}</span>{' '}
        {/* Plano 23 (I-03, AG-D43): a situação vem do módulo (SITUACAO_NO_PORTAL, Record<StatusConsulta, string>) */}
        <SituacaoDaConsulta c={c} />
        </span>
      </Link>
    </li>
  );
  return (
    <>
      <CabecalhoDetalhe titulo="Minhas consultas" voltar={{ href: '/p/jornada', secao: 'Jornada' }} />
      <main className="flex-1 space-y-4 px-4 pb-4 pt-2">
        <AvisoDaLista texto={aviso} />
        {podeAgendar ? (
          <p><BotaoLink href="/p/agenda/nova">Agendar consulta</BotaoLink></p>
        ) : (
          <p className="rounded-2xl border border-borda bg-cartao p-4">{MSG_AGENDA.limitePublico}</p> // T-1: no teto (RN-16) o botão levaria a uma recusa
        )}
        <section aria-labelledby="proximas" className="space-y-2">
          <h2 id="proximas" className="font-portal-titulo text-lg font-extrabold">Próximas</h2>
          {proximas.length ? <ul className="space-y-2">{proximas.map((c, i) => linha(c, i === 0))}</ul> : <p className="rounded-2xl border border-borda bg-cartao p-4 text-suave">Nenhuma consulta marcada.</p>}
        </section>
        {anteriores.length > 0 && (
          <section aria-labelledby="anteriores" className="space-y-2">
            <h2 id="anteriores" className="font-portal-titulo text-lg font-extrabold">Anteriores</h2>
            <ul className="space-y-2">{anteriores.map((c) => linha(c, false))}</ul>
          </section>
        )}
      </main>
    </>
  );
}
