import Link from 'next/link';
import { hhmmDe } from '@/modules/agenda/calendario';
import { MSG_VISOES as M } from '@/modules/agenda/constantes';
import type { BloqueioSalvo, BloqueioSemMotivo } from '@/modules/agenda/disponibilidade';
import { diaCurto, inicioDoDia, partesNoFuso, somarDias } from '@/modules/agenda/fuso';
import { ROTULO_TIPO_CONSULTA, SELO_PRESENCA_A_REGISTRAR } from '@/modules/agenda/status';
import type { ItemDaAgenda, Marcador } from '@/modules/agenda/visoes';
import { MARCA, SINAL, SinalCurto } from './legenda';
import { MINUTOS_MINIMOS, posicoes } from './posicoes';

/**
 * Plano 23 (US-404, spec §7) e tela nova de 31/12/2026: Dia e Semana em grade de horas. É uma `table` com `caption`,
 * `th scope="col"` nos dias e `th scope="row"` nas horas; cada consulta aparece uma vez, na linha da hora em que começa, e
 * dentro dela é posicionada pelo minuto e tem a altura da duração (`REM_POR_HORA`). O que não cabe na altura fica cortado
 * só na tela: o link é nomeado pelo conteúdo inteiro (horário, paciente, tipo, local e situação), sem `aria-label`.
 * Sem largura para a grade (Semana abaixo de 1024 px, Dia abaixo de 768), a mesma agenda em lista por dia (`h2` por dia),
 * com a tira dos dias no alto. As duas versões ficam no HTML, cada uma com o seu `data-testid`.
 */
type Props = {
  dias: string[];
  hoje: string;
  /** O minuto de agora no fuso, para a linha de "agora" no dia de hoje; null = hoje não está no período. */
  agoraMin: number | null;
  fuso: string;
  faixa: { de: number; ate: number };
  caption: string;
  itens: ItemDaAgenda[];
  bloqueios: (BloqueioSalvo | BloqueioSemMotivo)[];
  marcadores: { aniversarios: Marcador[]; retornos: Marcador[] };
  hrefDoDia: (dia: string) => string;
};

const p2 = (n: number) => String(n).padStart(2, '0');

/** A altura de uma hora na grade, em rem: 15 minutos têm 24 px (o alvo mínimo da WCAG 2.5.8). */
const REM_POR_HORA = 6;

/** "08:40–09:30", ou "09:00 (até 10:30)" quando a consulta dura mais de 1 h (atravessa linhas da grade). */
function horarioDoItem(c: ItemDaAgenda, fuso: string): string {
  const ini = partesNoFuso(c.inicio, fuso).hora;
  const fim = partesNoFuso(c.fim, fuso).hora;
  return c.fim.getTime() - c.inicio.getTime() > 3_600_000 ? M.ate(ini, fim) : `${ini}–${fim}`;
}
export const marcaDoItem = (c: ItemDaAgenda) => (c.status === 'solicitada' ? MARCA.pedido : c.selos.includes(SELO_PRESENCA_A_REGISTRAR) ? MARCA.presenca : MARCA[c.tipoConsulta]);
/** O que pede ação, em texto curto no começo: cabe no bloco de 15 min e no Mês. O leitor de tela lê o selo inteiro. */
export function AvisoDoItem({ c, curto = false }: { c: ItemDaAgenda; curto?: boolean }) {
  const aviso = c.status === 'solicitada' ? 'pedido' : c.selos.includes(SELO_PRESENCA_A_REGISTRAR) ? 'presenca' : c.pedidoRemarcacaoEm ? 'remarcar' : null;
  if (!aviso) return null;
  return curto ? <SinalCurto sinal={aviso} /> : <span aria-hidden="true" className={SINAL}>{M.avisos[aviso]}</span>;
}
/** "2 consultas · 1 pedido a responder": o pedido ainda não é consulta (o mesmo critério do resumo da página). */
export function contagem(cs: ItemDaAgenda[]): string {
  const pedidos = cs.filter((c) => c.status === 'solicitada').length;
  const n = cs.length - pedidos;
  return [...(n || !pedidos ? [n ? M.consultas(n) : M.nenhuma] : []), ...(pedidos ? [M.resumo.pedidos(pedidos)] : [])].join(' · ');
}
const detalheDoItem = (c: ItemDaAgenda) => [ROTULO_TIPO_CONSULTA[c.tipoConsulta], ...(c.local ? [c.local.nome] : [])].join(' · ');

/** O cartão da lista do celular: horário à esquerda, alvo de 44 px. */
function CartaoDaConsulta({ c, fuso }: { c: ItemDaAgenda; fuso: string }) {
  return (
    <Link href={`/painel/agenda/consultas/${c.id}`} className={`flex min-h-11 gap-3 rounded-xl p-3 text-texto hover:underline ${marcaDoItem(c)}`}>
      <span className="w-24 shrink-0 text-sm font-medium tabular-nums">{horarioDoItem(c, fuso)}</span>{' '}
      <span className="min-w-0 wrap-break-word">
        <span className="block font-semibold">{c.paciente}</span>{' '}
        <span className="block text-sm">{detalheDoItem(c)}</span>{' '}
        <span className="block text-sm text-suave">{c.selos.join(' · ')}</span>
      </span>
    </Link>
  );
}

/** O bloqueio recortado ao dia: "Bloqueado: {motivo}" e o horário dentro do dia. */
type BloqueioDoDia = { id: string; texto: string; horario: string; inicioMin: number; fimMin: number };
/** Plano 26: sem a chave `motivo` (a recepção não a lê), o texto é só "Bloqueado". */
function bloqueiosDoDia(bloqueios: (BloqueioSalvo | BloqueioSemMotivo)[], dia: string, fuso: string): BloqueioDoDia[] {
  const ini = inicioDoDia(dia, fuso);
  const fim = inicioDoDia(somarDias(dia, 1), fuso);
  return bloqueios
    .filter((b) => b.inicio < fim && b.fim > ini)
    .map((b) => {
      const de = b.inicio > ini ? partesNoFuso(b.inicio, fuso).minutos : 0;
      const ate = b.fim < fim ? partesNoFuso(b.fim, fuso).minutos : 24 * 60;
      return { id: b.id, texto: M.bloqueado('motivo' in b ? b.motivo : ''), horario: `${hhmmDe(de)}–${hhmmDe(ate)}`, inicioMin: de, fimMin: ate };
    });
}

/** US-410: o toque no "Retorno previsto" abre "Nova consulta" com o paciente preenchido. */
export const hrefDoRetorno = (patientId: string) => `/painel/agenda/nova?paciente=${patientId}`;

function MarcadoresDoDia({ dia, marcadores, grande = false }: { dia: string; marcadores: Props['marcadores']; grande?: boolean }) {
  const lista = [
    ...marcadores.retornos.filter((m) => m.data === dia).map((m) => ({ chave: `r-${m.patientId}`, texto: M.marcadorRetorno(m.nome), marca: MARCA.retornoPrevisto, href: hrefDoRetorno(m.patientId) })),
    ...marcadores.aniversarios.filter((m) => m.data === dia).map((m) => ({ chave: `a-${m.patientId}`, texto: M.marcadorAniversario(m.nome), marca: MARCA.aniversario, href: null })),
  ];
  if (!lista.length) return null;
  return (
    <ul className="space-y-1">
      {lista.map((m) => (
        <li key={m.chave} className={`rounded-lg p-1 ${m.marca}`}>
          {m.href ? <Link href={m.href} className={`inline-flex ${grande ? 'min-h-11' : 'min-h-6'} items-center text-texto underline`}>{m.texto}</Link> : m.texto}
        </li>
      ))}
    </ul>
  );
}

const SEMANA_CURTA = (dia: string) => diaCurto(dia).split(',')[0]; // "seg."
const NUMERO = (dia: string) => String(Number(dia.slice(8)));

export function GradeDaSemana({ dias, hoje, agoraMin, fuso, faixa, caption, itens, bloqueios, marcadores, hrefDoDia }: Props) {
  const doDia = (dia: string) => itens.filter((c) => partesNoFuso(c.inicio, fuso).data === dia);
  const horas = Array.from({ length: faixa.ate - faixa.de }, (_, i) => faixa.de + i);
  const comMarcadores = marcadores.aniversarios.length + marcadores.retornos.length > 0;
  const titulo = (dia: string) => `${diaCurto(dia)}${dia === hoje ? ` ${M.hojeMarca}` : ''}`;
  const semana = dias.length > 1;
  const inicioDaFaixa = faixa.de * 60;
  const fimDaFaixa = faixa.ate * 60;

  /** Os blocos do dia já com a hora da linha, a posição dentro dela e a coluna (o que se encontra fica lado a lado). */
  const blocosDoDia = (dia: string) => {
    const brutos = [
      ...bloqueiosDoDia(bloqueios, dia, fuso).map((b) => {
        const de = Math.min(Math.max(b.inicioMin, inicioDaFaixa), fimDaFaixa - MINUTOS_MINIMOS); // o bloqueio de fora da faixa fica na borda
        return { id: `b-${b.id}`, de, ate: Math.max(Math.min(b.fimMin, fimDaFaixa), de + MINUTOS_MINIMOS), bloqueio: b, consulta: null };
      }),
      ...doDia(dia).map((c) => {
        const ini = partesNoFuso(c.inicio, fuso);
        const fim = partesNoFuso(c.fim, fuso);
        return { id: `c-${c.id}`, de: ini.minutos, ate: fim.data === ini.data ? fim.minutos : fimDaFaixa, bloqueio: null, consulta: c };
      }),
    ];
    const pos = posicoes(brutos);
    return brutos.map((b) => {
      const { coluna, colunas } = pos.get(b.id)!;
      const minutos = Math.max(b.ate - b.de, MINUTOS_MINIMOS);
      const estilo = {
        top: `${((b.de % 60) / 60) * REM_POR_HORA}rem`,
        height: `calc(${(minutos / 60) * REM_POR_HORA}rem - 1px)`,
        left: `calc(${(coluna / colunas) * 100}% + 2px)`,
        width: `calc(${100 / colunas}% - 4px)`,
      };
      return { ...b, hora: Math.floor(b.de / 60), curto: minutos < 40, estilo };
    });
  };
  const porDia = new Map(dias.map((d) => [d, blocosDoDia(d)]));
  return (
    <>
      <div className={`hidden rounded-2xl border border-borda bg-cartao ${semana ? 'lg:block' : 'md:block'}`}>
        <table data-testid="agenda-grade" className="w-full table-fixed border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className="w-20 border-b border-borda p-2 text-left align-bottom text-xs font-normal text-suave">{M.hora}</th>
              {dias.map((d) => (
                <th key={d} scope="col" className="border-b border-l border-borda p-2 text-center font-normal">
                  <Link href={hrefDoDia(d)} className="inline-flex min-h-11 flex-col items-center rounded-xl px-3 text-texto hover:bg-linha">
                    <span className="sr-only">{titulo(d)}</span>
                    <span aria-hidden="true" className="text-xs text-suave">{SEMANA_CURTA(d)}</span>
                    <span aria-hidden="true" className={`inline-flex size-8 items-center justify-center rounded-full text-lg font-semibold ${d === hoje ? 'bg-destaque text-white' : ''}`}>{NUMERO(d)}</span>
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {comMarcadores && (
              <tr>
                <th scope="row" className="border-b border-borda p-1 text-left align-top text-xs font-normal wrap-break-word text-suave">{M.marcadores}</th>
                {dias.map((d) => <td key={d} className="border-b border-l border-borda p-1 align-top wrap-break-word"><MarcadoresDoDia dia={d} marcadores={marcadores} /></td>)}
              </tr>
            )}
            {horas.map((h, k) => {
              const borda = k === horas.length - 1 ? '' : 'border-b border-borda';
              return (
                <tr key={h}>
                  <th scope="row" className={`${borda} p-2 text-left align-top text-xs font-normal tabular-nums text-suave`}>{`${p2(h)}h`}</th>
                  {dias.map((d) => (
                    <td key={d} className={`relative border-l border-borda p-0 ${borda}`} style={{ height: `${REM_POR_HORA}rem` }}>
                      {porDia.get(d)!.filter((b) => b.hora === h).map((b) =>
                        b.bloqueio ? (
                          <p key={b.id} style={b.estilo} className={`absolute z-1 overflow-hidden rounded-lg px-1.5 py-0.5 text-xs ${b.curto ? 'whitespace-nowrap' : ''} ${MARCA.bloqueio}`}>
                            <span className="font-medium tabular-nums">{b.bloqueio.horario}</span> <span className={b.curto ? '' : 'block'}>{b.bloqueio.texto}</span>
                          </p>
                        ) : (
                          <Link key={b.id} href={`/painel/agenda/consultas/${b.consulta.id}`} style={b.estilo} className={`absolute z-1 overflow-hidden rounded-lg px-1.5 py-0.5 text-xs text-texto hover:underline focus-visible:z-2 ${b.curto ? 'whitespace-nowrap' : ''} ${marcaDoItem(b.consulta)}`}>
                            {/* a dica do mouse num span de dentro: no link, o leitor de tela leria o bloco duas vezes */}
                            <span className="block h-full" title={[horarioDoItem(b.consulta, fuso), b.consulta.paciente, detalheDoItem(b.consulta), ...b.consulta.selos].join(' · ')}>
                            <span className={`tabular-nums ${b.curto ? '' : 'block'}`}><AvisoDoItem c={b.consulta} curto={b.curto} />{horarioDoItem(b.consulta, fuso)}</span>{' '}
                            <span className={`font-semibold ${b.curto ? '' : 'block text-sm'}`}>{b.consulta.paciente}</span>{' '}
                            <span className="block">{detalheDoItem(b.consulta)}</span>{' '}
                            <span className="block text-suave">{b.consulta.selos.join(' · ')}</span>
                            </span>
                          </Link>
                        ),
                      )}
                      {d === hoje && agoraMin !== null && Math.floor(agoraMin / 60) === h && (
                        <span aria-hidden="true" className="absolute inset-x-0 z-0 border-t-2 border-erro" style={{ top: `${((agoraMin % 60) / 60) * REM_POR_HORA}rem` }} />
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div data-testid="agenda-lista-dias" className={`space-y-4 ${semana ? 'lg:hidden' : 'md:hidden'}`}>
        {semana && (
          <nav aria-label={M.diasDaSemana}>
            <ul className="grid grid-cols-7 rounded-2xl border border-borda bg-cartao p-1 text-center">
              {dias.map((d) => {
                const pedidos = doDia(d).filter((c) => c.status === 'solicitada').length;
                const n = doDia(d).length - pedidos;
                return (
                  <li key={d}>
                    <a href={`#lista-dia-${d}`} className="flex min-h-14 flex-col items-center rounded-xl py-1 text-texto hover:bg-linha">
                      <span className="sr-only">{`${titulo(d)}, ${contagem(doDia(d))}`}</span>
                      <span aria-hidden="true" className="text-xs text-suave">{SEMANA_CURTA(d)}</span>
                      <span aria-hidden="true" className={`inline-flex size-7 items-center justify-center rounded-full font-semibold ${d === hoje ? 'bg-destaque text-white' : ''}`}>{NUMERO(d)}</span>
                      <span aria-hidden="true" className="inline-flex items-center gap-1 text-xs tabular-nums text-suave">{(n > 0 || !pedidos) && <span>{n || '–'}</span>}{pedidos > 0 && <SinalCurto sinal="pedido" />}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
        {dias.map((d) => {
          const cs = doDia(d);
          const bs = bloqueiosDoDia(bloqueios, d, fuso);
          const vazio = cs.length === 0 && bs.length === 0;
          return (
            <section key={d} aria-labelledby={`lista-dia-${d}`} className={vazio ? 'flex flex-wrap items-baseline gap-x-3 px-3' : 'space-y-2 rounded-2xl border border-borda bg-cartao p-3'}>
              <h2 id={`lista-dia-${d}`} tabIndex={-1} className={`scroll-mt-4 font-semibold ${d === hoje ? 'text-ok' : ''}`}>{titulo(d)}</h2>
              <MarcadoresDoDia dia={d} marcadores={marcadores} grande />
              {bs.map((b) => (
                <p key={b.id} className={`flex gap-3 rounded-xl p-3 ${MARCA.bloqueio}`}>
                  <span className="w-24 shrink-0 text-sm font-medium tabular-nums">{b.horario}</span>
                  <span className="min-w-0 wrap-break-word">{b.texto}</span>
                </p>
              ))}
              {vazio ? (
                <p className="text-sm text-suave">{M.semConsultasNoDia}</p>
              ) : (
                <ul className="space-y-2">
                  {cs.map((c) => <li key={c.id}><CartaoDaConsulta c={c} fuso={fuso} /></li>)}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
