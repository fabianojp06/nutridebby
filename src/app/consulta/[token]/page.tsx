import type { Metadata } from 'next';
import Link from 'next/link';
import { abrirLinkConsulta, horariosDoLink, MENSAGEM_DO_LINK } from '@/modules/agenda/acoes-link';
import { semanaDaJanela } from '@/modules/agenda/agendamento-paciente';
import { MSG_AGENDA, ROTULO_MODALIDADE } from '@/modules/agenda/constantes';
import { inicioDoDia, somarDias } from '@/modules/agenda/fuso';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { AcoesConsulta } from './acoes';
import { avisarAction, cancelarAction, confirmarAction, remarcarAction } from './actions';

export const dynamic = 'force-dynamic';
// O token está na URL: nunca mandá-lo como Referer (o next.config também manda o cabeçalho em /consulta/*)
export const metadata: Metadata = { title: 'Sua consulta', referrer: 'no-referrer', robots: { index: false, follow: false } };

const SITUACAO = { agendada: 'Agendada', confirmada: 'Presença confirmada', cancelada: MSG_AGENDA.consultaJaCancelada, realizada: 'Consulta realizada', faltou: 'Consulta encerrada' } as const;

function Aviso({ texto }: { texto: string }) {
  return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Sua consulta</h1>
      <p role="alert">{texto}</p>
    </main>
  );
}

/** D20 / US-033 / US-035: página do link assinado. O GET só lê (a pré-visualização do WhatsApp abre a URL). */
export default async function ConsultaPeloLink({ params, searchParams }: PageProps<'/consulta/[token]'>) {
  const { token } = await params;
  const sp = await searchParams;
  const e = await abrirLinkConsulta(token);
  if (e.estado !== 'ok') return <Aviso texto={MENSAGEM_DO_LINK[e.estado]} />;
  const { semana, primeira, ultima } = semanaDaJanela(sp.semana, hojeNoFuso(e.fuso));
  const horarios = e.podeAlterar ? await horariosDoLink(token, inicioDoDia(semana, e.fuso), inicioDoDia(somarDias(semana, 7), e.fuso)) : [];
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Sua consulta</h1>
      <p>{`Com ${e.nutri} · ${e.quando} · ${ROTULO_MODALIDADE[e.modalidade]}`}</p>
      {e.local && <p className="text-sm">{e.modalidade === 'online' ? `Link da chamada: ${e.local}` : `Endereço: ${e.local}`}</p>}
      <p role="status">{SITUACAO[e.status]}</p>
      {e.podeAlterar && (
        <nav aria-label="Semana" className="flex gap-3 text-sm">
          {semana > primeira && <Link href={`/consulta/${token}?semana=${somarDias(semana, -7)}`} className="underline">Semana anterior</Link>}
          <span>{`${formatarData(semana)} a ${formatarData(somarDias(semana, 6))}`}</span>
          {semana < ultima && <Link href={`/consulta/${token}?semana=${somarDias(semana, 7)}`} className="underline">Próxima semana</Link>}
        </nav>
      )}
      <AcoesConsulta
        // SUS-128: o `.bind` fica aqui (servidor), não no componente cliente — ver o comentário de `acoes` em acoes.tsx
        acoes={{ confirmar: confirmarAction.bind(null, token), cancelar: cancelarAction.bind(null, token), avisar: avisarAction.bind(null, token), remarcar: remarcarAction.bind(null, token) }}
        ativa={e.ativa}
        confirmada={e.confirmada}
        podeAlterar={e.podeAlterar}
        pedidoRemarcacao={e.pedidoRemarcacao}
        modalidade={e.modalidade}
        temOnline={e.temOnline}
        horarios={horarios}
      />
    </main>
  );
}
