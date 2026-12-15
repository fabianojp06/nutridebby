import Link from 'next/link';
import { formatarDecimal } from '@/lib/numero';
import { MSG_NPS } from '@/modules/nps/constantes';
import { percentual, poucasRespostas } from '@/modules/nps/regras';
import { formatarData } from '@/modules/pacientes/datas';
import { mesPorExtenso } from '@/modules/relatorios/periodo';
import type { RelNps } from '@/modules/relatorios/tipos';
import { BarrasPorMes } from './barras';
import { Bloco, Notas, Tabela } from './tabela';

const R = MSG_NPS.relatorio;
const C = R.colunas;
const L = R.linhas;
const SEM_VALOR = '—';
const LINK = 'inline-flex min-h-11 items-center text-link underline';
/** "45,5%"; sem base, "—". */
const pct = (n: number, base: number) => {
  const v = percentual(n, base);
  return v === null ? SEM_VALOR : `${formatarDecimal(v, 1)}%`;
};
/** "+45", "-10", "0"; sem resposta, "—". */
const textoNps = (n: number | null) => (n === null ? SEM_VALOR : n > 0 ? `+${n}` : String(n));

/** PD-135 (RN-NPS-10): "sem dados" = nenhuma pesquisa enviada nem respondida no período. */
export function npsSemDados(d: RelNps): boolean {
  return d.resumo.enviadas === 0 && d.resumo.respostas === 0 && d.resumo.dispensadas === 0 && d.resumo.expiradas === 0;
}

/**
 * PD-135 (RN-NPS-10, §7.2 da spec): a seção "Satisfação (NPS)" — a nota NPS do período com as contagens, o NPS por mês (barras
 * de promotores, neutros e detratores, só na tela; a tabela é a alternativa em texto) e a lista de respostas (na tela, o nome
 * exibido com link para a ficha, `prefetch={false}`; na impressão, o nome de registro, sem link — molde do Ranking, RN-492).
 * Só formata: os números vêm prontos (`relatorioNps`).
 */
export function SecaoNps({ d, impressao }: { d: RelNps; impressao: boolean }) {
  const r = d.resumo;
  return (
    <>
      <Bloco id="rel-nps-nota" titulo={R.blocos.nota}>
        <p className="font-titulo text-3xl font-semibold tabular-nums">{R.nps(r.nps)}</p>
        {poucasRespostas(r.respostas) && <p className="font-semibold">{R.poucas(r.respostas)}</p>}
        <Tabela
          id="rel-nps-resumo"
          titulo={R.blocos.nota}
          colunas={['', C.quantidade, C.percentual]}
          linhas={[
            { chave: 'respostas', rotulo: L.respostas, valores: [r.respostas, ''], destaque: true },
            { chave: 'promotores', rotulo: L.promotores, valores: [r.promotores, pct(r.promotores, r.respostas)], recuo: true },
            { chave: 'neutros', rotulo: L.neutros, valores: [r.neutros, pct(r.neutros, r.respostas)], recuo: true },
            { chave: 'detratores', rotulo: L.detratores, valores: [r.detratores, pct(r.detratores, r.respostas)], recuo: true },
            { chave: 'enviadas', rotulo: L.enviadas, valores: [r.enviadas, ''] },
            { chave: 'dispensadas', rotulo: L.dispensadas, valores: [r.dispensadas, ''] },
            { chave: 'expiradas', rotulo: L.expiradas, valores: [r.expiradas, ''] },
          ]}
        />
        <Notas textos={[R.explicacao, R.notas.periodo, R.notas.separada]} />
      </Bloco>
      <Bloco id="rel-nps-meses" titulo={R.blocos.porMes}>
        {!impressao && (
          <BarrasPorMes
            meses={d.meses.map((m) => m.mes)}
            series={[
              { rotulo: C.promotores, fill: 'fill-ok', bg: 'bg-ok', valores: d.meses.map((m) => m.promotores) },
              { rotulo: C.neutros, fill: 'fill-aviso', bg: 'bg-aviso', valores: d.meses.map((m) => m.neutros) },
              { rotulo: C.detratores, fill: 'fill-erro', bg: 'bg-erro', valores: d.meses.map((m) => m.detratores) },
            ]}
          />
        )}
        <Tabela
          id="rel-nps-meses-tabela"
          titulo={R.blocos.porMes}
          rolavel
          colunas={[C.mes, C.respostas, C.promotores, C.neutros, C.detratores, C.nps]}
          linhas={d.meses.map((m) => ({ chave: m.mes, rotulo: mesPorExtenso(m.mes), valores: [m.respostas, m.promotores, m.neutros, m.detratores, textoNps(m.nps)] }))}
        />
      </Bloco>
      <Bloco id="rel-nps-respostas" titulo={R.blocos.respostas}>
        {d.respostas.length === 0 ? (
          <p>{R.semRespostas}</p>
        ) : (
          <>
            {d.limitada && <p className="text-sm text-suave">{R.limitada(d.respostas.length)}</p>}
            <div role="region" aria-labelledby="rel-nps-respostas-caption" tabIndex={0} className="overflow-x-auto p-2 focus-visible:outline-offset-[-3px] print:overflow-visible print:p-0">
              <table className="min-w-full text-left text-sm [&_td]:px-2 [&_td]:py-2 [&_td]:align-top [&_th]:px-2 [&_th]:py-2 [&_th]:align-top">
                <caption id="rel-nps-respostas-caption" className="sr-only">
                  {R.blocos.respostas}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{impressao ? C.pacienteRegistro : C.paciente}</th>
                    <th scope="col">{C.data}</th>
                    <th scope="col" className="text-right">
                      {C.nota}
                    </th>
                    <th scope="col">{C.motivo}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.respostas.map((l) => (
                    <tr key={l.id} className="border-t border-linha">
                      <th scope="row" className="font-normal">
                        {impressao || l.anonimizado ? (
                          impressao ? l.nomeRegistro : l.nomeExibido
                        ) : (
                          <Link href={`/painel/pacientes/${l.patientId}`} prefetch={false} className={LINK}>
                            {l.nomeExibido}
                          </Link>
                        )}
                      </th>
                      <td className="whitespace-nowrap">{formatarData(l.dia)}</td>
                      <td className="text-right tabular-nums">{l.nota}</td>
                      <td className="min-w-48 whitespace-pre-line wrap-anywhere">{l.motivo ?? R.semMotivo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Bloco>
    </>
  );
}
