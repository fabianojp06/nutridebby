import { notFound } from 'next/navigation';
import { requirePaciente } from '@/lib/paciente-session';
import { MSG_AGENDA, ROTULO_MODALIDADE } from '@/modules/agenda/constantes';
import { formatarQuando, quandoComFuso, somarDias } from '@/modules/agenda/fuso';
import { localInicial } from '@/modules/agenda/horarios';
import { idValido } from '@/modules/pacientes/base';
import { formatarData } from '@/modules/pacientes/datas';
import { consultaDoPaciente, horariosDaSemana } from '@/modules/portal/agenda';
import { classeDoBotao } from '@/components/ui/botao';
import { CabecalhoDetalhe } from '@/components/portal/cabecalho-detalhe';
import { QuandoLocal } from '../../../quando-local';
import { AcoesConsulta, DesistirDoPedido } from '../acoes-consulta';
import { avisarAction, cancelarAction, confirmarAction, desistirAction, remarcarAction } from '../actions';
import { AgendarForm } from '../agendar-form';
import { DataDaConsulta, SituacaoDaConsulta } from '../data-da-consulta';

export const dynamic = 'force-dynamic';

export default async function ConsultaDoPortal({ params, searchParams }: PageProps<'/p/agenda/[id]'>) {
  const { id } = await params;
  const { ctx, tenant } = await requirePaciente(`/p/agenda/${id}`);
  if (!idValido(id)) notFound();
  const agora = new Date();
  const c = await consultaDoPaciente(ctx, tenant, id, agora);
  if (!c) notFound();
  const sp = await searchParams;
  const ativa = c.status === 'agendada' || c.status === 'confirmada';
  const s = ativa && c.podeAlterar ? await horariosDaSemana(tenant, agora, sp.semana, c.id) : null;
  // US-033: a remarcação traz para a consulta nova (`remarcarAction`); a confirmação vem pela URL, como no painel
  const remarcada = sp.ok === 'remarcada' && ativa ? MSG_AGENDA.remarcada(quandoComFuso(c.inicio, tenant.fuso)) : null;
  // Plano 23 (RN-407): o endereço do local (pela projeção); a consulta antiga, presencial, o do Perfil, como antes
  const endereco = c.local ? c.local.endereco : c.modalidade === 'presencial' ? tenant.enderecoConsultorio : null;
  return (
    <>
      <CabecalhoDetalhe titulo="Sua consulta" voltar={{ href: '/p/agenda', secao: 'Minhas consultas' }} />
      <main className="flex-1 space-y-4 px-4 pb-4 pt-2">
        {remarcada && <p role="status" className="rounded-2xl border border-ok bg-ok-fundo p-3">{remarcada}</p>}
        <div className="flex gap-3 rounded-2xl border border-borda bg-cartao p-4">
          <DataDaConsulta inicio={c.inicio} fuso={tenant.fuso} destaque={ativa} />
          <div className="min-w-0 space-y-1 wrap-break-word">
          <p className="font-semibold">
            <QuandoLocal semFuso={formatarQuando(c.inicio, tenant.fuso)} comFuso={quandoComFuso(c.inicio, tenant.fuso)} fuso={tenant.fuso} />
          </p>
          <p>{[ROTULO_MODALIDADE[c.modalidade], ...(c.local?.nome ? [c.local.nome] : [])].join(' · ')}</p>
          {endereco && <p className="text-sm text-suave">{`Endereço: ${endereco}`}</p>}
          {ativa && <p><SituacaoDaConsulta c={c} /></p>}
          </div>
        </div>
        {ativa && c.modalidade === 'online' && c.linkOnline && (
          <p>
            <a href={c.linkOnline} className={classeDoBotao('secundario')} rel="noreferrer">Link da chamada</a>
          </p>
        )}
        {ativa ? (
          <AcoesConsulta
            // SUS-128: o `.bind` fica aqui (servidor), não no componente cliente
            acoes={{ confirmar: confirmarAction.bind(null, c.id), cancelar: cancelarAction.bind(null, c.id), avisar: avisarAction.bind(null, c.id) }}
            confirmada={c.status === 'confirmada'}
            podeAlterar={c.podeAlterar}
            pedidoRemarcacao={c.pedidoRemarcacao}
          />
        ) : (
          // Plano 23 (AG-D43, AG-D44): o pedido mostra a situação dele ("Aguardando…", "Não confirmado", "Pedido cancelado");
          // o que ainda aguarda, no prazo, tem "Desistir do pedido" (US-408, T8)
          <>
            <p className="rounded-2xl border border-borda bg-cartao p-4">{c.pedido ? c.situacao : c.status === 'cancelada' ? 'Esta consulta foi cancelada.' : 'Consulta encerrada'}</p>
            {c.podeDesistir && <DesistirDoPedido acao={desistirAction.bind(null, c.id)} />}
          </>
        )}
        {s && (
          <section aria-labelledby="remarcar" className="space-y-3">
            <h2 id="remarcar" className="font-portal-titulo text-lg font-extrabold">Remarcar</h2>
            {/* Plano 23 (US-403): abre com o local da consulta (ou o `?local=` da troca de semana); pode trocar por outro */}
            <AgendarForm
              acao={remarcarAction.bind(null, c.id)}
              horarios={s.horarios}
              locais={s.locais}
              localInicial={localInicial(s.locais, s.horarios, typeof sp.local === 'string' ? sp.local : c.localId)}
              rotulo="Remarcar para este horário"
              semana={{
                base: `/p/agenda/${c.id}`,
                rotulo: `${formatarData(s.semana)} a ${formatarData(somarDias(s.semana, 6))}`,
                anterior: s.semana > s.primeira ? somarDias(s.semana, -7) : null,
                proxima: s.semana < s.ultima ? somarDias(s.semana, 7) : null,
              }}
            />
          </section>
        )}
      </main>
    </>
  );
}
