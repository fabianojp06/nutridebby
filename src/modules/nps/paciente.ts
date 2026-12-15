import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { npsEnvios, patients } from '@/db/schema';
import { sessaoDePacienteComConta, withTenant, type TenantContext } from '@/db/tenant';
import { idValido } from '@/modules/pacientes/base';
import { validarResposta, type CampoDaResposta } from './regras';

/**
 * PD-135 (RN-NPS-05 a RN-NPS-08): a pesquisa de satisfação no app do paciente — o cartão de Hoje (`pesquisaAberta`), a
 * tela (`pesquisaParaResponder`), a resposta (`responderPesquisa`) e o "Agora não" (`dispensarPesquisa`). Só a sessão de
 * paciente **com conta** (`sessaoDePacienteComConta`, conferida antes do banco; a política `paciente_nps_com_conta` nega a
 * sessão sem login também no banco). Nada daqui devolve a nota ou o motivo gravados: o cartão e a tela leem só id e datas
 * (sem `auditRead`, como o card do questionário, RN-530). A resposta e a dispensa são UPDATEs da própria linha, auditados pelo
 * gatilho (entidade `nps`); o gatilho `nps_envios_regras` confere o prazo pelo relógio do banco e grava as datas.
 * A nota e o motivo nunca vão a log, URL, `<title>` nem mensagem de erro (regra 3): os resultados levam só códigos.
 */

export type PesquisaAberta = { id: string; expiraEm: Date };
export type ResultadoDaPesquisa =
  | { ok: true }
  | { ok: false; motivo: 'pedido'; erros: Partial<Record<CampoDaResposta, string>> }
  | { ok: false; motivo: 'fechada' };

function doPacienteComConta(ctx: TenantContext): string {
  if (!sessaoDePacienteComConta(ctx)) throw new Error('nps: só a sessão do paciente com conta');
  return ctx.patientId!;
}

/** A pesquisa aberta do paciente (no máximo uma: índice nps_envios_uma_aberta), dentro do prazo pelo relógio do banco. */
export async function pesquisaAbertaNaTransacao(tx: Tx, patientId: string): Promise<PesquisaAberta | null> {
  const [p] = await tx
    .select({ id: npsEnvios.id, expiraEm: npsEnvios.expiraEm })
    .from(npsEnvios)
    .where(and(eq(npsEnvios.patientId, patientId), eq(npsEnvios.status, 'enviada'), gt(npsEnvios.expiraEm, sql`now()`)))
    .orderBy(asc(npsEnvios.expiraEm))
    .limit(1);
  return p ?? null;
}

/** RN-NPS-07: o cartão "Pesquisa de satisfação" de Hoje — só id e prazo. */
export async function pesquisaAberta(ctx: TenantContext, deps: { db?: Db } = {}): Promise<PesquisaAberta | null> {
  const patientId = doPacienteComConta(ctx);
  return withTenant(ctx, (tx) => pesquisaAbertaNaTransacao(tx, patientId), deps.db ?? getDb());
}

/** A tela /p/pesquisa: a aberta (id e prazo) ou nenhuma. */
export const pesquisaParaResponder = pesquisaAberta;

/**
 * A mudança do paciente na própria pesquisa: trava o titular `FOR KEY SHARE` (espera o bloqueio em curso, como o gatilho) e
 * faz o UPDATE condicional (`enviada` e dentro do prazo, relógio do banco). Nenhuma linha → `fechada` (respondida em outra
 * aba, dispensada, vencida ou de outro paciente: a RLS esconde, sem dizer qual).
 */
async function mudarNaPesquisa(ctx: TenantContext, envioId: unknown, set: Partial<typeof npsEnvios.$inferInsert>, deps: { db?: Db }): Promise<ResultadoDaPesquisa> {
  const patientId = doPacienteComConta(ctx);
  if (!idValido(envioId)) return { ok: false, motivo: 'fechada' };
  return withTenant(
    ctx,
    async (tx): Promise<ResultadoDaPesquisa> => {
      const [titular] = await tx.select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm }).from(patients).where(eq(patients.id, patientId)).for('key share');
      if (!titular || titular.status !== 'ativo' || titular.anonimizadoEm) return { ok: false, motivo: 'fechada' };
      const feito = await tx
        .update(npsEnvios)
        .set(set)
        .where(and(eq(npsEnvios.id, envioId), eq(npsEnvios.patientId, patientId), eq(npsEnvios.status, 'enviada'), gt(npsEnvios.expiraEm, sql`clock_timestamp()`)))
        .returning({ id: npsEnvios.id });
      return feito.length ? { ok: true } : { ok: false, motivo: 'fechada' };
    },
    deps.db ?? getDb(),
  );
}

/** RN-NPS-06: "Enviar" — a nota (0 a 10) e o motivo opcional (até 500 caracteres), validados antes do banco. */
export async function responderPesquisa(ctx: TenantContext, envioId: unknown, entrada: { nota: unknown; motivo: unknown }, deps: { db?: Db } = {}): Promise<ResultadoDaPesquisa> {
  doPacienteComConta(ctx);
  const v = validarResposta(entrada);
  if (!v.ok) return { ok: false, motivo: 'pedido', erros: v.erros };
  // respondido_em vem do gatilho (relógio do banco)
  return mudarNaPesquisa(ctx, envioId, { status: 'respondida', nota: v.valor.nota, motivo: v.valor.motivo }, deps);
}

/** RN-NPS-08: "Agora não" — a pesquisa sai do app e não volta (a próxima, só depois dos 90 dias). */
export async function dispensarPesquisa(ctx: TenantContext, envioId: unknown, deps: { db?: Db } = {}): Promise<ResultadoDaPesquisa> {
  // dispensado_em vem do gatilho (relógio do banco)
  return mudarNaPesquisa(ctx, envioId, { status: 'dispensada' }, deps);
}
