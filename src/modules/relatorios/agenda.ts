import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { withTenant, type TenantContext } from '@/db/tenant';
import type { Tx } from '@/db/client';
import { fecharLeitura, porMes, prepararSecao, type DepsRel, type Limites, type OpcoesRel, type TenantRel } from './comum';
import type { Periodo } from './periodo';
import type { LinhaAgenda, RelAgenda } from './tipos';

/**
 * US-483 (RN-490), numa consulta a `appointments` (pelo `appointments_inicio_idx`), por mês de `inicio` no fuso:
 * - "Marcadas" = não canceladas e não `solicitada` (o pedido do paciente ainda sem resposta não é consulta marcada; Plano 23,
 *   RN-423, como as métricas do admin na 0131; code review do PR 1), o mesmo "Consultas do mês" do Início
 *   (`indicadoresDaAgendaNaTransacao`, CS-482) — o Início ainda conta `solicitada` e o 23 o alinha;
 * - "Faltas" e "iniciadas" (não canceladas com `inicio` até agora) dão a "Taxa de faltas" com a conta do Início
 *   (`taxaDeFaltas`, formatada pela tela com `textoTaxa`);
 * - canceladas pelo paciente e pelo consultório (`nutri`); as do `sistema` (exclusão LGPD) em coluna nenhuma;
 * - "Marcadas pelo paciente" = `origem = 'paciente'`, não canceladas;
 * - "Retornos" = marcadas de paciente que já tinha consulta realizada antes do `inicio` ou atendimento registrado em dia
 *   anterior (RN-488; a primeira consulta da vida não conta), por `exists` nos índices por paciente
 *   (`appointments_paciente_idx`, `consultations_paciente_data_idx`).
 * Nenhum nome, nenhum `auditRead`. Plano 23 (T11a): "Canceladas pelo paciente" inclui `pedido_desistido`; `pedido_recusado` e
 * `pedido_vencido` ficam em coluna nenhuma; o filtro de local (RN-482) recorta as consultas; as previsões de retorno
 * (RN-490) vêm de `previsoesDoPeriodo`. Na sessão da recepção (RN-510), "Retornos" e as previsões vêm das funções
 * `SECURITY DEFINER` (T11b), nunca de `consultations`.
 */
export async function relatorioAgenda(ctx: TenantContext, tenant: TenantRel, p: Periodo, o: OpcoesRel, deps: DepsRel<RelAgenda> = {}): Promise<RelAgenda> {
  const lim = prepararSecao(ctx, tenant, 'agenda', p, o);
  const agora = deps.agora ?? new Date();
  const recepcao = ctx.role === 'recepcao';
  // RN-482 (Fase B): as consultas do local
  const noLocal = o.localId ? sql` and a.local_id = ${o.localId}` : sql``;
  // RN-490, RN-510 (RE-D27): na sessão da recepção `consultations` é negada (o `exists` voltaria vazio e todo retorno viraria
  // "primeira"): o selo de retorno de cada consulta vem de `app_retorno_das_consultas` (SECURITY DEFINER, só o id e o booleano)
  const ehRetorno = recepcao
    ? sql`a.id in (select appointment_id from app_retorno_das_consultas(${lim.primeiroDia}::date, ${lim.ultimoDia}::date) where retorno)`
    : sql`(
                     exists (
                       select 1 from appointments b
                       where b.tenant_id = a.tenant_id and b.patient_id = a.patient_id and b.status = 'realizada' and b.inicio < a.inicio
                     ) or exists (
                       select 1 from consultations c
                       where c.tenant_id = a.tenant_id and c.patient_id = a.patient_id and c.data < (a.inicio at time zone ${tenant.fuso})::date
                     )
                   )`;
  return withTenant(
    ctx,
    async (tx) => {
      const { rows } = await tx.execute<Omit<LinhaAgenda, 'retornosPrevistos' | 'previstosComConsulta'>>(sql`
        select mes,
               count(*) filter (where ativa)::int as "marcadas",
               count(*) filter (where status = 'realizada')::int as "realizadas",
               count(*) filter (where status = 'faltou')::int as "faltas",
               count(*) filter (where ativa and inicio <= ${agora})::int as "iniciadas",
               count(*) filter (where status = 'cancelada' and cancelado_por in ('paciente', 'pedido_desistido'))::int as "canceladasPaciente",
               count(*) filter (where status = 'cancelada' and cancelado_por = 'nutri')::int as "canceladasConsultorio",
               count(*) filter (where ativa and origem = 'paciente')::int as "marcadasPeloPaciente",
               count(*) filter (where retorno)::int as "retornos"
        from (
          select to_char(a.inicio at time zone ${tenant.fuso}, 'YYYY-MM') as mes, a.status, a.cancelado_por, a.origem, a.inicio,
                 a.status not in ('cancelada', 'solicitada') as ativa,
                 case when a.status in ('cancelada', 'solicitada') then false else ${ehRetorno} end as retorno
          from appointments a
          where a.tenant_id = ${ctx.tenantId} and a.inicio >= ${lim.inicio} and a.inicio < ${lim.fim}${noLocal}
        ) x
        group by mes`);
      const zero = { marcadas: 0, realizadas: 0, faltas: 0, iniciadas: 0, canceladasPaciente: 0, canceladasConsultorio: 0, marcadasPeloPaciente: 0, retornos: 0 };
      const previsoes = o.localId ? null : await previsoesDoPeriodo(tx, ctx, tenant.fuso, lim);
      return fecharLeitura(
        tx,
        {
          meses: porMes(p.meses, rows, (mes, r) => ({
            ...zero,
            ...r,
            mes,
            // a previsão de retorno não tem local (RN-430): com o filtro, "—"
            retornosPrevistos: previsoes ? (previsoes.get(mes)?.previstos ?? 0) : null,
            previstosComConsulta: previsoes ? (previsoes.get(mes)?.comConsulta ?? 0) : null,
          })),
        },
        deps,
      );
    },
    deps.db ?? getDb(),
  );
}

/**
 * RN-490 (Fase B): "Retornos previstos" = pacientes cuja previsão do último atendimento com previsão cai no mês, e "Previstos com
 * consulta marcada" = desses, os que têm consulta marcada (como "Marcadas": nem cancelada nem pedido) entre a data da previsão
 * menos 30 dias e o fim do mês. Sessão `nutri`: `consultations` direto; sessão `recepcao` (RN-510): só pela função
 * `app_previsoes_de_retorno`, que devolve o paciente visível e a data (nunca o atendimento). Só ids e datas: sem nome, sem
 * `auditRead`. Período de no máximo 12 meses (a função aceita 13).
 */
async function previsoesDoPeriodo(tx: Tx, ctx: TenantContext, fuso: string, lim: Limites): Promise<Map<string, { previstos: number; comConsulta: number }>> {
  const previstas =
    ctx.role === 'recepcao'
      ? sql`select patient_id, previsto_em from app_previsoes_de_retorno(${lim.primeiroDia}::date, ${lim.ultimoDia}::date)`
      : sql`select distinct on (c.patient_id) c.patient_id, c.retorno_previsto_em as previsto_em
            from consultations c
            where c.tenant_id = ${ctx.tenantId} and c.retorno_previsto_em is not null
            order by c.patient_id, c.data desc, c.created_at desc, c.id desc`;
  const { rows } = await tx.execute<{ mes: string; previstos: number; com_consulta: number }>(sql`
    with previstas as (${previstas})
    select to_char(pr.previsto_em, 'YYYY-MM') as mes,
           count(*)::int as previstos,
           count(*) filter (where exists (
             select 1 from appointments a
             where a.tenant_id = ${ctx.tenantId} and a.patient_id = pr.patient_id and a.status not in ('cancelada', 'solicitada')
               and a.inicio >= (pr.previsto_em::timestamp - interval '30 days') at time zone ${fuso}
               and a.inicio < ((date_trunc('month', pr.previsto_em) + interval '1 month')::timestamp) at time zone ${fuso}
           ))::int as com_consulta
    from previstas pr
    where pr.previsto_em >= ${lim.primeiroDia}::date and pr.previsto_em <= ${lim.ultimoDia}::date
    group by 1`);
  return new Map(rows.map((r) => [r.mes, { previstos: r.previstos, comConsulta: r.com_consulta }]));
}

/** A taxa do Início (faltas ÷ não canceladas já iniciadas); sem iniciada, sem taxa (a tela mostra "Sem dados"). */
export function taxaDeFaltas(l: Pick<LinhaAgenda, 'faltas' | 'iniciadas'>): number | null {
  return l.iniciadas ? l.faltas / l.iniciadas : null;
}
