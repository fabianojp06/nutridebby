import Link from 'next/link';
import { requireEquipe } from '@/lib/tenant-session';
import { faixaDaGrade, gradeDoMes, nomeDoMesDoAno, type Visao } from '@/modules/agenda/calendario';
import { MSG_VISOES as M } from '@/modules/agenda/constantes';
import { diaCurto, partesNoFuso } from '@/modules/agenda/fuso';
import { SELO_PRESENCA_A_REGISTRAR } from '@/modules/agenda/status';
import { abaDeSolicitacoes } from '@/modules/agenda/solicitacoes';
import { agendaDoPeriodo, hrefDaAgenda, lerFiltros } from '@/modules/agenda/visoes';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { AbasDaAgenda } from './abas';
import { FiltrosDaAgendaForm } from './filtros';
import { GradeDoMes } from './grade-mes';
import { GradeDaSemana } from './grade-semana';
import { ItemConsulta } from './item-consulta';
import { LegendaDaAgenda } from './legenda';

export const dynamic = 'force-dynamic';

const VISOES: Visao[] = ['dia', 'semana', 'mes', 'lista'];
const SETA = 'inline-flex size-11 items-center justify-center rounded-full text-texto hover:bg-linha';

const Seta = ({ d }: { d: string }) => (
  <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

/**
 * Plano 23 (US-404 a US-406, §4.1, §7): a agenda em Dia e Semana (grade de horas), Mês e Lista, com os filtros na URL
 * (formulário GET, sem JavaScript), a legenda e o link da impressão. Uma transação (`agendaDoPeriodo`), sem leitura
 * auditada (AG-D30). Todos os links passam por `hrefDaAgenda` (I-05).
 * Tela nova (31/12/2026, docs/superpowers/specs/2026-12-31-nutrideby-agenda-nova-design.md): uma barra só com o período, a
 * visão, o resumo e os filtros recolhidos; a legenda no fim.
 */
export default async function AgendaPage({ searchParams }: PageProps<'/painel/agenda'>) {
  const { ctx, tenant, papel } = await requireEquipe('/painel/agenda');
  const hoje = hojeNoFuso(tenant.fuso);
  const f = lerFiltros(await searchParams, hoje); // teto de datas da agenda: 9999-12-31 → hoje, nunca 500
  const a = await agendaDoPeriodo(ctx, tenant, f);
  const solicitacoes = await abaDeSolicitacoes(ctx, tenant); // T8 (AG-D72): a aba só com a chave ligada ou pedido pendente
  const p = a.periodo;
  const rotulo = f.visao === 'dia' ? diaCurto(p.de) : f.visao === 'mes' ? nomeDoMesDoAno(p.de) : `${formatarData(p.de)} a ${formatarData(p.ate)}`;
  const marcadores = { aniversarios: a.aniversarios, retornos: a.retornos };
  const agora = partesNoFuso(new Date(), tenant.fuso);
  // o resumo do período: o que está marcado (a cancelada não conta) e o que espera a equipe
  // na grade e no Mês, só o que começa nos dias mostrados (a da véspera que cruza a meia-noite não aparece neles)
  const doPeriodo = f.visao === 'lista' ? a.itens : a.itens.filter((c) => p.dias.includes(partesNoFuso(c.inicio, tenant.fuso).data));
  const marcadas = doPeriodo.filter((c) => c.status !== 'cancelada' && c.status !== 'solicitada').length;
  const presencas = doPeriodo.filter((c) => c.selos.includes(SELO_PRESENCA_A_REGISTRAR)).length;
  const pedidos = doPeriodo.filter((c) => c.status === 'solicitada').length;
  const resumo = [marcadas === 0 ? M.nenhuma : M.consultas(marcadas), ...(presencas ? [M.resumo.presencas(presencas)] : []), ...(pedidos ? [M.resumo.pedidos(pedidos)] : [])].join(' · ');
  const faixa = () => {
    const minutos = doPeriodo.map((c) => {
      const ini = partesNoFuso(c.inicio, tenant.fuso);
      const fim = partesNoFuso(c.fim, tenant.fuso);
      return { inicioMin: ini.minutos, fimMin: fim.data === ini.data ? fim.minutos : 0 }; // passa da meia-noite: até 24h
    });
    return faixaDaGrade(a.regras, p.dias, minutos, f.horas24);
  };
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-titulo text-2xl font-semibold">Agenda</h1>
        <Link data-guia="nova-consulta" href={`/painel/agenda/nova?data=${f.data}`} className="inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95">Nova consulta</Link>
      </div>
      <AbasDaAgenda atual="agenda" solicitacoes={solicitacoes} papel={papel} />
      <div data-guia="periodo-agenda" className="rounded-2xl border border-borda bg-cartao p-3 md:p-4">
        <nav aria-label="Período da agenda" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1">
            <Link href={hrefDaAgenda({ ...f, data: p.anterior })} className={SETA}><Seta d="m10 3-5 5 5 5" /><span className="sr-only">{`${M.anterior} (${M.vizinhos[f.visao].anterior})`}</span></Link>
            <Link href={hrefDaAgenda({ ...f, data: hoje })} className="inline-flex min-h-11 items-center rounded-full border border-campo px-4 text-texto hover:bg-linha">{M.hoje}</Link>
            <Link href={hrefDaAgenda({ ...f, data: p.proximo })} className={SETA}><Seta d="m6 3 5 5-5 5" /><span className="sr-only">{`${M.proximo} (${M.vizinhos[f.visao].proximo})`}</span></Link>
            <p className="px-2">
              <span className="block font-titulo text-lg font-semibold">{rotulo}</span>
              <span className="block text-sm text-suave first-letter:uppercase">{resumo}</span>
            </p>
          </div>
          <div className="inline-flex rounded-full border border-campo p-0.5">
            {VISOES.map((v) => (
              <Link key={v} href={hrefDaAgenda({ ...f, visao: v })} aria-current={v === f.visao ? 'page' : undefined} className={`inline-flex min-h-11 items-center rounded-full px-3 sm:px-4 ${v === f.visao ? 'bg-destaque font-semibold text-white' : 'text-texto hover:bg-linha'}`}>{M.visoes[v]}</Link>
            ))}
          </div>
        </nav>
        <FiltrosDaAgendaForm f={f} opcoes={a.opcoes} hoje={hoje} papel={papel} />
      </div>
      {f.visao === 'lista' ? (
        a.itens.length === 0 ? <p>{M.semConsultas}</p> : (
          <ul className="space-y-2">
            {a.itens.map((c) => <ItemConsulta key={c.id} c={c} fuso={tenant.fuso} dentroDeBloqueio={false} comData tipo={c.tipoConsulta} selos={c.selos} />)}
          </ul>
        )
      ) : f.visao === 'mes' ? (
        <GradeDoMes
          semanas={gradeDoMes(p.de)}
          mes={p.de.slice(0, 7)}
          caption={nomeDoMesDoAno(p.de)}
          hoje={hoje}
          fuso={tenant.fuso}
          itens={a.itens}
          marcadores={marcadores}
          hrefDoDia={(d) => hrefDaAgenda({ ...f, visao: 'dia', data: d })}
        />
      ) : (
        <GradeDaSemana
          dias={p.dias}
          hoje={hoje}
          agoraMin={p.dias.includes(agora.data) ? agora.minutos : null}
          fuso={tenant.fuso}
          faixa={faixa()}
          caption={f.visao === 'dia' ? `Agenda de ${diaCurto(p.de)}` : `Agenda de ${rotulo}`}
          itens={a.itens}
          bloqueios={a.bloqueios}
          marcadores={marcadores}
          hrefDoDia={(d) => hrefDaAgenda({ ...f, visao: 'dia', data: d })}
        />
      )}
      <LegendaDaAgenda />
    </main>
  );
}
