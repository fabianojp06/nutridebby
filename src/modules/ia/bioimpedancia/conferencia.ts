import { and, desc, eq, gt, isNotNull } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { iaTarefas, storedFiles, tenants, type IaTarefaRow } from '@/db/schema';
import { TenantContextError, withTenant, type TenantContext } from '@/db/tenant';
import { signFileUrl } from '@/lib/signed-url';
import { carregarPacienteParaEscrita, idValido } from '@/modules/pacientes/base';
import { auditRead } from '@/modules/plataforma/audit';
import type { MotivoFalha, StatusTarefa } from '../constantes';
import { estornar, marcarIncerto } from '../cota';
import type { ResultadoBioimpedancia } from '../tipos';
import { leituraBiaLiberada } from './liberacao';

/**
 * Plano 21B (RN-644, RN-664, RN-655): o encerramento da importação do relatório da balança — a tarefa de IA é a dona do
 * relatório pendente (`laudo_path`) até a avaliação ser salva (o ponteiro passa para o laudo da avaliação) ou o relatório
 * ser solto. `travarImportacao` e `encerrarImportacao` (PR 1); `abrirLeituraBia`, `descartarLeituraBia` e `relatorioPendente` (PR 2, T6).
 *
 * ORDEM DE TRAVAS ÚNICA (LB-D30): paciente → tenant → tarefa, em todo caminho que mexe na tarefa dona do relatório (pedido,
 * portão, gravação do resultado, "Salvar", "Remover", "Tentar de novo", varredura, anonimização, rede). Quem chama trava o
 * PACIENTE antes (FOR UPDATE; `carregarPacienteParaEscrita` onde o bloqueio importa, nada na varredura, na rede e na
 * anonimização, que lidam com bloqueado). NUNCA `cancelarTarefas` para encerrar uma importação: ele cancela só `na_fila` e
 * `pronta`, trava a tarefa depois de outras e não solta o ponteiro.
 */
export type TarefaBia = IaTarefaRow & { laudoPath: string };

/** Dentro de withTenant, depois de travar o paciente: tenant `FOR NO KEY UPDATE` → a tarefa `FOR UPDATE` (do paciente, do tipo, com relatório). */
export async function travarImportacao(tx: Tx, o: { tenantId: string; patientId: string; tarefaId: string }): Promise<TarefaBia | null> {
  await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, o.tenantId)).for('no key update');
  const [t] = await tx
    .select()
    .from(iaTarefas)
    .where(and(eq(iaTarefas.id, o.tarefaId), eq(iaTarefas.patientId, o.patientId), eq(iaTarefas.tipo, 'leitura_bioimpedancia'), isNotNull(iaTarefas.laudoPath)))
    .for('update');
  return (t as TarefaBia | undefined) ?? null;
}

/**
 * Como `travarImportacao`, mas acha a tarefa mesmo SEM ponteiro (o "Salvar" precisa distinguir a tarefa de outro paciente
 * ou tipo — ignorada — da do próprio paciente cujo relatório já saiu — `indisponivel`, RN-670). Tenant `FOR NO KEY UPDATE` →
 * tarefa `FOR UPDATE` (RN-664: o paciente já está travado por quem chama).
 */
export async function travarTarefaBia(tx: Tx, o: { tenantId: string; patientId: string; tarefaId: string }): Promise<IaTarefaRow | null> {
  await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, o.tenantId)).for('no key update');
  const [t] = await tx
    .select()
    .from(iaTarefas)
    .where(and(eq(iaTarefas.id, o.tarefaId), eq(iaTarefas.patientId, o.patientId), eq(iaTarefas.tipo, 'leitura_bioimpedancia')))
    .for('update');
  return t ?? null;
}

const FINAIS = new Set(['falhou', 'aplicada', 'descartada', 'expirada', 'cancelada']);

/**
 * Molde do ramo `semAutorizacao` de `expirarTarefasDoTenant`, sempre num UPDATE só com `laudo_path := null` (o CHECK
 * `ia_tarefas_bia_com_laudo` recusa `na_fila`/`processando`/`pronta` sem ponteiro, por isso o estado muda junto):
 * - `na_fila` → `cancelada` e a reserva estornada;
 * - `processando` → `cancelada`; com `enviado_em` a reserva fica como custo (resultado incerto), sem ele é estornada;
 * - `pronta` → `aplicada` com `linhas_aplicadas` (só o "Salvar", com `aplicadas > 0`) ou `descartada`; o resultado esvaziado;
 * - estados finais: só o ponteiro vai a nulo (o estado e o conteúdo já esvaziado ficam).
 */
export async function encerrarImportacao(
  tx: Tx,
  t: TarefaBia,
  o: { agora: Date; por: string | null; aplicadas?: number },
): Promise<{ status: IaTarefaRow['status']; estornou: boolean; incerta: boolean }> {
  if (FINAIS.has(t.status)) {
    await tx.update(iaTarefas).set({ laudoPath: null, updatedAt: o.agora }).where(eq(iaTarefas.id, t.id));
    return { status: t.status, estornou: false, incerta: false };
  }
  const esvaziar = { resultado: null, parametros: null, encerradoEm: o.agora, encerradoPor: o.por, updatedAt: o.agora, laudoPath: null } as const;
  if (t.status === 'pronta') {
    const aplicada = (o.aplicadas ?? 0) > 0;
    await tx
      .update(iaTarefas)
      .set(aplicada ? { ...esvaziar, status: 'aplicada', linhasAplicadas: o.aplicadas } : { ...esvaziar, status: 'descartada' })
      .where(eq(iaTarefas.id, t.id));
    return { status: aplicada ? 'aplicada' : 'descartada', estornou: false, incerta: false };
  }
  // na_fila ou processando
  await tx.update(iaTarefas).set({ ...esvaziar, status: 'cancelada' }).where(eq(iaTarefas.id, t.id));
  if (t.status === 'processando' && t.enviadoEm) {
    await marcarIncerto(tx, t.id, o.agora);
    return { status: 'cancelada', estornou: false, incerta: true };
  }
  await estornar(tx, t.id, o.agora);
  return { status: 'cancelada', estornou: true, incerta: false };
}

function assertNutri(ctx: TenantContext, oQue: string): void {
  // RN-640: numa sessão de paciente, o staff_only de ia_tarefas devolveria vazio em silêncio
  if (ctx.role !== 'nutri') throw new TenantContextError(`${oQue} é só da sessão da nutricionista`);
}

export type LeituraBiaAberta = { tarefaId: string; resultado: ResultadoBioimpedancia; formato: 'pdf' | 'jpg' | 'png'; urlImagem: string | null; expiraEm: Date };

/**
 * US-641 "Ver valores lidos" (RN-649): abrir a sugestão é LEITURA de dado de saúde — `auditRead` (entidade `ia`) na mesma
 * transação, só quando devolve (uma vez por abertura). Devolve também a URL assinada de 5 minutos da imagem do relatório
 * (a tela a usa no `<img>` sem nova auditoria; PDF → `null`: abre pela rota, que audita). Só `pronta` e não vencida, do
 * paciente da URL, tipo `leitura_bioimpedancia` e com o relatório ainda da tarefa; senão `null`, sem `auditRead`.
 */
export async function abrirLeituraBia(ctx: TenantContext, patientId: string, tarefaId: string, db: Db = getDb(), agora: Date = new Date()): Promise<LeituraBiaAberta | null> {
  assertNutri(ctx, 'abrir a leitura do relatório da balança');
  if (!idValido(patientId) || !idValido(tarefaId) || !leituraBiaLiberada()) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [t] = await tx
        .select({ t: iaTarefas, mime: storedFiles.mime })
        .from(iaTarefas)
        .innerJoin(storedFiles, eq(storedFiles.caminho, iaTarefas.laudoPath))
        .where(
          and(eq(iaTarefas.id, tarefaId), eq(iaTarefas.patientId, patientId), eq(iaTarefas.tipo, 'leitura_bioimpedancia'), eq(iaTarefas.status, 'pronta'), gt(iaTarefas.expiraEm, agora)),
        );
      const r = t?.t.resultado;
      if (!t || !t.t.laudoPath || !t.t.expiraEm || !r || !('tipo' in r) || r.tipo !== 'bioimpedancia') return null;
      const formato = t.mime === 'application/pdf' ? 'pdf' : t.mime === 'image/png' ? 'png' : 'jpg';
      await auditRead(tx, { entidade: 'ia', entidadeId: t.t.id, patientId });
      return { tarefaId: t.t.id, resultado: r, formato, urlImagem: formato === 'pdf' ? null : signFileUrl(t.t.laudoPath), expiraEm: t.t.expiraEm };
    },
    db,
  );
}

/**
 * US-642 "Descartar a sugestão": a tarefa `pronta` vira `descartada` e é esvaziada; o relatório CONTINUA com a tarefa (será
 * anexado quando a avaliação for salva). Travas paciente → tenant → tarefa (RN-664; paciente bloqueado → erro do paciente).
 * Devolve `false` se a tarefa já não está `pronta` (outra aba salvou, descartou ou a sugestão venceu).
 */
export async function descartarLeituraBia(ctx: TenantContext, patientId: string, tarefaId: string, deps: { db?: Db; agora?: Date } = {}): Promise<boolean> {
  assertNutri(ctx, 'descartar a leitura do relatório da balança');
  if (!idValido(patientId) || !idValido(tarefaId)) return false;
  const agora = deps.agora ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      await carregarPacienteParaEscrita(tx, patientId);
      const t = await travarImportacao(tx, { tenantId: ctx.tenantId, patientId, tarefaId });
      if (!t || t.status !== 'pronta') return false;
      await tx
        .update(iaTarefas)
        .set({ status: 'descartada', resultado: null, parametros: null, encerradoEm: agora, encerradoPor: ctx.actorUserId ?? null, updatedAt: agora })
        .where(eq(iaTarefas.id, t.id));
      return true;
    },
    deps.db ?? getDb(),
  );
}

export type RelatorioPendente = { tarefaId: string; criadoEm: Date; status: StatusTarefa; motivo: MotivoFalha | null };

/** "Retomar": o relatório importado ainda pendente do paciente (só id, data, situação e motivo), sem `auditRead` (RN-659). */
export async function relatorioPendente(ctx: TenantContext, patientId: string, db: Db = getDb()): Promise<RelatorioPendente | null> {
  assertNutri(ctx, 'retomar o relatório da balança');
  if (!idValido(patientId)) return null;
  const [t] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ id: iaTarefas.id, criadoEm: iaTarefas.criadoEm, status: iaTarefas.status, erro: iaTarefas.erro })
        .from(iaTarefas)
        .where(and(eq(iaTarefas.patientId, patientId), eq(iaTarefas.tipo, 'leitura_bioimpedancia'), isNotNull(iaTarefas.laudoPath)))
        .orderBy(desc(iaTarefas.criadoEm))
        .limit(1),
    db,
  );
  return t ? { tarefaId: t.id, criadoEm: t.criadoEm, status: t.status as StatusTarefa, motivo: (t.erro as MotivoFalha | null) ?? null } : null;
}

/**
 * "Abrir o relatório" pendente (RN-649, RN-659): a URL assinada de 5 minutos do arquivo que a tarefa guarda, com `auditRead`
 * (entidade `ia`) só quando devolve. Paciente da URL, tipo e ponteiro não conferem → `null`, sem `auditRead`.
 */
export async function urlDoRelatorioPendente(ctx: TenantContext, patientId: string, tarefaId: string, db: Db = getDb()): Promise<string | null> {
  assertNutri(ctx, 'abrir o relatório da balança');
  if (!idValido(patientId) || !idValido(tarefaId)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [t] = await tx
        .select({ caminho: iaTarefas.laudoPath })
        .from(iaTarefas)
        .where(and(eq(iaTarefas.id, tarefaId), eq(iaTarefas.patientId, patientId), eq(iaTarefas.tipo, 'leitura_bioimpedancia'), isNotNull(iaTarefas.laudoPath)));
      if (!t?.caminho) return null;
      await auditRead(tx, { entidade: 'ia', entidadeId: tarefaId, patientId });
      return signFileUrl(t.caminho);
    },
    db,
  );
}
