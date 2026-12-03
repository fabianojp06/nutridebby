/**
 * Plano 25, T10 (US-448; RN-462, RN-463, RN-456, RN-453; CH-D16, CH-D17, CH-D18, CH-D42): o recado do consultório a vários
 * pacientes. Um texto de 1 a 1.000 caracteres (sem anexo) para todos os pacientes com app ou para os que têm qualquer uma de
 * 1 a 10 etiquetas (o filtro por local é a Fase B, T11). Entra como cópia na conversa de cada um — a conversa nasce sem
 * liberação, só para leitura (CH-D17) — com um push `recado` (nunca e-mail, CH-D16). Imutável: `recados` só de inclusão
 * (`REVOKE UPDATE, DELETE`); o gatilho `recados_regras` carimba e põe o relógio, e o `chat_mensagens_regras` exige o titular
 * ativo também na cópia. A lista (histórico) e o alcance não chamam auditRead (só contagem e rótulo, RN-453).
 *
 * Travas (RN-447 v0.3): `recados-tenant` (advisory, primeiro comando da transação, para o teto diário) → pacientes FOR SHARE
 * em ordem de id (não cruza com o envio individual, que trava um paciente) → conversas (INSERT … ON CONFLICT DO NOTHING) →
 * cópias → `notifications` (FOR UPDATE das pendentes, em lote).
 */
import { sql, type SQL } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { chatMensagens, recados } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { textoDoFormulario } from './texto';
import { idValido } from '@/modules/pacientes/base';
import { avisarPacientesDoRecado } from './avisos';
import { LIMITE_RECADOS_DIA, MSG_RECADOS, RECADO_MAX, RECADO_MAX_DESTINATARIOS, RECADO_MAX_ETIQUETAS } from './constantes';
import { exigirNutri } from './sessao';

/** O filtro do recado (a Fase B, T11, acrescenta `{ tipo: 'local'; id }`). */
export type FiltroDoRecado = { tipo: 'todos' } | { tipo: 'etiquetas'; ids: string[] };
export type CodigoErroDoRecado = 'vazio' | 'longo' | 'sem_etiqueta' | 'etiquetas_demais' | 'ninguem' | 'destinatarios_demais' | 'limite_diario' | 'carimbo';
/** O erro com o texto exato da §6.2 ("Novo recado"). */
export type ErroDoRecado = { erro: CodigoErroDoRecado; mensagem: string };
/** Uma linha do histórico: nunca o texto inteiro (o começo, como a spec pede) nem quem leu — só a contagem. */
export type ItemDoRecado = { id: string; criadoEm: Date; resumo: string; para: string; destinatarios: number; lidos: number };

const E = MSG_RECADOS.erros;
const MENSAGEM: Record<CodigoErroDoRecado, string> = {
  vazio: E.vazio,
  longo: E.longo,
  sem_etiqueta: E.semEtiqueta,
  etiquetas_demais: E.etiquetasDemais,
  ninguem: E.ninguem,
  destinatarios_demais: E.destinatariosDemais,
  limite_diario: E.limiteDiario,
  carimbo: E.semCarimbo,
};
const falha = (erro: CodigoErroDoRecado): ErroDoRecado => ({ erro, mensagem: MENSAGEM[erro] });

/** Recados por página no histórico ("Mostrar mais"). */
export const RECADOS_POR_PAGINA = 20;
/** O começo do texto no histórico (pontos de código). */
const RESUMO_MAX = 120;
/** `recados.filtro_rotulo` tem até 300 caracteres (CHECK). */
const ROTULO_MAX = 300;

/**
 * RN-462, puro: o texto sem NUL nem surrogate sem par (semInvalidosNoBanco, SUS-109), com a quebra de linha do formulário
 * (`\r\n`) como `\n` (rodada da T9: o `maxLength` do campo a conta como 1) e sem espaços nas pontas, de 1 a 1.000 caracteres contados como o Postgres conta (pontos de
 * código, como o CHECK recados_texto_tamanho); o filtro `todos` ou `etiquetas` com 1 a 10 ids válidos, sem repetidos (ids
 * fora do formato saem; os de outro consultório saem no envio, pela RLS). Qualquer outro filtro → sem etiqueta.
 */
export function validarRecado(i: { texto: unknown; filtro: unknown }): { texto: string; filtro: FiltroDoRecado } | ErroDoRecado {
  const texto = typeof i.texto === 'string' ? textoDoFormulario(i.texto) : '';
  if (!texto) return falha('vazio');
  if ([...texto].length > RECADO_MAX) return falha('longo');
  const f = i.filtro as { tipo?: unknown; ids?: unknown } | null;
  if (f?.tipo === 'todos') return { texto, filtro: { tipo: 'todos' } };
  if (f?.tipo !== 'etiquetas') return falha('sem_etiqueta');
  const ids = [...new Set((Array.isArray(f.ids) ? f.ids : []).filter(idValido))];
  if (ids.length === 0) return falha('sem_etiqueta');
  if (ids.length > RECADO_MAX_ETIQUETAS) return falha('etiquetas_demais');
  return { texto, filtro: { tipo: 'etiquetas', ids } };
}

const lista = (ids: readonly string[]): SQL => sql.join(ids.map((id) => sql`${id}`), sql`, `);

/**
 * O universo do recado (RN-462): pacientes `ativo`, não anonimizados, do consultório da sessão; com etiquetas, os que têm
 * qualquer uma delas (a RLS de patient_tag_links esconde as de outro consultório). Sem a condição da conta: quem chama
 * separa "com app" e "sem app". `p` é o alias de patients.
 */
function doFiltro(tenantId: string, f: FiltroDoRecado): SQL {
  const base = sql`p.tenant_id = ${tenantId} and p.status = 'ativo' and p.anonimizado_em is null`;
  if (f.tipo === 'todos') return base;
  if (f.ids.length === 0) return sql`false`;
  return sql`${base} and exists (select 1 from patient_tag_links l where l.tenant_id = p.tenant_id and l.patient_id = p.id and l.tag_id in (${lista(f.ids)}))`;
}

/**
 * US-448 "Revisar": quantos recebem (com conta) e quantos ficam de fora (sem acesso ao app). Só contagem, sem auditRead
 * (RN-453); recalculado de novo no envio, sob a trava. Só a sessão `nutri` (Error antes da transação).
 */
export async function alcanceDoRecado(ctx: TenantContext, f: FiltroDoRecado, db: Db = getDb()): Promise<{ comApp: number; semApp: number }> {
  exigirNutri(ctx);
  const [r] = (
    await withTenant(
      ctx,
      (tx) =>
        tx.execute<{ com_app: number; sem_app: number }>(sql`
          select count(*) filter (where p.user_id is not null)::int as com_app, count(*) filter (where p.user_id is null)::int as sem_app
            from patients p where ${doFiltro(ctx.tenantId, f)}`),
      db,
    )
  ).rows;
  return { comApp: r.com_app, semApp: r.sem_app };
}

/** Os nomes das etiquetas do filtro que existem no consultório (a RLS esconde as de fora), em ordem de nome. */
async function etiquetasDoFiltro(tx: Tx, ids: readonly string[]): Promise<{ id: string; nome: string }[]> {
  if (ids.length === 0) return [];
  return (await tx.execute<{ id: string; nome: string }>(sql`select id, nome from patient_tags where id in (${lista(ids)}) order by nome, id`)).rows;
}

/** "Etiquetas: A, B" até 300 caracteres (o CHECK de filtro_rotulo), cortado com reticências. */
function rotuloDasEtiquetas(nomes: readonly string[]): string {
  const r = MSG_RECADOS.paraEtiquetas(nomes.join(', '));
  const pontos = [...r];
  return pontos.length <= ROTULO_MAX ? r : `${pontos.slice(0, ROTULO_MAX - 1).join('')}…`;
}

/**
 * US-448 "Enviar recado" (RN-462). Conferências sem transação: sessão `nutri`, texto e filtro (validarRecado). Na transação,
 * nesta ordem: trava `recados-tenant` (primeiro comando) → carimbo do consultório (`carimbo`) → teto de 10 por dia no fuso
 * (`limite_diario`) → etiquetas que existem no consultório (nenhuma → `sem_etiqueta`) → destinatários recalculados (ativos,
 * não anonimizados, com conta), FOR SHARE em ordem de id → nenhum (`ninguem`) ou mais de 500 (`destinatarios_demais`) →
 * INSERT do recado (com o rótulo das etiquetas, gravado agora: o histórico não depende de etiqueta renomeada ou apagada;
 * "todos" grava nulo) →
 * conversas que faltam (sem liberação) → as conversas FOR NO KEY UPDATE em ordem de paciente (rodada da T10, R-I1) → cópias
 * em lote → push `recado` em lote. Nada é gravado em nenhum erro. Devolve o
 * número real de destinatários.
 */
export async function enviarRecado(ctx: TenantContext, i: { texto: string; filtro: FiltroDoRecado }, db: Db = getDb()): Promise<{ id: string; destinatarios: number } | ErroDoRecado> {
  exigirNutri(ctx);
  const v = validarRecado(i ?? { texto: '', filtro: null });
  if ('erro' in v) return v;
  return withTenant(
    ctx,
    async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('recados-tenant'), hashtext(${ctx.tenantId}))`);
      const [t] = (
        await tx.execute<{ nome: string | null; crn: string | null; fuso: string; hoje: number }>(sql`
          select t.nome_profissional as nome, t.crn, t.fuso,
                 (select count(*)::int from recados r
                   where r.tenant_id = t.id and r.criado_em >= (date_trunc('day', clock_timestamp() at time zone t.fuso) at time zone t.fuso)) as hoje
            from tenants t where t.id = ${ctx.tenantId}`)
      ).rows;
      if (!t?.nome || !t.crn) return falha('carimbo');
      if (t.hoje >= LIMITE_RECADOS_DIA) return falha('limite_diario');
      let filtro: FiltroDoRecado = v.filtro;
      // onda final do PR 3 (revisor-rls R3): "todos" grava o rótulo nulo (o CHECK aceita); a lista mostra MSG_RECADOS.paraTodos
      let rotulo: string | null = null;
      if (v.filtro.tipo === 'etiquetas') {
        const etiquetas = await etiquetasDoFiltro(tx, v.filtro.ids);
        if (etiquetas.length === 0) return falha('sem_etiqueta');
        filtro = { tipo: 'etiquetas', ids: etiquetas.map((e) => e.id).sort() };
        rotulo = rotuloDasEtiquetas(etiquetas.map((e) => e.nome));
      }
      // um a mais que o teto: passou → recusa; FOR SHARE em ordem de id (a ordem global; não cruza com o envio individual)
      const ids = (
        await tx.execute<{ id: string }>(sql`
          select p.id from patients p where ${doFiltro(ctx.tenantId, filtro)} and p.user_id is not null
           order by p.id limit ${RECADO_MAX_DESTINATARIOS + 1} for share of p`)
      ).rows.map((r) => r.id);
      if (ids.length === 0) return falha('ninguem');
      if (ids.length > RECADO_MAX_DESTINATARIOS) return falha('destinatarios_demais');
      const agora = new Date();
      const [r] = await tx
        .insert(recados)
        // carimbo, criado_por e criado_em: o gatilho recados_regras regrava (os valores daqui só satisfazem o NOT NULL)
        .values({ tenantId: ctx.tenantId, texto: v.texto, filtro, filtroRotulo: rotulo, destinatarios: ids.length, autorNome: t.nome, autorCrn: t.crn, criadoPor: ctx.actorUserId! })
        .returning({ id: recados.id });
      // CH-D17: a conversa de quem ainda não tem nasce sem liberação (só leitura para o paciente). Rodada da T10 (R-M3): os ids
      // num parâmetro só (unnest), não um parâmetro por paciente
      await tx.execute(sql`
        insert into chat_conversas (tenant_id, patient_id)
        select ${ctx.tenantId}, x from unnest(${sql.param(ids)}::uuid[]) as x
        on conflict (tenant_id, patient_id) do nothing`);
      // rodada da T10 (revisor-rls R-I1; RN-447, RN-464, CH-D72): as conversas FOR NO KEY UPDATE em ordem de paciente antes
      // das cópias — a mensagem individual em andamento (que segura a conversa) termina antes, e a `criada_em` da cópia
      // acompanha a ordem do commit (sem a trava, a cópia podia nascer antes de uma mensagem já lida e nascer "lida")
      await tx.execute(sql`
        select 1 from chat_conversas where tenant_id = ${ctx.tenantId} and patient_id = any(${sql.param(ids)}::uuid[])
         order by patient_id for no key update`);
      // R-M3: as cópias por INSERT … SELECT, com o texto num parâmetro só (não 500 vezes)
      await tx.execute(sql`
        insert into ${chatMensagens} (tenant_id, patient_id, autor, autor_user_id, texto, recado_id)
        select ${ctx.tenantId}, x, 'nutri', ${ctx.actorUserId!}, ${v.texto}, ${r.id} from unnest(${sql.param(ids)}::uuid[]) as x`);
      await avisarPacientesDoRecado(tx, { tenant: { id: ctx.tenantId, fuso: t.fuso }, patientIds: ids, agora });
      return { id: r.id, destinatarios: ids.length };
    },
    db,
  );
}

/**
 * US-448 "Histórico" (RN-453: sem auditRead — data, o começo do texto, o rótulo do filtro e contagens): os recados do
 * consultório, os mais recentes primeiro, 20 por página. "Lido por {l} de {n}": as cópias que o paciente já passou (o
 * marcador `paciente` de chat_leituras ≥ a criada_em da cópia), numa consulta só. Só a sessão `nutri`.
 */
export async function listarRecados(ctx: TenantContext, o: { pagina?: number }, db: Db = getDb()): Promise<{ itens: ItemDoRecado[]; haMais: boolean }> {
  exigirNutri(ctx);
  const pagina = Number.isInteger(o.pagina) && (o.pagina as number) > 0 ? (o.pagina as number) : 1;
  const linhas = (
    await withTenant(
      ctx,
      (tx) =>
        tx.execute<{ id: string; criado_em: string | Date; texto: string; filtro_rotulo: string | null; destinatarios: number; lidos: number }>(sql`
          select r.id, r.criado_em, r.texto, r.filtro_rotulo, r.destinatarios,
                 (select count(*)::int from chat_mensagens m
                    join chat_leituras l on l.tenant_id = m.tenant_id and l.patient_id = m.patient_id and l.lado = 'paciente'
                   where m.tenant_id = r.tenant_id and m.recado_id = r.id and l.lida_ate >= m.criada_em) as lidos
            from recados r
           where r.tenant_id = ${ctx.tenantId}
           order by r.criado_em desc, r.id desc
           limit ${RECADOS_POR_PAGINA + 1} offset ${(pagina - 1) * RECADOS_POR_PAGINA}`),
      db,
    )
  ).rows;
  const itens = linhas.slice(0, RECADOS_POR_PAGINA).map((l): ItemDoRecado => {
    const pontos = [...l.texto];
    return {
      id: l.id,
      criadoEm: new Date(l.criado_em),
      resumo: pontos.length > RESUMO_MAX ? `${pontos.slice(0, RESUMO_MAX).join('')}…` : l.texto,
      para: l.filtro_rotulo ?? MSG_RECADOS.paraTodos,
      destinatarios: l.destinatarios,
      lidos: l.lidos,
    };
  });
  return { itens, haMais: linhas.length > RECADOS_POR_PAGINA };
}
