import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { metasPaciente, metasRegistros, patients } from '@/db/schema';
import { sessaoDePacienteComConta, withTenant, type TenantContext } from '@/db/tenant';
import { idValido } from '@/modules/pacientes/base';
import { auditRead } from '@/modules/plataforma/audit';
import { diasDaMeta, META_VISIVEL, type EstadoDoDia } from './constantes';

/**
 * Plano 27, Tarefa 8 (US-529, RN-547, RN-548, RN-556; QP-D33, QP-D34, QP-D56, QP-D57): as metas no app do paciente — o
 * card "Metas de hoje" (`metasDeHoje`, lido na transação de `faixaDeHoje`), a página "Minhas metas" (`minhasMetas`) e o
 * registro do dia (`registrarMeta`, hoje ou ontem). Só a sessão de paciente **com conta** (`sessaoDePacienteComConta`):
 * a política `paciente_meta_registro_com_conta` já nega o registro ao link sem login; aqui a recusa vem antes do banco.
 *
 * - O "hoje" é sempre o do banco (`app_hoje_do_tenant()`, o mesmo `now()` da transação que o gatilho
 *   `metas_registros_regras` usa, QP-D56): o filtro `META_VISIVEL`, a faixa dos 7 dias e o dia gravado. O TS nunca calcula
 *   o dia do registro; a API recebe `quando` (`'hoje'` | `'ontem'`), nunca uma data.
 * - Leitura que devolve alguma meta grava **um** `auditRead` (entidade `metas`, id nulo, RN-548, QP-D57); sem meta, nenhum.
 * - Na sessão de paciente, nunca `SELECT … FOR UPDATE/SHARE` em `metas_paciente` (some pela `paciente_sem_update`, QP-D34):
 *   o registro trava o **titular** `FOR KEY SHARE` antes do INSERT (QP-D33), o que o serializa com "Encerrar" e "Editar"
 *   da equipe (que travam o paciente `FOR UPDATE`), e lê a meta sem trava, depois.
 * - O título da meta nunca vai a log, URL, `<title>` nem mensagem de erro (RN-551): os resultados levam só códigos.
 */

/** O registro de um dia: cumpriu, não cumpriu ou sem registro (null). */
export type RegistroDoDia = boolean | null;
/** Um item do card "Metas de hoje": só o que a tela mostra (RNF-524). */
export type MetaDeHoje = { id: string; titulo: string; hoje: RegistroDoDia };
/** Um item de "Minhas metas": hoje e ontem graváveis, os 5 dias anteriores em leitura (RN-548). */
export type MinhaMeta = {
  id: string;
  titulo: string;
  comoFazer: string | null;
  hoje: RegistroDoDia;
  /** null também quando ontem é antes do início (`ontemAntesDoInicio`). */
  ontem: RegistroDoDia;
  /** Ontem é antes do início da meta: "Antes do início", sem botões. */
  ontemAntesDoInicio: boolean;
  /** Os 5 dias antes de ontem, do mais antigo ao mais novo (só leitura). */
  anteriores: { dia: string; estado: EstadoDoDia }[];
};
export type MinhasMetas = { hoje: string; metas: MinhaMeta[] };

export type Quando = 'hoje' | 'ontem';
/**
 * `pedido`: `quando`/`cumprida`/`hojeDaTela` fora do esperado (400); `nao_encontrada`: id inválido ou meta de outro (404);
 * `nao_ativa`: 409; `dia_virou`: o dia que a tela leu não é mais o de hoje no banco (409, T8d).
 */
export type ResultadoRegistro = { ok: true } | { ok: false; motivo: 'pedido' | 'nao_encontrada' | 'nao_ativa' | 'dia_virou' };

/** RN-548: a faixa de "Minhas metas" (hoje, ontem e os 5 anteriores). */
export const DIAS_NO_APP = 7;

function doPacienteComConta(ctx: TenantContext): string {
  if (!sessaoDePacienteComConta(ctx)) throw new Error('metas: só a sessão do paciente com conta');
  return ctx.patientId!;
}

/** A ordem do app: a meta mais antiga primeiro (uma nova entra no fim, sem mudar o lugar das outras). */
const ORDEM = [asc(metasPaciente.createdAt), asc(metasPaciente.id)] as const;

/**
 * RN-548 / RN-556, na transação de quem chama (Hoje lê na de `faixaDeHoje`, P08-13 e RNF-521: uma consulta indexada,
 * `metas_paciente_ativas_idx` + `metas_registros_um_por_dia`): as metas que o app mostra (`META_VISIVEL`) com o registro de
 * hoje. Com alguma meta, **um** `auditRead` (entidade `metas`); sem meta, nenhum.
 */
export async function metasDeHojeNaTransacao(tx: Tx, patientId: string): Promise<MetaDeHoje[]> {
  const linhas = await tx
    .select({ id: metasPaciente.id, titulo: metasPaciente.titulo, hoje: metasRegistros.cumprida })
    .from(metasPaciente)
    .leftJoin(
      metasRegistros,
      and(eq(metasRegistros.tenantId, metasPaciente.tenantId), eq(metasRegistros.metaId, metasPaciente.id), sql`${metasRegistros.dia} = app_hoje_do_tenant()`),
    )
    .where(and(eq(metasPaciente.patientId, patientId), META_VISIVEL()))
    .orderBy(...ORDEM);
  if (linhas.length) await auditRead(tx, { entidade: 'metas', entidadeId: null, patientId });
  return linhas.map((l) => ({ id: l.id, titulo: l.titulo, hoje: l.hoje ?? null }));
}

/** O card "Metas de hoje" numa transação própria (o "No app" da ficha confere a paridade com ela, RN-556). */
export async function metasDeHoje(ctx: TenantContext, deps: { db?: Db } = {}): Promise<MetaDeHoje[]> {
  const patientId = doPacienteComConta(ctx);
  return withTenant(ctx, (tx) => metasDeHojeNaTransacao(tx, patientId), deps.db ?? getDb());
}

/**
 * `/p/metas` (US-529, RN-548): as metas que o app mostra, cada uma com hoje e ontem (graváveis) e os 5 dias anteriores (em
 * leitura; antes do início, "Antes do início"). O dia de hoje é o do banco. Com alguma meta, **um** `auditRead`.
 */
export async function minhasMetas(ctx: TenantContext, deps: { db?: Db } = {}): Promise<MinhasMetas> {
  const patientId = doPacienteComConta(ctx);
  return withTenant(
    ctx,
    async (tx) => {
      const [{ hoje }] = (await tx.execute<{ hoje: string }>(sql`select app_hoje_do_tenant()::text as hoje`)).rows;
      const metas = await tx
        .select({ id: metasPaciente.id, titulo: metasPaciente.titulo, comoFazer: metasPaciente.comoFazer, inicio: metasPaciente.inicio })
        .from(metasPaciente)
        .where(and(eq(metasPaciente.patientId, patientId), META_VISIVEL()))
        .orderBy(...ORDEM);
      if (!metas.length) return { hoje, metas: [] };
      await auditRead(tx, { entidade: 'metas', entidadeId: null, patientId });
      const registros = await tx
        .select({ metaId: metasRegistros.metaId, dia: metasRegistros.dia, cumprida: metasRegistros.cumprida })
        .from(metasRegistros)
        .where(and(eq(metasRegistros.patientId, patientId), inArray(metasRegistros.metaId, metas.map((m) => m.id)), gte(metasRegistros.dia, sql`app_hoje_do_tenant() - ${sql.raw(String(DIAS_NO_APP - 1))}`)));
      const porMeta = new Map<string, Map<string, boolean>>();
      for (const r of registros) porMeta.set(r.metaId, (porMeta.get(r.metaId) ?? new Map<string, boolean>()).set(r.dia, r.cumprida));
      return {
        hoje,
        metas: metas.map((m) => {
          const doDia = porMeta.get(m.id) ?? new Map<string, boolean>();
          const dias = diasDaMeta(hoje, DIAS_NO_APP, m.inicio, doDia);
          const [ontem, deHoje] = dias.slice(-2);
          return {
            id: m.id,
            titulo: m.titulo,
            comoFazer: m.comoFazer,
            hoje: doDia.get(deHoje.dia) ?? null,
            ontem: doDia.get(ontem.dia) ?? null,
            ontemAntesDoInicio: ontem.estado === 'antes_do_inicio',
            anteriores: dias.slice(0, -2),
          };
        }),
      };
    },
    deps.db ?? getDb(),
  );
}

/** O 42501 do gatilho `metas_registros_regras` (corrida: a meta mudou entre a leitura e o INSERT, ou o dia virou no meio). */
function recusaDoGatilho(e: unknown): boolean {
  let x: unknown = e;
  for (let i = 0; x && typeof x === 'object' && i < 5; i++) {
    if ((x as { code?: unknown }).code === '42501') return true;
    x = (x as { cause?: unknown }).cause;
  }
  return false;
}

/** Quantos dias antes de hoje (literal fixo no SQL: nunca um valor vindo da requisição). */
const DIAS_ANTES: Record<Quando, '0' | '1'> = { hoje: '0', ontem: '1' };
/** O dia que a tela leu (`MinhasMetas.hoje`, o dia do card de Hoje): 'AAAA-MM-DD'. */
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * RN-547 (US-529): grava "Cumpri"/"Não cumpri" de hoje ou de ontem. `quando` e `cumprida` conferidos **antes** do banco.
 * Numa transação: trava o titular `FOR KEY SHARE` (QP-D33), lê a meta **sem trava** (QP-D34) e confere que o app ainda a
 * mostra (`META_VISIVEL`), que o dia não é antes do início e que o titular está `ativo` e não anonimizado; então
 * `INSERT … VALUES (…, app_hoje_do_tenant() - {0|1}, …) ON CONFLICT (tenant_id, meta_id, dia) DO UPDATE SET cumprida`
 * (o dia sai do banco, com o mesmo `now()` que o gatilho usa, QP-D56). O 42501 do gatilho (meta encerrada entre a
 * leitura e o INSERT) vira `nao_ativa`. A escrita é auditada pelo gatilho (`metas_registro`, "Registrou meta").
 *
 * `hojeDaTela` (T8d, revisão final do PR 3): o dia que a tela leu, só como guarda — o dia gravado continua vindo do banco
 * (QP-D56). Com a tela aberta na virada do dia, "Ontem" gravaria no dia que ela mostra como "Hoje"; então, se
 * `app_hoje_do_tenant()::text` (o mesmo `now()` do INSERT) não é mais esse dia, `dia_virou` e nada é gravado. Ausente
 * (`undefined`: o cenário de carga e as chamadas internas), sem a guarda; fora de 'AAAA-MM-DD', `pedido` antes do banco.
 */
export async function registrarMeta(
  ctx: TenantContext,
  metaId: string,
  quando: unknown,
  cumprida: unknown,
  opcoes: { db?: Db; hojeDaTela?: unknown } = {},
): Promise<ResultadoRegistro> {
  const patientId = doPacienteComConta(ctx);
  const { hojeDaTela } = opcoes;
  if ((quando !== 'hoje' && quando !== 'ontem') || typeof cumprida !== 'boolean') return { ok: false, motivo: 'pedido' };
  if (hojeDaTela !== undefined && (typeof hojeDaTela !== 'string' || !DIA.test(hojeDaTela))) return { ok: false, motivo: 'pedido' };
  if (!idValido(metaId)) return { ok: false, motivo: 'nao_encontrada' };
  const antes = sql.raw(DIAS_ANTES[quando]);
  const mesmoDia = hojeDaTela === undefined ? sql<boolean>`true` : sql<boolean>`(app_hoje_do_tenant()::text = ${hojeDaTela})`;
  return withTenant(
    ctx,
    async (tx): Promise<ResultadoRegistro> => {
      const [titular] = await tx.select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm }).from(patients).where(eq(patients.id, patientId)).for('key share');
      if (!titular) return { ok: false, motivo: 'nao_encontrada' };
      const [meta] = await tx
        .select({ podeRegistrar: sql<boolean>`(${META_VISIVEL()} and ${metasPaciente.inicio} <= app_hoje_do_tenant() - ${antes})`, mesmoDia })
        .from(metasPaciente)
        .where(and(eq(metasPaciente.id, metaId), eq(metasPaciente.patientId, patientId)));
      if (!meta) return { ok: false, motivo: 'nao_encontrada' };
      if (!meta.mesmoDia) return { ok: false, motivo: 'dia_virou' };
      if (!meta.podeRegistrar || titular.status !== 'ativo' || titular.anonimizadoEm) return { ok: false, motivo: 'nao_ativa' };
      try {
        // SAVEPOINT: o 42501 do gatilho não derruba a transação inteira
        await tx.transaction((sp) =>
          sp
            .insert(metasRegistros)
            .values({ tenantId: ctx.tenantId, patientId, metaId, dia: sql`app_hoje_do_tenant() - ${antes}`, cumprida })
            .onConflictDoUpdate({ target: [metasRegistros.tenantId, metasRegistros.metaId, metasRegistros.dia], set: { cumprida: sql`excluded.cumprida` } }),
        );
      } catch (e) {
        if (!recusaDoGatilho(e)) throw e;
        return { ok: false, motivo: 'nao_ativa' };
      }
      return { ok: true };
    },
    opcoes.db ?? getDb(),
  );
}
