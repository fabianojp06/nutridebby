import Link from 'next/link';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { MSG_COMPOSICAO as C } from '@/modules/pacientes/composicao-corporal';
import { formatarData } from '@/modules/pacientes/datas';
import { composicaoDoPaciente, MSG_POUCOS_DADOS } from '@/modules/pacientes/evolucao';
import { GraficoEmpilhado } from '@/modules/pacientes/ui/grafico-empilhado';
import { GraficoLinha } from '@/modules/pacientes/ui/grafico-linha';
import { carregarProntuario } from '../prontuario';

export const dynamic = 'force-dynamic';

const M = MSG_ANTROPO;
const CARTAO = 'space-y-2 rounded-xl border border-borda bg-cartao p-4';

/**
 * Composição corporal (entrega 1, 14/12/2026): só leitura, na ficha da nutricionista. Cartões da última avaliação com
 * bioimpedância como digitados (sem cor, classificação nem faixa), a diferença para a anterior e para a primeira só entre
 * avaliações do mesmo método e da mesma fase, o gráfico empilhado de massa magra e gorda e os de % de gordura por método.
 * A leitura é auditada por `lerAvaliacoes`, como na Evolução. Nada daqui vai ao app do paciente.
 */
export default async function ComposicaoPage({ params }: PageProps<'/painel/pacientes/[id]/composicao'>) {
  const { id } = await params;
  const { ctx, paciente } = await carregarProntuario(id);
  const c = await composicaoDoPaciente(ctx, paciente.id);
  const base = `/painel/pacientes/${paciente.id}`;
  const u = c.ultima;
  if (!u) {
    return (
      <section aria-labelledby="composicao-titulo" className="space-y-3">
        <h2 id="composicao-titulo" className="text-lg font-semibold">{C.titulo}</h2>
        <p>{C.vazio}</p>
        <p>
          <Link href={`${base}/antropometria`} className="inline-flex min-h-11 items-center text-link underline">
            {C.vazioLink}
          </Link>
        </p>
      </section>
    );
  }
  return (
    <div className="space-y-10">
      <section aria-labelledby="composicao-ultima" className="space-y-4">
        <h2 id="composicao-ultima" className="text-lg font-semibold">{C.ultimaTitulo}</h2>
        <p>
          {[C.avaliacaoDe(formatarData(u.data)), C.fase(M.fases[u.fase]), u.equipamento ? C.equipamento(u.equipamento) : null].filter((t) => t !== null).join(' · ')}
          {' · '}
          <Link href={`${base}/antropometria/${u.id}`} prefetch={false} className="inline-flex min-h-11 items-center text-link underline">
            {C.abrirAvaliacao}
          </Link>
        </p>
        <p className="text-suave">{C.semClassificacao}</p>
        {u.cartoes.length === 0 ? null : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {u.cartoes.map((k) => (
              <li key={k.id} className={CARTAO}>
                <h3 className="font-semibold">{k.titulo}</h3>
                <dl className="space-y-1">
                  {k.linhas.map((l) => (
                    <div key={l.id}>
                      {k.linhas.length > 1 && <dt className="text-sm text-suave">{C.campoLinha(l.sufixo)}</dt>}
                      <dd className="text-lg">{l.texto}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="composicao-diferenca" className="space-y-4">
        <h2 id="composicao-diferenca" className="text-lg font-semibold">{C.diferencaTitulo}</h2>
        <p className="text-suave">{C.mesmoMetodo}</p>
        {c.outrasFases && (
          <p>
            {C.outrasFases}{' '}
            <Link href={`${base}/evolucao`} className="inline-flex min-h-11 items-center text-link underline">
              {C.verNaEvolucao}
            </Link>
          </p>
        )}
        {!c.anterior || !c.primeira ? (
          <p>{C.umaSoNaFase}</p>
        ) : (
          <div className="max-w-3xl overflow-x-auto focus-visible:outline-offset-[-3px]" tabIndex={0} role="region" aria-label={C.diferencaTitulo}>
          <table className="w-full text-left">
            <caption className="sr-only">{C.diferencaTitulo}</caption>
            <thead className="text-sm text-suave">
              <tr>
                <th scope="col">{C.colunaMedida}</th>
                <th scope="col">{C.colunaUltima}</th>
                <th scope="col">{C.colunaAnterior(formatarData(c.anterior.data))}</th>
                <th scope="col">{C.colunaPrimeira(formatarData(c.primeira.data))}</th>
              </tr>
            </thead>
            <tbody>
              {c.diferencas.map((d) => (
                <tr key={d.id} className="border-t border-linha">
                  <th scope="row" className="font-normal">{d.rotulo}</th>
                  <td>{d.ultima}</td>
                  <td>{d.anterior}</td>
                  <td>{d.primeira}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>

      <section aria-labelledby="composicao-graficos" className="space-y-6">
        <h2 id="composicao-graficos" className="text-lg font-semibold">{C.graficosTitulo}</h2>
        <div className="space-y-2">
          <h3 className="font-semibold">{`${C.empilhadoTitulo} (${M.fases[u.fase]})`}</h3>
          {c.empilhado.length === 0 ? (
            <p>{C.empilhadoSemMassas}</p>
          ) : c.empilhado.length < 2 ? (
            <p>{C.empilhadoUmaSo}</p>
          ) : (
            <GraficoEmpilhado id="composicao-empilhado" titulo={C.empilhadoTitulo} unidade="kg" casas={c.casasEmpilhado} rotuloMagra={C.magra} rotuloGorda={C.gorda} rotuloSoma={C.soma} pontos={c.empilhado} />
          )}
        </div>
        {c.gordura.length > 0 && (
          <div className="space-y-4">
            <h3 className="font-semibold">{C.gorduraTitulo}</h3>
            <div className="grid gap-6 lg:grid-cols-2">
              {c.gordura.map((s) => (
                <div key={s.id}>
                  {s.pontos.length >= 2 ? (
                    <GraficoLinha id={`composicao-${s.id}`} titulo={s.rotulo} unidade={s.unidade} casas={s.casas} pontos={s.pontos} />
                  ) : (
                    <div className="space-y-1">
                      <p className="font-medium">{`${s.rotulo} (${s.unidade})`}</p>
                      <p className="text-suave">{M.serieComUmRegistro}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        {c.empilhado.length < 2 && c.gordura.every((s) => s.pontos.length < 2) && <p className="text-suave">{MSG_POUCOS_DADOS}</p>}
      </section>
    </div>
  );
}
