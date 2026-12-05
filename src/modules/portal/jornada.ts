import { and, count, desc, eq, gt, inArray, min } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { appointments, consultations } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { MAX_CONSULTAS_FUTURAS_PUBLICO } from '@/modules/agenda/constantes';
import { listarConsultasNaTransacao, STATUS_ATIVOS, type Consulta, type TenantAgenda } from '@/modules/agenda/consultas';
import { pesoOcultoNaTransacao } from '@/modules/pacientes/peso-oculto';
import { auditRead } from '@/modules/plataforma/audit';
import { avaliacoesParaOPortalNaTransacao } from './avaliacoes';
import { miniJornada, montarJornada, type Jornada, type MiniJornada } from './jornada-regras';
import { pacienteDaSessao } from './sessao';

// P08-13: o paciente também no filtro (a RLS já restringe; assim a consulta usa o índice do paciente, não o do tenant)
const futuras = (tx: Tx, patientId: string, agora: Date) =>
  listarConsultasNaTransacao(tx, and(eq(appointments.patientId, patientId), inArray(appointments.status, [...STATUS_ATIVOS]), gt(appointments.fim, agora)), { ordem: 'asc', limite: 20 });
// T-1 (Plano 05): o mesmo teto do servidor (RN-16): ativas que ainda vão começar
const podeAgendar = (lista: Consulta[], agora: Date) => lista.filter((c) => c.inicio > agora).length < MAX_CONSULTAS_FUTURAS_PUBLICO;

/**
 * Plano 16 (§4.5, US-194): atendimentos (data e orientação ao paciente — nunca a nota privada, staff_only), avaliações e a
 * próxima consulta, numa transação com o contexto do paciente. auditRead de atendimentos (como orientacoesDoPaciente) e
 * de antropometria (o da leitura única do portal, `avaliacoesParaOPortalNaTransacao`: lista fechada, Plano 21, RN-345); a
 * agenda sem auditRead (P05 D10). Com o peso oculto (RN-203), peso e IMC nem saem do banco e não há gráfico de medida
 * corporal em destaque (G-D16 a). Sem dobras nem densidade (P06 D14); % de gordura só com a opção do consultório.
 */
export async function jornadaDoPaciente(ctx: TenantContext, tenant: TenantAgenda & { mostrarPercGorduraPaciente: boolean }, agora: Date, db: Db = getDb()): Promise<Jornada> {
  const patientId = pacienteDaSessao(ctx, 'jornadaDoPaciente');
  const d = await withTenant(
    ctx,
    async (tx) => {
      const semPeso = await pesoOcultoNaTransacao(tx, patientId);
      const atendimentos = await tx
        .select({ id: consultations.id, data: consultations.data, orientacao: consultations.orientacoesPaciente })
        .from(consultations)
        .where(eq(consultations.patientId, patientId))
        .orderBy(desc(consultations.data));
      if (atendimentos.length) await auditRead(tx, { entidade: 'atendimentos', entidadeId: null, patientId });
      const avaliacoes = (await avaliacoesParaOPortalNaTransacao(tx, patientId, { semPeso, auditar: true })).map((a) => ({
        ...a,
        percGordura: tenant.mostrarPercGorduraPaciente ? a.percGordura : null,
      }));
      return { semPeso, atendimentos, avaliacoes, futuras: await futuras(tx, patientId, agora) };
    },
    db,
  );
  const p = d.futuras[0];
  return montarJornada(
    {
      atendimentos: d.atendimentos,
      avaliacoes: d.avaliacoes,
      proxima: p ? { id: p.id, inicio: p.inicio, modalidade: p.modalidade } : null,
      podeAgendar: podeAgendar(d.futuras, agora),
      percGordura: tenant.mostrarPercGorduraPaciente,
      pesoOculto: d.semPeso,
    },
    agora,
    tenant.fuso,
  );
}

/**
 * RN-202: a mini-jornada da faixa de Hoje, numa transação própria (Hoje usa miniJornadaNaTransacao, dentro de faixaDeHoje,
 * P08-13). Com o peso visível, lê pela leitura única do portal (auditRead de antropometria) e usa só data e peso — sem o
 * peso estimado (Plano 21, RN-345); a fase vai junto só para a regra (variação só na mesma fase), nunca para a resposta; com o peso oculto, não lê a antropometria (conta atendimentos — sem conteúdo, sem
 * auditRead).
 */
export async function miniJornadaDoPaciente(ctx: TenantContext, tenant: TenantAgenda, agora: Date, db: Db = getDb()): Promise<MiniJornada> {
  const patientId = pacienteDaSessao(ctx, 'miniJornadaDoPaciente');
  return withTenant(ctx, (tx) => miniJornadaNaTransacao(tx, patientId, tenant, agora), db);
}

/** P08-13: o mesmo, dentro da transação da faixa de Hoje (faixaDeHoje); o auditRead fica nela. Só numa transação de sessão de paciente (o auditRead sai no nome dela). */
export async function miniJornadaNaTransacao(tx: Tx, patientId: string, tenant: Pick<TenantAgenda, 'fuso'>, agora: Date): Promise<MiniJornada> {
  const semPeso = await pesoOcultoNaTransacao(tx, patientId);
  // a leitura vem da mais recente para a mais antiga; a mini-jornada quer a ordem da data (e do registro) crescente
  const pesos = semPeso
    ? []
    : (await avaliacoesParaOPortalNaTransacao(tx, patientId, { semPeso: false, auditar: true })).reverse().flatMap((a) => (a.pesoKg === null ? [] : [{ data: a.data, valor: a.pesoKg, fase: a.fase }]));
  const [c] = await tx.select({ n: count(), primeira: min(consultations.data) }).from(consultations).where(eq(consultations.patientId, patientId));
  const d = { pesos, atendimentos: c?.n ?? 0, primeira: c?.primeira ?? null, futuras: await futuras(tx, patientId, agora) };
  return miniJornada(
    { pesos: d.pesos, atendimentos: d.atendimentos, primeiroAtendimento: d.primeira, proxima: d.futuras[0] ? { inicio: d.futuras[0].inicio } : null, podeAgendar: podeAgendar(d.futuras, agora) },
    agora,
    tenant.fuso,
  );
}
