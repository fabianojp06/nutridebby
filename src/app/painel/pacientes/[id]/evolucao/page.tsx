import Link from 'next/link';
import type { ReactNode } from 'react';
import { Botao } from '@/components/ui/botao';
import { formatarDecimal } from '@/lib/numero';
import { FASES, MSG_ANTROPO, type Fase } from '@/modules/pacientes/antropometria-constantes';
import { formatarData } from '@/modules/pacientes/datas';
import { casasDoMarcador, evolucaoDoPaciente, faseDoFiltro, MSG_POUCOS_DADOS, seriesDisponiveis } from '@/modules/pacientes/evolucao';
import { GraficoLinha } from '@/modules/pacientes/ui/grafico-linha';
import { carregarProntuario } from '../prontuario';
import { PesoOcultoNoApp } from './peso-oculto';
import { SeletorDeSeries } from './series';

export const dynamic = 'force-dynamic';

const M = MSG_ANTROPO;
const CAMPO = 'block min-h-11 rounded-xl border border-campo bg-cartao px-3 text-texto';
const rotuloDaFase = (f: Fase | undefined) => (f ? M.fases[f] : '—');
const nomeDaSerie = (rotulo: string, unidade: string) => (unidade ? `${rotulo} (${unidade})` : rotulo);

/**
 * Plano 21 (US-340, RN-355): a Evolução 2 — filtro "Fase" (formulário GET, sem JavaScript), a tabela "Primeira e última"
 * com a coluna "Fase" e a diferença só na mesma fase, o seletor "Séries" por grupo (a escolha no `localStorage`) e um
 * gráfico por série marcada, com a marca dos pontos de gestação e dos estimados. "Comparar fotos" só com foto.
 */
export default async function EvolucaoPage({ params, searchParams }: PageProps<'/painel/pacientes/[id]/evolucao'>) {
  const { id } = await params;
  const fase = faseDoFiltro((await searchParams).fase);
  const { ctx, paciente, tenant } = await carregarProntuario(id);
  const e = await evolucaoDoPaciente(ctx, paciente.id, undefined, { fase });
  // os gráficos saem prontos do servidor; o seletor (cliente) só escolhe quais mostrar
  const graficos: Record<string, ReactNode> = Object.fromEntries(
    e.series.map((s) => [
      s.id,
      s.pontos.length >= 2 ? (
        <GraficoLinha id={`serie-${s.id}`} titulo={s.rotulo} unidade={s.unidade} casas={s.casas} pontos={s.pontos} />
      ) : (
        <div className="space-y-1">
          <p className="font-medium">{nomeDaSerie(s.rotulo, s.unidade)}</p>
          <p className="text-suave">{M.serieComUmRegistro}</p>
        </div>
      ),
    ]),
  );
  return (
    <div className="space-y-10">
      <PesoOcultoNoApp paciente={paciente} fuso={tenant.fuso} />
      <section aria-labelledby="evolucao-medidas" className="space-y-4">
        <h2 id="evolucao-medidas" className="text-lg font-semibold">Medidas</h2>
        {e.temFoto && (
          <p>
            <Link href={`/painel/pacientes/${paciente.id}/evolucao/fotos`} className="inline-flex min-h-11 items-center text-link underline">
              {M.compararFotos}
            </Link>
          </p>
        )}
        {e.avaliacoes < 2 ? (
          <p>{MSG_POUCOS_DADOS}</p>
        ) : (
          <>
            <form method="get" className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label htmlFor="fase" className="block font-medium">
                  {M.faseFiltro}
                </label>
                <select id="fase" name="fase" defaultValue={fase ?? ''} className={CAMPO}>
                  <option value="">{M.todas}</option>
                  {FASES.map((f) => (
                    <option key={f} value={f}>
                      {M.fases[f]}
                    </option>
                  ))}
                </select>
              </div>
              <Botao variante="secundario">{M.evolucao.filtrar}</Botao>
            </form>
            {fase && e.porFase[fase] === 0 ? (
              <p>{M.semAvaliacaoDaFase}</p>
            ) : (
              <>
                {e.diferencas.length === 0 ? (
                  <p>{M.evolucao.semDiferenca}</p>
                ) : (
                  <table className="w-full max-w-2xl text-left">
                    <caption className="text-left font-medium">Diferença entre o primeiro e o último registro</caption>
                    <thead className="text-sm text-suave">
                      <tr>
                        <th scope="col">Medida</th>
                        <th scope="col">{M.faseFiltro}</th>
                        <th scope="col">Primeiro</th>
                        <th scope="col">Último</th>
                        <th scope="col">Diferença</th>
                      </tr>
                    </thead>
                    <tbody>
                      {e.diferencas.map((d) => {
                        const { casas } = d;
                        return (
                          <tr key={d.rotulo} className="border-t border-linha">
                            <th scope="row" className="font-normal">{d.rotulo}</th>
                            <td>{M.evolucao.fasesDaLinha(rotuloDaFase(d.primeiro.fase), rotuloDaFase(d.ultimo.fase))}</td>
                            <td>{`${formatarDecimal(d.primeiro.valor, casas)} (${formatarData(d.primeiro.data)})`}</td>
                            <td>{`${formatarDecimal(d.ultimo.valor, casas)} (${formatarData(d.ultimo.data)})`}</td>
                            <td>{d.texto}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                <SeletorDeSeries legenda={M.seriesLegenda} grupos={seriesDisponiveis(e.series)} graficos={graficos} />
              </>
            )}
          </>
        )}
      </section>
      <section aria-labelledby="evolucao-exames" className="space-y-4">
        <h2 id="evolucao-exames" className="text-lg font-semibold">Exames</h2>
        {e.marcadores.length === 0 ? (
          <p>Nenhum valor de exame lançado.</p>
        ) : (
          <>
            <nav aria-label="Marcadores de exame">
              <ul className="flex flex-wrap gap-3 text-sm">
                {e.marcadores.map((m, i) => <li key={`${m.nome}-${m.unidade ?? ''}`}><a href={`#marcador-${i}`} className="text-link underline">{m.unidade ? `${m.nome} (${m.unidade})` : m.nome}</a></li>)}
              </ul>
            </nav>
            {e.marcadores.map((m, i) => (
              <div key={`${m.nome}-${m.unidade ?? ''}`} id={`marcador-${i}`} className="space-y-2">
                <h3 className="font-semibold">{m.unidade ? `${m.nome} (${m.unidade})` : m.nome}</h3>
                {m.pontos.length >= 2 ? (
                  <GraficoLinha id={`marcador-grafico-${i}`} titulo={m.nome} unidade={m.unidade ?? ''} casas={casasDoMarcador(m.pontos)} pontos={m.pontos} />
                ) : (
                  <p>{`${formatarData(m.pontos[0].data)}: ${formatarDecimal(m.pontos[0].valor, casasDoMarcador(m.pontos))}${m.unidade ? ` ${m.unidade}` : ''}`}</p>
                )}
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
