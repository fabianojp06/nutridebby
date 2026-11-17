'use client';
import { useMemo, useSyncExternalStore, type ReactNode } from 'react';

/** US-340: a seleção padrão — peso, IMC, "% de gordura — dobras", cintura, abdome e quadril. */
const SERIES_PADRAO: readonly string[] = ['peso', 'imc', 'perc_gordura', 'circ_cintura', 'circ_abdome', 'circ_quadril'];
const CHAVE = 'nutridebby:evolucao:series';

// A escolha mora no localStorage deste navegador (US-340). Sem ele (modo privado, armazenamento bloqueado), a escolha vale
// só nesta aba (`memoria`) e, ao recarregar, volta o padrão. Nunca quebra a tela: toda leitura e escrita em try/catch.
let memoria: string | null = null;
const ouvintes = new Set<() => void>();
function assinar(avisar: () => void) {
  ouvintes.add(avisar);
  window.addEventListener('storage', avisar);
  return () => {
    ouvintes.delete(avisar);
    window.removeEventListener('storage', avisar);
  };
}
function lerEscolha(): string | null {
  if (memoria !== null) return memoria;
  try {
    return window.localStorage.getItem(CHAVE);
  } catch {
    return null;
  }
}
function gravarEscolha(ids: readonly string[]) {
  memoria = JSON.stringify(ids);
  try {
    window.localStorage.setItem(CHAVE, memoria);
  } catch {
    // sem localStorage: fica só a memória desta aba
  }
  for (const avisar of ouvintes) avisar();
}
/** O texto gravado → os ids; qualquer coisa fora do formato (editado à mão, versão antiga) → o padrão. */
function idsDaEscolha(texto: string | null): readonly string[] {
  if (texto === null) return SERIES_PADRAO;
  try {
    const v: unknown = JSON.parse(texto);
    return Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : SERIES_PADRAO;
  } catch {
    return SERIES_PADRAO;
  }
}

type Grupo = { grupo: string; rotulo: string; series: { id: string; rotulo: string }[] };

/**
 * O seletor "Séries" (US-340, RN-355): um `fieldset` por grupo e uma caixa por série; abaixo, o gráfico de cada série
 * marcada, na ordem dos grupos. Os gráficos chegam prontos do servidor (`graficos`, por id). No servidor e na hidratação,
 * o padrão; depois, a escolha guardada. A escolha guarda também as séries que este paciente não tem (a de outro paciente
 * continua valendo lá).
 */
export function SeletorDeSeries({ legenda, grupos, graficos }: { legenda: string; grupos: readonly Grupo[]; graficos: Readonly<Record<string, ReactNode>> }) {
  const texto = useSyncExternalStore(assinar, lerEscolha, () => null);
  const escolha = useMemo(() => idsDaEscolha(texto), [texto]);
  const marcadas = useMemo(() => new Set(escolha), [escolha]);
  const alternar = (id: string, marcar: boolean) => gravarEscolha(marcar ? [...escolha.filter((x) => x !== id), id] : escolha.filter((x) => x !== id));
  const ordem = grupos.flatMap((g) => g.series.map((s) => s.id));
  return (
    <>
      <fieldset className="space-y-3">
        <legend className="font-medium">{legenda}</legend>
        {grupos.map((g) => (
          <fieldset key={g.grupo} className="space-y-1">
            <legend className="text-sm font-semibold">{g.rotulo}</legend>
            <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
              {g.series.map((s) => (
                <li key={s.id} className="flex min-h-11 items-center gap-2">
                  <input id={`serie-caixa-${s.id}`} type="checkbox" checked={marcadas.has(s.id)} onChange={(e) => alternar(s.id, e.target.checked)} className="size-5 shrink-0" />
                  <label htmlFor={`serie-caixa-${s.id}`}>{s.rotulo}</label>
                </li>
              ))}
            </ul>
          </fieldset>
        ))}
      </fieldset>
      <div className="grid gap-6 lg:grid-cols-2">
        {ordem
          .filter((id) => marcadas.has(id))
          .map((id) => (
            <div key={id}>{graficos[id]}</div>
          ))}
      </div>
    </>
  );
}
