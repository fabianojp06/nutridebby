import { getDb, type Db } from '@/db/client';
import { withTenant, type TenantContext } from '@/db/tenant';
import { CIRCUNFERENCIAS_DO_APP } from '@/modules/pacientes/antropometria-constantes';
import { diferencas, seriesDasAvaliacoes, type Diferenca, type SerieEvolucao } from '@/modules/pacientes/evolucao-regras';
import { pesoOcultoNaTransacao, semPeso } from '@/modules/pacientes/peso-oculto';
import { avaliacoesParaOPortalNaTransacao } from './avaliacoes';
import { pacienteDaSessao } from './sessao';

/**
 * D14 / Plano 21 (RN-345): o que o paciente vê da antropometria, por id EXATO (nunca por prefixo): peso, IMC, % de gordura
 * (só com a opção do consultório) e as circunferências de `CIRCUNFERENCIAS_DO_APP`. Dobras, densidade, exames e tudo o que
 * o Plano 21 acrescentou, nunca.
 */
const SERIES_DO_APP: ReadonlySet<string> = new Set(['peso', 'imc', ...CIRCUNFERENCIAS_DO_APP.map((id) => `circ_${id}`)]);
const permitida = (id: string, mostrarPercGordura: boolean) => SERIES_DO_APP.has(id) || (mostrarPercGordura && id === 'perc_gordura');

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
  const todas: SerieEvolucao[] = seriesDasAvaliacoes(avaliacoes).filter((s) => permitida(s.id, tenant.mostrarPercGorduraPaciente));
  const series = oculto ? semPeso(todas) : todas;
  const difs: Diferenca[] = diferencas(series);
  return { avaliacoes: avaliacoes.length, series, diferencas: difs };
}
