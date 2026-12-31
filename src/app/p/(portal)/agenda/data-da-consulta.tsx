import { diaCurto, partesNoFuso } from '@/modules/agenda/fuso';
import { nomeDoMesDoAno } from '@/modules/agenda/calendario';
import type { ConsultaDoPaciente } from '@/modules/portal/agenda';

/** O dia em destaque ("seg." / 12 / "out"), só para os olhos: a data inteira está sempre no texto ao lado. */
export function DataDaConsulta({ inicio, fuso, destaque = false }: { inicio: Date; fuso: string; destaque?: boolean }) {
  const { data } = partesNoFuso(inicio, fuso);
  return (
    <span aria-hidden="true" className={`flex w-14 shrink-0 flex-col items-center self-start rounded-xl py-1.5 leading-tight ${destaque ? 'bg-destaque text-white' : 'bg-linha text-texto'}`}>
      <span className="text-xs">{diaCurto(data).split(',')[0]}</span>
      <span className="font-portal-titulo text-2xl font-extrabold">{Number(data.slice(8))}</span>
      <span className="text-xs">{nomeDoMesDoAno(data).slice(0, 3)}</span>
    </span>
  );
}

/** A situação em texto; a cor só reforça. O pedido vencido e ainda não processado já é "Não confirmado": sem a cor de espera. */
export function SituacaoDaConsulta({ c }: { c: Pick<ConsultaDoPaciente, 'status' | 'situacao' | 'podeDesistir'> }) {
  const cor = c.status === 'confirmada' ? 'border border-ok bg-ok-fundo text-ok' : c.podeDesistir ? 'border border-aviso bg-aviso-fundo text-aviso' : 'border border-borda text-suave';
  return <span className={`inline-block rounded-full px-3 py-0.5 text-sm ${cor}`}>{c.situacao}</span>;
}
