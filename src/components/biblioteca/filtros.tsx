import Link from 'next/link';
import type { FiltroBiblioteca, PlanoNaLista } from '@/modules/biblioteca/consulta';
import { CONDICOES, OBJETIVOS, PADROES } from '@/modules/biblioteca/ficha';
import { kcalTexto } from '@/modules/plano-alimentar/calculo';
import { opcoesDosFiltros } from './lista';

export type ParametrosDaUrl = Record<string, string | string[] | undefined>;

/** A busca vem da URL (link que se guarda): valor fora das listas, repetido ou de energia que não existe é ignorado. */
export function filtroDaUrl(sp: ParametrosDaUrl, energias: number[]): FiltroBiblioteca {
  const um = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
  const da = <T extends string>(lista: readonly T[], v: string | string[] | undefined) => lista.find((x) => x === v);
  const texto = um(sp.texto).trim().slice(0, 100);
  const objetivo = da(OBJETIVOS, sp.objetivo);
  const condicao = da(CONDICOES, sp.condicao);
  const padrao = da(PADROES, sp.padrao);
  const energiaKcal = energias.find((e) => String(e) === um(sp.energia));
  return { ...(texto && { texto }), ...(objetivo && { objetivo }), ...(condicao && { condicao }), ...(padrao && { padrao }), ...(energiaKcal && { energiaKcal }) };
}

/** O filtro já validado de volta à URL (nunca o que veio nela): a prévia o carrega para o "Voltar à biblioteca". */
export function queryDoFiltro({ energiaKcal, ...f }: FiltroBiblioteca): string {
  const q = new URLSearchParams({ ...f, ...(energiaKcal && { energia: String(energiaKcal) }) }).toString();
  return q && `?${q}`;
}

const CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao p-2 text-texto';

/** Busca e filtros por GET, na própria rota (`base`, para o "Limpar filtros"). Só termo de busca e opções: nada de paciente. */
export function FiltrosBiblioteca({ base, filtro, planos }: { base: string; filtro: FiltroBiblioteca; planos: PlanoNaLista[] }) {
  const energias = [...new Set(planos.map((p) => p.energiaKcal))].sort((a, b) => a - b);
  const opcoes = opcoesDosFiltros(planos, filtro);
  const select = (nome: string, rotulo: string, todos: string, valor: string | number | undefined, opcoes: [string | number, string][]) => (
    <div className="min-w-0 space-y-1">
      <label htmlFor={`biblioteca-${nome}`} className="block font-medium">{rotulo}</label>
      <select id={`biblioteca-${nome}`} name={nome} defaultValue={valor ?? ''} className={CAMPO}>
        <option value="">{todos}</option>
        {opcoes.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      </select>
    </div>
  );
  return (
    <form method="get" role="search" aria-label="Buscar na biblioteca" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {/* campos não controlados: a chave os remonta quando a URL muda (ex.: "Limpar filtros"). Os botões ficam fora dela,
          senão o link focado sairia da tela e o foco iria para o começo da página */}
      <div key={JSON.stringify(filtro)} className="contents">
        <div className="space-y-1 sm:col-span-2 lg:col-span-4">
          <label htmlFor="biblioteca-texto" className="block font-medium">Buscar</label>
          <input id="biblioteca-texto" name="texto" type="search" maxLength={100} defaultValue={filtro.texto ?? ''} className={CAMPO} />
        </div>
        {select('objetivo', 'Objetivo', 'Todos', filtro.objetivo, opcoes.objetivo)}
        {select('condicao', 'Condição', 'Todas', filtro.condicao, opcoes.condicao)}
        {select('padrao', 'Padrão', 'Todos', filtro.padrao, opcoes.padrao)}
        {select('energia', 'Energia', 'Todas', filtro.energiaKcal, energias.map((v) => [v, `${kcalTexto(v)} kcal`]))}
      </div>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
        <button className="inline-flex min-h-11 items-center justify-center rounded-full border border-campo bg-cartao px-5 text-texto hover:bg-linha">Filtrar</button>
        <Link href={base} className="inline-flex min-h-11 items-center text-link underline">Limpar filtros</Link>
      </div>
    </form>
  );
}
