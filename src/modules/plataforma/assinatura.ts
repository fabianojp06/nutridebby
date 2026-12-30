import { eq, sql } from 'drizzle-orm';
import type { Db, Queryable, Tx } from '@/db/client';
import { adminActions, tenants } from '@/db/schema';
import { diaDoCiclo, FUSO_DA_COBRANCA, type SituacaoDoCiclo } from '@/modules/assinatura/maquina';
import { MSG_ASSINATURA, preencher } from '@/modules/assinatura/textos';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { CATALOGO, LIMITE_PACIENTES_ESSENCIAL, PLANOS, type EstadoAssinatura, type Plano } from '@/modules/planos/catalogo';
import { MSG_CONTA_NAO_ENCONTRADA } from './tenant-status';

/** Na Entrega 1 a admin só grava estes três estados; os demais (teste, em_atraso, so_exportar, encerrada) são da Entrega 2. */
export const ESTADOS_DA_ADMIN = ['isenta', 'ativa', 'pausada'] as const;
export type EstadoDaAdmin = (typeof ESTADOS_DA_ADMIN)[number];

/**
 * E2-09 (revisão): o valor do formulário da admin para "não mudar a situação" de uma conta do ciclo (teste, em atraso, só
 * exportar, encerrada): só o plano muda. Sem ele, o select caía na primeira opção ("Isenta") e um "Salvar" tirava a conta
 * do ciclo.
 */
export const MANTER_A_SITUACAO = 'manter';

export const MSG_ESCOLHA_O_PLANO = 'Escolha o plano da conta ativa.';

/** Decisão 27 (rev. 2): o job que apaga a assinatura do cartão no Asaas, enfileirado na transação (padrão: `boss.send` com `fromDrizzle(tx)`). */
export type DepsDaAssinatura = { enfileirarCancelamento?: (job: { tenantId: string; assinaturaId: string }, tx: Tx) => Promise<unknown> };

async function enfileirarCancelamentoPadrao(job: { tenantId: string; assinaturaId: string }, tx: Tx): Promise<void> {
  const [{ fromDrizzle }, { getBoss }] = await Promise.all([import('pg-boss'), import('@/jobs/boss')]);
  const id = await (await getBoss()).send('asaas-assinatura-cancelar', job, { db: fromDrizzle(tx, sql) });
  if (!id) throw new Error('A fila asaas-assinatura-cancelar recusou o job');
}

export type EntradaDeAssinatura = { adminUserId: string; tenantId: string; estado: EstadoDaAdmin | typeof MANTER_A_SITUACAO; plano: Plano | null; agora?: Date };

/** E2-08: os estados do ciclo que a pausa guarda (CHECK `tenants_pausa_de_valida`); a retomada volta para eles. */
const ESTADOS_QUE_PAUSAM: readonly string[] = ['teste', 'ativa', 'em_atraso', 'so_exportar'];

/** Mensagem fixa do RAISE de `app_tenants_assinatura_da_admin` (0172) na entrada no plano Essencial com mais de 30 ativos. */
const MENSAGEM_DO_ESSENCIAL = 'o plano Essencial não comporta os pacientes ativos do consultório';

/** O P0001 do gatilho do Essencial em qualquer nível da cadeia de `cause` (o Drizzle embrulha o erro do pg). */
function ehRecusaDoEssencial(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; e && typeof e === 'object' && i < 5; i++) {
    const pg = e as { code?: unknown; message?: unknown; cause?: unknown };
    if (pg.code === 'P0001' && pg.message === MENSAGEM_DO_ESSENCIAL) return true;
    e = pg.cause;
  }
  return false;
}

/**
 * Pacientes ativos do consultório, para a admin (contexto vazio), que não lê a tabela dos pacientes (RLS): só o número, pela função
 * `app_pacientes_ativos_do_tenant` (0172, SECURITY DEFINER).
 */
export async function pacientesAtivosDoConsultorio(q: Queryable, tenantId: string): Promise<number> {
  const r = await q.execute<{ n: number }>(sql`select app_pacientes_ativos_do_tenant(${tenantId}::uuid) as n`);
  return Number(r.rows[0]?.n ?? 0);
}

/** O texto da recusa do Essencial com a contagem atual (Decisão 11 a, spec §12.8). */
export async function erroDoEssencial(q: Queryable, tenantId: string): Promise<string> {
  const n = await pacientesAtivosDoConsultorio(q, tenantId);
  return preencher(MSG_ASSINATURA.erroEssencial, { n, resto: Math.max(1, n - LIMITE_PACIENTES_ESSENCIAL) });
}

/**
 * Planos e Cobrança (E1-07): a admin marca a situação e o plano do consultório. `isenta` grava plano nulo (a tela não mostra
 * um plano que não vale); `ativa` exige plano; `pausada` aceita com ou sem. A data do estado só muda quando o estado muda.
 * Só `tenants` e `admin_actions` (nenhuma tabela 🔒); transação no contexto vazio, como `definirIaLiberada`.
 *
 * E2-08: `isenta` grava a marca da admin (Decisão 3) e os outros estados a apagam. (rev.) Lê o tenant `FOR NO KEY UPDATE` antes de
 * calcular a pausa (o motor trava a mesma linha; `FOR UPDATE` travaria a chave estrangeira do cadastro de paciente, 40P01, E2-09). Pausar a partir de um estado do ciclo guarda de onde veio e o dia do ciclo
 * (no atraso, os dias desde o vencimento) e mantém o plano da conta quando o formulário vem sem plano; pausar de novo a conta
 * pausada mantém o ciclo guardado; sair de `pausada` limpa os campos da pausa (CHECK `tenants_pausa_coerente`). A entrada no
 * Essencial com mais de 30 ativos vira o erro com a contagem.
 */
export async function definirAssinatura(db: Db, input: EntradaDeAssinatura, deps: DepsDaAssinatura = {}): Promise<{ ok: true } | { erro: string; codigo?: 'essencial' }> {
  const { adminUserId, tenantId } = input;
  if (input.estado !== MANTER_A_SITUACAO && !(ESTADOS_DA_ADMIN as readonly string[]).includes(input.estado)) return { erro: 'Situação inválida.' };
  if (input.plano !== null && !(PLANOS as readonly string[]).includes(input.plano)) return { erro: 'Plano inválido.' };
  if (input.estado === 'ativa' && input.plano === null) return { erro: MSG_ESCOLHA_O_PLANO };
  const agora = input.agora ?? new Date();
  try {
    return await db.transaction(async (tx): Promise<{ ok: true } | { erro: string }> => {
      const [t] = await tx
        .select({
          estado: tenants.assinaturaEstado,
          estadoEm: tenants.assinaturaEstadoEm,
          periodoFim: tenants.assinaturaPeriodoFim,
          cicloRef: tenants.assinaturaCicloRef,
          plano: tenants.plano,
          pausaDe: tenants.assinaturaPausaDe,
          pausaDias: tenants.assinaturaPausaDias,
          asaasAssinaturaId: tenants.asaasAssinaturaId,
        })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .for('no key update');
      if (!t) return { erro: MSG_CONTA_NAO_ENCONTRADA };
      // E2-09: "manter" numa conta do ciclo só troca o plano (estado, data, pausa e marca da isenção ficam); num estado da
      // admin, vale como escolher o próprio estado
      if (input.estado === MANTER_A_SITUACAO && !(ESTADOS_DA_ADMIN as readonly string[]).includes(t.estado)) {
        await tx.update(tenants).set({ plano: input.plano, updatedAt: agora }).where(eq(tenants.id, tenantId));
        await tx.insert(adminActions).values({ adminUserId, acao: 'definir_assinatura', alvoTenantId: tenantId, origem: 'admin' });
        return { ok: true as const };
      }
      const estado = (input.estado === MANTER_A_SITUACAO ? t.estado : input.estado) as EstadoDaAdmin;
      if (estado === 'ativa' && input.plano === null) return { erro: MSG_ESCOLHA_O_PLANO };
      const doCiclo = ESTADOS_QUE_PAUSAM.includes(t.estado);
      let plano: string | null = estado === 'isenta' ? null : input.plano;
      let pausaDe: string | null = null;
      let pausaDias: number | null = null;
      if (estado === 'pausada') {
        if (doCiclo) {
          const s: SituacaoDoCiclo = { estado: t.estado as EstadoAssinatura, estadoEm: t.estadoEm, periodoFim: t.periodoFim, cicloRef: t.cicloRef, renovacaoCancelada: false };
          pausaDe = t.estado;
          pausaDias = Math.max(0, diaDoCiclo(s, hojeNoFuso(FUSO_DA_COBRANCA, agora)));
          plano ??= t.plano;
        } else if (t.estado === 'pausada') {
          pausaDe = t.pausaDe;
          pausaDias = t.pausaDias;
          plano ??= t.plano;
        }
      }
      await tx
        .update(tenants)
        .set({
          plano,
          assinaturaEstado: estado,
          ...(t.estado !== estado ? { assinaturaEstadoEm: agora } : {}),
          assinaturaPausaDe: pausaDe,
          assinaturaPausaDias: pausaDias,
          assinaturaIsentaPelaAdmin: estado === 'isenta',
          updatedAt: agora,
        })
        .where(eq(tenants.id, tenantId));
      await tx.insert(adminActions).values({ adminUserId, acao: 'definir_assinatura', alvoTenantId: tenantId, origem: 'admin' });
      // Decisão 27 (rev. 2): isenta ou pausada não é cobrada; a assinatura do Asaas sai na mesma transação (a retomada recria pela renovação)
      if (t.asaasAssinaturaId && (estado === 'isenta' || estado === 'pausada')) {
        await (deps.enfileirarCancelamento ?? enfileirarCancelamentoPadrao)({ tenantId, assinaturaId: t.asaasAssinaturaId }, tx);
      }
      return { ok: true as const };
    });
  } catch (err) {
    if (ehRecusaDoEssencial(err)) return { erro: await erroDoEssencial(db, tenantId), codigo: 'essencial' };
    throw err;
  }
}

/**
 * E2-08: a admin retoma o ciclo de uma conta pausada a partir de um estado do ciclo. O estado volta ao de antes da pausa,
 * com o dia do ciclo de quando pausou: `assinatura_estado_em = agora − pausa_dias` (no atraso, também
 * `assinatura_periodo_fim = hoje − pausa_dias`). (rev.) `assinatura_ciclo_ref` não muda: os avisos já enviados continuam
 * contando. O plano fica o que a conta tinha. Contexto vazio, tenant `FOR NO KEY UPDATE` (E2-09: `FOR UPDATE` travava a chave estrangeira do cadastro de paciente, 40P01); a ação vai a `admin_actions`.
 */
export async function retomarCiclo(db: Db, input: { adminUserId: string; tenantId: string; agora: Date }): Promise<{ ok: true } | { erro: string }> {
  const { adminUserId, tenantId, agora } = input;
  return db.transaction(async (tx) => {
    const [t] = await tx
      .select({ estado: tenants.assinaturaEstado, pausaDe: tenants.assinaturaPausaDe, pausaDias: tenants.assinaturaPausaDias })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .for('no key update');
    if (!t) return { erro: MSG_CONTA_NAO_ENCONTRADA };
    if (t.estado !== 'pausada' || !t.pausaDe || t.pausaDias === null) return { erro: MSG_ASSINATURA.erroSemPausa };
    const dias = t.pausaDias;
    await tx
      .update(tenants)
      .set({
        assinaturaEstado: t.pausaDe,
        assinaturaEstadoEm: new Date(agora.getTime() - dias * 86_400_000),
        ...(t.pausaDe === 'em_atraso' ? { assinaturaPeriodoFim: somarDias(hojeNoFuso(FUSO_DA_COBRANCA, agora), -dias) } : {}),
        assinaturaPausaDe: null,
        assinaturaPausaDias: null,
        updatedAt: agora,
      })
      .where(eq(tenants.id, tenantId));
    await tx.insert(adminActions).values({ adminUserId, acao: 'definir_assinatura', alvoTenantId: tenantId, origem: 'admin' });
    return { ok: true as const };
  });
}

const NOME_DO_ESTADO: Record<string, string> = { isenta: 'Isenta', ativa: 'Ativa', pausada: 'Pausada', teste: 'Teste', em_atraso: 'Em atraso', so_exportar: 'Só exportar', encerrada: 'Encerrada' };

/** "Teste", "Em atraso": o nome do estado na tela (o botão "Retomar o ciclo", E2-08). */
export const nomeDoEstado = (estado: string): string => NOME_DO_ESTADO[estado] ?? estado;

/** "Isenta", "Ativa · Essencial": o texto da lista e da página da conta. */
export function rotuloDaAssinatura(c: { assinaturaEstado: string; plano: string | null }): string {
  const estado = NOME_DO_ESTADO[c.assinaturaEstado] ?? c.assinaturaEstado;
  const plano = (PLANOS as readonly string[]).includes(c.plano ?? '') ? CATALOGO[c.plano as Plano].nome : null;
  return plano ? `${estado} · ${plano}` : estado;
}
