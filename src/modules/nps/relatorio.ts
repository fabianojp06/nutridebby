import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { withTenant, type TenantContext } from '@/db/tenant';
import { auditRead } from '@/modules/plataforma/audit';
import { fecharLeitura, porMes, prepararSecao, type DepsRel, type OpcoesRel, type TenantRel } from '@/modules/relatorios/comum';
import type { Periodo } from '@/modules/relatorios/periodo';
import type { LinhaRespostaNps, RelNps } from '@/modules/relatorios/tipos';
import { LISTA_LIMITE, MSG_NPS } from './constantes';
import { calcularNps } from './regras';

/**
 * PD-135 (RN-NPS-10 a RN-NPS-12): Relatórios › Satisfação (NPS), só da nutricionista — `prepararSecao` recusa a recepção (a
 * seção fica fora de `secoesPermitidas` dela) antes da transação, e a RLS nega `nps_envios` a ela (`recepcao_negada`).
 *
 * - Resumo e meses: as respostas pelo mês de `respondido_em` no fuso do consultório; as enviadas pelo de `enviado_em`; as
 *   dispensadas pelo de `dispensado_em`; as vencidas pelo de `expira_em`. NPS = % promotores − % detratores (`calcularNps`).
 * - Respostas: as mais recentes primeiro (até `LISTA_LIMITE`), com o nome exibido (social, se houver) e o de registro; do
 *   titular anonimizado, "Paciente anonimizado" e sem motivo (o motivo já foi a nulo na anonimização; aqui, falha fechada).
 * - Regra 8: a lista devolve o motivo (texto livre do paciente) — grava **um** `auditRead` por visualização da lista (entidade
 *   `nps`, `entidade_id` = `lista|{de}..{ate}`, sem paciente: lista de vários titulares, molde do "um de lista" do
 *   questionário e das metas; revisão independente do PD-135: um `ler` por resposta, até 500 a cada filtro, pesaria no
 *   audit_log), na transação da leitura e só com resposta na lista. O CSV e a impressão gravam também o `exportar` por paciente
 *   da lista (`exportacaoNaLeitura`, `relatorios/registro.ts`), que aparece no Histórico de acessos de cada um.
 * - Sem filtro de local (a pesquisa não tem local): `o.localId` é ignorado. Nenhum dado daqui vai a log.
 */
export async function relatorioNps(ctx: TenantContext, tenant: TenantRel, p: Periodo, o: OpcoesRel, deps: DepsRel<RelNps> = {}): Promise<RelNps> {
  const lim = prepararSecao(ctx, tenant, 'nps', p, { ...o, localId: null });
  return withTenant(
    ctx,
    async (tx): Promise<RelNps> => {
      const { rows: meses } = await tx.execute<{ mes: string; respostas: number; promotores: number; neutros: number; detratores: number }>(sql`
        select to_char(respondido_em at time zone ${tenant.fuso}, 'YYYY-MM') as mes,
               count(*)::int as respostas,
               count(*) filter (where nota >= 9)::int as promotores,
               count(*) filter (where nota between 7 and 8)::int as neutros,
               count(*) filter (where nota <= 6)::int as detratores
        from nps_envios
        where tenant_id = ${ctx.tenantId} and status = 'respondida' and respondido_em >= ${lim.inicio} and respondido_em < ${lim.fim}
        group by 1`);
      const {
        rows: [outras],
      } = await tx.execute<{ enviadas: number; dispensadas: number; expiradas: number }>(sql`
        select count(*) filter (where enviado_em >= ${lim.inicio} and enviado_em < ${lim.fim})::int as enviadas,
               count(*) filter (where status = 'dispensada' and dispensado_em >= ${lim.inicio} and dispensado_em < ${lim.fim})::int as dispensadas,
               count(*) filter (where status = 'expirada' and expira_em >= ${lim.inicio} and expira_em < ${lim.fim})::int as expiradas
        from nps_envios
        where tenant_id = ${ctx.tenantId}`);
      const { rows: lidas } = await tx.execute<{ id: string; patientId: string; nomeExibido: string; nomeRegistro: string; anonimizado: boolean; dia: string; nota: number; motivo: string | null }>(sql`
        select e.id, e.patient_id as "patientId", coalesce(pc.nome_social, p.nome) as "nomeExibido", p.nome as "nomeRegistro",
               (p.anonimizado_em is not null) as anonimizado,
               to_char(e.respondido_em at time zone ${tenant.fuso}, 'YYYY-MM-DD') as dia, e.nota::int as nota, e.motivo
        from nps_envios e
        join patients p on p.tenant_id = e.tenant_id and p.id = e.patient_id
        left join patient_cadastro pc on pc.tenant_id = p.tenant_id and pc.patient_id = p.id
        where e.tenant_id = ${ctx.tenantId} and e.status = 'respondida' and e.respondido_em >= ${lim.inicio} and e.respondido_em < ${lim.fim}
        order by e.respondido_em desc, e.id
        limit ${LISTA_LIMITE + 1}`);
      const respostas: LinhaRespostaNps[] = lidas.slice(0, LISTA_LIMITE).map((r) =>
        r.anonimizado ? { ...r, nomeExibido: MSG_NPS.relatorio.anonimizado, nomeRegistro: MSG_NPS.relatorio.anonimizado, motivo: null } : r,
      );
      // regra 8: a lista devolve o motivo (texto livre do paciente) — um `ler` por visualização da lista, com o período
      if (respostas.length) await auditRead(tx, { entidade: 'nps', entidadeId: `lista|${p.de}..${p.ate}`, patientId: null });
      const conta = (r: { respostas: number; promotores: number; neutros: number; detratores: number }) => ({ ...r, nps: calcularNps(r) });
      const porMesDoPeriodo = porMes(p.meses, meses, (mes, r) => ({ mes, ...conta({ respostas: r?.respostas ?? 0, promotores: r?.promotores ?? 0, neutros: r?.neutros ?? 0, detratores: r?.detratores ?? 0 }) }));
      const soma = (k: 'respostas' | 'promotores' | 'neutros' | 'detratores') => porMesDoPeriodo.reduce((a, m) => a + m[k], 0);
      const total = conta({ respostas: soma('respostas'), promotores: soma('promotores'), neutros: soma('neutros'), detratores: soma('detratores') });
      return fecharLeitura(
        tx,
        { resumo: { ...total, enviadas: outras.enviadas, dispensadas: outras.dispensadas, expiradas: outras.expiradas }, meses: porMesDoPeriodo, respostas, limitada: lidas.length > LISTA_LIMITE },
        deps,
      );
    },
    deps.db ?? getDb(),
  );
}
