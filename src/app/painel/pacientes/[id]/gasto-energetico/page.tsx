import { FocoNaAncora } from '@/components/foco-na-ancora';
import { formatarDecimal } from '@/lib/numero';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { MSG_CADASTRO_INCOMPLETO } from '@/modules/pacientes/base';
import { formatarData, formatarDataHora, hojeNoFuso, idadeEm } from '@/modules/pacientes/datas';
import { kcal, nomeDaFormula, type Sexo } from '@/modules/pacientes/formulas';
import { ATIVIDADES, FATORES_INJURIA } from '@/modules/pacientes/formulas-gasto';
import { listarCalculos, medidasRecentes, MSG_GASTO, ultimaComComposicao } from '@/modules/pacientes/gasto-energetico';
import { MSG_GASTO_TELA } from '@/modules/pacientes/gasto-constantes';
import { carregarProntuario } from '../prontuario';
import { salvarCalculoAction } from './actions';
import { CalculoForm, type MlgDoForm } from './calculo-form';

export const dynamic = 'force-dynamic';

const rotuloDaAtividade = (id: string) => ATIVIDADES.find((a) => a.id === id)?.rotulo ?? id;
const rotuloDoMotivo = (codigo: string) => FATORES_INJURIA.find((m) => m.codigo === codigo)?.rotulo ?? codigo;

export default async function GastoEnergeticoPage({ params, searchParams }: PageProps<'/painel/pacientes/[id]/gasto-energetico'>) {
  const { id } = await params;
  const busca = await searchParams;
  // AF-D53: `?aba=` só lembra o filtro; qualquer outro valor vale Adulto
  const abaInicial = busca.aba === 'atleta' ? 'atleta' : 'adulto';
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const [medidas, calculos, comComposicao] = await Promise.all([medidasRecentes(ctx, paciente.id), listarCalculos(ctx, paciente.id), ultimaComComposicao(ctx, paciente.id)]);
  const cadastroCompleto = !!paciente.dataNascimento && !!paciente.sexo;
  const idade = paciente.dataNascimento ? idadeEm(paciente.dataNascimento, hojeNoFuso(tenant.fuso)) : null;
  const podeCalcular = cadastroCompleto && paciente.status !== 'bloqueado' && idade !== null && Number.isFinite(idade) && idade >= 18;
  const mlg: MlgDoForm = comComposicao
    ? {
        id: comComposicao.id,
        mlgKg: comComposicao.mlgKg,
        texto:
          comComposicao.metodo === 'dobras'
            ? MSG_GASTO.origemMlg(formatarDecimal(comComposicao.mlgKg, 1), formatarData(comComposicao.data), 'dobras', comComposicao.rotulo)
            : MSG_GASTO_TELA.origemMlgSemProtocolo(formatarDecimal(comComposicao.mlgKg, 1), formatarData(comComposicao.data), comComposicao.rotulo.toLowerCase()),
      }
    : null;
  return (
    <div className="space-y-8">
      <FocoNaAncora />
      <section aria-labelledby="novo-calculo" className="max-w-3xl space-y-3">
        <h2 id="novo-calculo" tabIndex={-1} className="text-lg font-semibold">Calcular gasto energético</h2>
        {!cadastroCompleto ? (
          <p role="status">{MSG_CADASTRO_INCOMPLETO}</p>
        ) : podeCalcular ? (
          <CalculoForm
            acao={salvarCalculoAction.bind(null, paciente.id)}
            sexo={paciente.sexo as Sexo}
            idade={idade}
            medidas={{
              id: medidas.id,
              dataTexto: medidas.data ? formatarData(medidas.data) : null,
              pesoKg: medidas.pesoKg,
              alturaCm: medidas.alturaCm,
              pesoEstimado: medidas.pesoEstimado,
              alturaEstimada: medidas.alturaEstimada,
              fase: medidas.fase,
              idadeGestacionalDias: medidas.idadeGestacionalDias,
            }}
            mlg={mlg}
            abaInicial={abaInicial}
            linkAvaliacao={`/painel/pacientes/${paciente.id}/antropometria#nova-avaliacao`}
          />
        ) : paciente.status !== 'bloqueado' ? (
          <p role="status">{MSG_GASTO.menor}</p>
        ) : null}
      </section>
      <section aria-labelledby="calculos" className="space-y-3">
        <h2 id="calculos" className="text-lg font-semibold">{MSG_GASTO.calculosSalvos}</h2>
        {calculos.length === 0 ? (
          <p>Nenhum cálculo salvo.</p>
        ) : (
          <div role="region" aria-labelledby="calculos" tabIndex={0} className="overflow-x-auto focus-visible:outline-offset-[-3px]">
            <table className="w-full min-w-[48rem] text-left">
              <caption className="sr-only">Cálculos de gasto energético, do mais recente para o mais antigo</caption>
              <thead className="text-sm text-suave">
                <tr>
                  <th scope="col">Quando</th>
                  <th scope="col">Fórmula</th>
                  <th scope="col">Peso / altura</th>
                  <th scope="col">Idade</th>
                  <th scope="col">Fator</th>
                  <th scope="col">TMB (kcal)</th>
                  <th scope="col">GET (kcal)</th>
                  <th scope="col">Detalhes</th>
                </tr>
              </thead>
              <tbody>
                {calculos.map((c) => {
                  const detalhes = [
                    ...c.atividades.map((a) => `${rotuloDaAtividade(a.id)}: ${a.minutosDia} min por dia, ${a.diasSemana} dias por semana`),
                    ...(c.fatorInjuria !== null && c.injuriaMotivo ? [`${rotuloDoMotivo(c.injuriaMotivo)}: fator ${formatarDecimal(c.fatorInjuria, 2)}`] : []),
                    ...(c.energiaObjetivo !== null && c.pesoDesejadoKg !== null && c.prazoDias !== null
                      ? [MSG_GASTO.objetivo(formatarDecimal(c.pesoDesejadoKg, 2), c.prazoDias, kcal(c.energiaObjetivo))]
                      : []),
                  ];
                  return (
                    <tr key={c.id} className="border-t border-linha align-top">
                      <td>{formatarDataHora(c.createdAt, tenant.fuso)}</td>
                      <td>{nomeDaFormula(c.formula)}</td>
                      <td>
                        {`${formatarDecimal(c.pesoKg, 2)} kg${c.pesoEstimado ? ` ${MSG_ANTROPO.estimado}` : ''} / ${formatarDecimal(c.alturaCm, 1)} cm${c.alturaEstimada ? ` ${MSG_ANTROPO.estimado}` : ''}`}
                      </td>
                      <td>{c.idade}</td>
                      {/* Plano 21 (RN-358): o EER dá o GET direto, sem TMB e sem fator */}
                      <td>{c.fatorAtividade === null ? '—' : formatarDecimal(c.fatorAtividade, 2)}</td>
                      <td>{c.tmb === null ? '—' : kcal(c.tmb)}</td>
                      <td>{kcal(c.get)}</td>
                      <td className="text-sm">{detalhes.length === 0 ? '—' : detalhes.map((d) => <span key={d} className="block">{d}</span>)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
