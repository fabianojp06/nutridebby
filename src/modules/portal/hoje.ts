import { getDb, type Db } from '@/db/client';
import type { TenantRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import type { TenantAgenda } from '@/modules/agenda/consultas';
import { metasDeHojeNaTransacao, type MetaDeHoje } from '@/modules/metas/paciente';
import { questionariosAbertosNaTransacao, type QuestionarioAberto } from '@/modules/questionarios/paciente';
import { jaUsavaOAppNaTransacao } from './acesso';
import { examesVisiveis, temEnvioVisivelNaTransacao } from './exames-enviados';
import { temExameLiberadoNaTransacao } from './exames-liberados';
import { miniJornadaNaTransacao } from './jornada';
import type { MiniJornada } from './jornada-regras';
import { diasComRegistroNaTransacao } from './progresso-dia';
import { pacienteDaSessao } from './sessao';

/**
 * P08-13 (D2 do Plano 16: Hoje = duas transações, o mural e esta): o que a faixa e o aviso de Hoje leem além do mural, numa
 * transação com o contexto do paciente — a mini-jornada (com o auditRead dela), se já abria o app antes de hoje e, com o
 * recebimento de exames desligado, se há envio visível (a seção "Exames", RN-192) ou, sem ele, exame liberado pela
 * nutricionista (Plano 22, RN-386). `hoje` no fuso do tenant.
 * Plano 27 (§4.7, QP-D41): no fim, os questionários abertos do card "Questionário para responder" — só id, data da consulta
 * e prazo, **sem** `auditRead` (RN-530). Plano 27 (T8, RNF-521): depois, as metas do card "Metas de hoje" (`metasDeHoje`,
 * uma consulta indexada, com **um** `auditRead` de `metas` só quando há metas, RN-548) — Hoje continua em duas transações.
 */
export async function faixaDeHoje(
  ctx: TenantContext,
  tenant: TenantAgenda & Pick<TenantRow, 'examesPacienteAtivadoEm'>,
  agora: Date,
  hoje: string,
  db: Db = getDb(),
): Promise<{ mini: MiniJornada; jaUsava: boolean; exames: boolean; questionarios: QuestionarioAberto[]; metas: MetaDeHoje[]; diasComRegistro: string[] }> {
  const patientId = pacienteDaSessao(ctx, 'faixaDeHoje');
  return withTenant(
    ctx,
    async (tx) => ({
      mini: await miniJornadaNaTransacao(tx, patientId, tenant, agora),
      jaUsava: await jaUsavaOAppNaTransacao(tx, patientId, hoje),
      exames: await examesVisiveis(
        tenant,
        () => temEnvioVisivelNaTransacao(tx, patientId),
        () => temExameLiberadoNaTransacao(tx, patientId),
      ),
      questionarios: await questionariosAbertosNaTransacao(tx, patientId, agora),
      metas: await metasDeHojeNaTransacao(tx, patientId),
      // Plano 16 (RN-222): só datas dos registros, para a sequência do cartão de progresso
      diasComRegistro: await diasComRegistroNaTransacao(tx, patientId, tenant.fuso, hoje),
    }),
    db,
  );
}
