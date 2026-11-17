import { getDb, type Db } from '@/db/client';
import { withTenant, type TenantContext } from '@/db/tenant';
import { CIRCUNFERENCIAS_DO_APP } from '@/modules/pacientes/antropometria-constantes';
import {
  diferencas,
  rotuloDaCircunferenciaNoApp,
  seriesDasAvaliacoes,
  type AvaliacaoParaSeries,
  type DiferencaDoApp,
  type Ponto,
  type PontoDoApp,
  type SerieDoApp,
} from '@/modules/pacientes/evolucao-regras';
import { pesoOcultoNaTransacao, semPeso } from '@/modules/pacientes/peso-oculto';
import { avaliacoesParaOPortalNaTransacao } from './avaliacoes';
import { pacienteDaSessao } from './sessao';

/**
 * D14 / Plano 21 (RN-345): o que o paciente vê da antropometria, por id EXATO (nunca por prefixo): peso, IMC, % de gordura
 * (só com a opção do consultório) e as circunferências de `CIRCUNFERENCIAS_DO_APP`. Dobras, densidade, exames e tudo o que
 * o Plano 21 acrescentou, nunca.
 */
const SERIES_DO_APP: readonly { id: string; rotulo: string }[] = [
  { id: 'peso', rotulo: 'Peso' },
  { id: 'imc', rotulo: 'IMC' },
  // o painel diz o método ("% de gordura — dobras") e marca o legado ("Braço (medida antiga)"); o app continua com os
  // rótulos de hoje, "% de gordura" e "Braço" (nada novo no app, C-339)
  { id: 'perc_gordura', rotulo: '% de gordura' },
  ...CIRCUNFERENCIAS_DO_APP.map((id) => ({ id: `circ_${id}`, rotulo: rotuloDaCircunferenciaNoApp(id) })),
];
const permitida = (id: string, mostrarPercGordura: boolean) => id !== 'perc_gordura' || mostrarPercGordura;

/** RN-345, CS-332: o ponto sai só com `{ data, valor }` — nem a fase, nem a marca "Gestante"/"estimado" (RN-355). */
const pontoDoApp = ({ data, valor }: Ponto): PontoDoApp => ({ data, valor });

/**
 * US-044 / Plano 16: as medidas de "Todas as medidas" (tabela por avaliação e gráficos). Leitura auditada (D22): um
 * `auditRead` de antropometria por requisição. As orientações moram na Jornada (`jornadaDoPaciente`, que faz a leitura
 * auditada delas); aqui seriam uma leitura sem tela. Plano 16 (RN-203): com "Não mostrar peso no app", peso e IMC nem saem
 * do banco — nenhum componente recebe o valor (CS-194). Plano 21: a leitura é a única do portal
 * (`avaliacoesParaOPortalNaTransacao`), já filtrada pela lista fechada.
 */
export async function evolucaoParaPaciente(ctx: TenantContext, tenant: { mostrarPercGorduraPaciente: boolean }, db: Db = getDb()) {
  const patientId = pacienteDaSessao(ctx, 'evolucaoParaPaciente');
  const { oculto, avaliacoes } = await withTenant(
    ctx,
    async (tx) => {
      const oculto = await pesoOcultoNaTransacao(tx, patientId);
      return { oculto, avaliacoes: await avaliacoesParaOPortalNaTransacao(tx, patientId, { semPeso: oculto, auditar: true }) };
    },
    db,
  );
  // `metodo: 'dobras'` só com %G: a leitura do portal já anulou o %G de outro método (RN-337); a fase vem lida (RN-338)
  const todas = seriesDasAvaliacoes(avaliacoes.map((a): AvaliacaoParaSeries => ({ ...a, metodo: a.percGordura === null ? 'nenhum' : 'dobras' })));
  // as séries do app na ordem de hoje (SERIES_DO_APP), por id exato; nunca perc_gordura_* nem circunferência fora da lista
  const doApp = SERIES_DO_APP.flatMap((x) => todas.filter((s) => s.id === x.id && permitida(s.id, tenant.mostrarPercGorduraPaciente)).map((s) => ({ ...s, rotulo: x.rotulo })));
  const series = oculto ? semPeso(doApp) : doApp;
  // RN-345: a diferença só compara a primeira e a última da mesma fase; em fases diferentes a linha fica sem diferença (o
  // "Fases diferentes" do painel não vai ao app). Só DEPOIS de calcular, os pontos perdem a fase e a marca.
  const difs: DiferencaDoApp[] = diferencas(series)
    .filter((d) => d.primeiro.fase === d.ultimo.fase)
    .map((d) => ({ rotulo: d.rotulo, casas: d.casas, unidade: d.unidade, primeiro: pontoDoApp(d.primeiro), ultimo: pontoDoApp(d.ultimo), texto: d.texto }));
  const seriesDoApp: SerieDoApp[] = series.map((s) => ({ id: s.id, rotulo: s.rotulo, unidade: s.unidade, casas: s.casas, pontos: s.pontos.map(pontoDoApp) }));
  return { avaliacoes: avaliacoes.length, series: seriesDoApp, diferencas: difs };
}
