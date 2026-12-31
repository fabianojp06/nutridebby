import Link from 'next/link';
import { MSG_VISOES as M } from '@/modules/agenda/constantes';
import { diaCurto, partesNoFuso } from '@/modules/agenda/fuso';
import { ROTULO_TIPO_CONSULTA } from '@/modules/agenda/status';
import type { ItemDaAgenda, Marcador } from '@/modules/agenda/visoes';
import { AvisoDoItem, contagem, hrefDoRetorno, marcaDoItem } from './grade-semana';
import { MARCA } from './legenda';

/** O tipo e a situação no nome do link: no Mês só cabem a hora e o nome (a cor da marca só reforça). */
const Situacao = ({ c }: { c: ItemDaAgenda }) => <span className="sr-only">{`, ${[ROTULO_TIPO_CONSULTA[c.tipoConsulta], ...c.selos].join(', ')}`}</span>;

/**
 * Plano 23 (US-404, RN-413, spec §7): o Mês. A partir de 768 px, `table` de segunda a domingo com `caption` "{mês} de
 * {ano}"; cada dia do mês tem o link para a visão Dia, "{n} consultas", até 3 nomes e "mais {n}", e os marcadores ligados.
 * Abaixo de 768 px, lista dos dias com consulta ou marcador (`h2` por dia). Canceladas já vêm fora (RN-413).
 */
type Props = {
  semanas: string[][];
  /** 'AAAA-MM' do mês mostrado (os dias de fora completam a primeira e a última semana, vazios). */
  mes: string;
  caption: string;
  hoje: string;
  fuso: string;
  itens: ItemDaAgenda[];
  marcadores: { aniversarios: Marcador[]; retornos: Marcador[] };
  hrefDoDia: (dia: string) => string;
};

const DIAS_DA_SEMANA: [string, string][] = [
  ['seg.', 'segunda-feira'], ['ter.', 'terça-feira'], ['qua.', 'quarta-feira'], ['qui.', 'quinta-feira'], ['sex.', 'sexta-feira'], ['sáb.', 'sábado'], ['dom.', 'domingo'],
];
const MAX_NOMES = 3;

export function GradeDoMes({ semanas, mes, caption, hoje, fuso, itens, marcadores, hrefDoDia }: Props) {
  const doDia = (dia: string) => itens.filter((c) => partesNoFuso(c.inicio, fuso).data === dia);
  const marcadoresDoDia = (dia: string) => [
    ...marcadores.retornos.filter((m) => m.data === dia).map((m) => ({ chave: `r-${m.patientId}`, texto: M.marcadorRetorno(m.nome), marca: MARCA.retornoPrevisto, href: hrefDoRetorno(m.patientId) })),
    ...marcadores.aniversarios.filter((m) => m.data === dia).map((m) => ({ chave: `a-${m.patientId}`, texto: M.marcadorAniversario(m.nome), marca: MARCA.aniversario, href: null })),
  ];
  const diasDoMes = semanas.flat().filter((d) => d.startsWith(mes));
  const comConteudo = diasDoMes.filter((d) => doDia(d).length > 0 || marcadoresDoDia(d).length > 0);
  const nomeDoDia = (d: string) => `${Number(d.slice(8))}`;
  return (
    <>
      <div className="hidden overflow-hidden rounded-2xl border border-borda bg-cartao md:block">
      <table data-testid="agenda-mes" className="w-full table-fixed border-separate border-spacing-0 text-sm wrap-break-word">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {DIAS_DA_SEMANA.map(([curto, longo]) => (
              <th key={curto} scope="col" className="border-b border-l border-borda p-2 text-left text-xs font-normal text-suave first:border-l-0">
                <abbr title={longo} className="no-underline">{curto}</abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {semanas.map((s) => (
            <tr key={s[0]}>
              {s.map((d) => {
                if (!d.startsWith(mes)) return <td key={d} className="h-28 border-b border-l border-borda bg-fundo first:border-l-0" />;
                const cs = doDia(d);
                const ms = marcadoresDoDia(d);
                return (
                  <td key={d} className="h-28 border-b border-l border-borda p-1 align-top first:border-l-0">
                    <Link href={hrefDoDia(d)} className={`inline-flex size-8 items-center justify-center rounded-full font-semibold ${d === hoje ? 'bg-destaque text-white hover:brightness-95' : 'text-link hover:bg-linha'}`}>
                      {nomeDoDia(d)}
                      <span className="sr-only">{` ${diaCurto(d)}${d === hoje ? ` ${M.hojeMarca}` : ''}`}</span>
                    </Link>
                    {cs.length > 0 && (
                      <>
                        <p className="ml-1 inline text-xs text-suave">{contagem(cs)}</p>
                        <ul className="mt-1 space-y-1">
                          {cs.slice(0, MAX_NOMES).map((c) => (
                            <li key={c.id}>
                              <Link href={`/painel/agenda/consultas/${c.id}`} className={`relative block min-h-6 truncate rounded px-1.5 py-0.5 text-xs text-texto hover:underline ${marcaDoItem(c)}`}>
                                <AvisoDoItem c={c} curto /><span className="tabular-nums">{partesNoFuso(c.inicio, fuso).hora}</span> {c.paciente}<Situacao c={c} />
                              </Link>
                            </li>
                          ))}
                        </ul>
                        {cs.length > MAX_NOMES && <p className="px-1.5 text-xs text-suave">{M.mais(cs.length - MAX_NOMES)}</p>}
                      </>
                    )}
                    {ms.length > 0 && (
                      <ul className="mt-1 space-y-1">
                        {ms.map((m) => <li key={m.chave} className={`rounded p-0.5 ${m.marca}`}>{m.href ? <Link href={m.href} className="inline-flex min-h-6 items-center text-texto underline">{m.texto}</Link> : m.texto}</li>)}
                      </ul>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <div data-testid="agenda-mes-lista" className="space-y-4 md:hidden">
        {comConteudo.length === 0 ? (
          <p className="text-sm text-suave">{M.semConsultasNoMes}</p>
        ) : (
          comConteudo.map((d) => {
            const cs = doDia(d);
            return (
              <section key={d} aria-labelledby={`mes-dia-${d}`} className="space-y-1 rounded-2xl border border-borda bg-cartao p-3 text-sm">
                <h2 id={`mes-dia-${d}`} className="font-semibold">
                  <Link href={hrefDoDia(d)} className={`inline-flex min-h-11 items-center underline ${d === hoje ? 'text-ok' : 'text-link'}`}>{`${diaCurto(d)}${d === hoje ? ` ${M.hojeMarca}` : ''}`}</Link>
                </h2>
                {cs.length > 0 && <p>{contagem(cs)}</p>}
                {cs.length > 0 && (
                  <ul className="space-y-2">
                    {cs.map((c) => (
                      <li key={c.id}>
                        <Link href={`/painel/agenda/consultas/${c.id}`} className={`relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-texto hover:underline ${marcaDoItem(c)}`}>
                          <span className="font-medium tabular-nums">{partesNoFuso(c.inicio, fuso).hora}</span> <span className="min-w-0 wrap-break-word"><AvisoDoItem c={c} />{c.paciente}<Situacao c={c} /></span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {marcadoresDoDia(d).length > 0 && (
                  <ul className="space-y-1">
                    {marcadoresDoDia(d).map((m) => <li key={m.chave} className={`rounded p-1 ${m.marca}`}>{m.href ? <Link href={m.href} className="inline-flex min-h-11 items-center text-texto underline">{m.texto}</Link> : m.texto}</li>)}
                  </ul>
                )}
              </section>
            );
          })
        )}
      </div>
    </>
  );
}
