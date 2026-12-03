import { and, asc, count, desc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { iaNutriMensagens, notifications, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { dispararEnvio } from '@/modules/notificacoes/agendar';
import { idValido } from '@/modules/pacientes/base';
import { auditRead } from '@/modules/plataforma/audit';
import { RESOLUCOES, ROTULO_CATEGORIA, type Autor, type CategoriaConversa, type Resolucao } from './constantes';
import type { CodigoTextoFixo } from './textos';

/**
 * Plano 15 (US-175, §7.5, D22, D24 = b): o lado da equipe — a fila (Plano 25, CH-D45: "Dúvidas da IA Nutri"), abrir a dúvida, "Marcar como
 * vista", a conversa na aba "IA Nutri" da ficha e o contador do menu. Tudo na sessão `nutri` (withTenant com ator e IP); o
 * gatilho ia_nutri_mensagens_regras só deixa a equipe abrir e resolver, em nome da própria usuária.
 */

export type SeloDaDuvida = 'risco' | 'risco_revogado' | 'aviso_minimo';
/** A situação da dúvida enviada à nutricionista. Plano 25 (RN-461): `respondida` = respondida pela conversa (Mensagens). */
export type SituacaoDaDuvida = 'aberta' | Resolucao;
export type ItemDaFila = { id: string; patientId: string; paciente: string; criadaEm: Date; selo: SeloDaDuvida | null };
export type DuvidaAberta = {
  id: string;
  patientId: string;
  paciente: string;
  criadaEm: Date;
  texto: string | null;
  resposta: { texto: string | null; textoFixo: CodigoTextoFixo | null; categoria: string | null } | null;
  selo: ItemDaFila['selo'];
  resolvida: boolean;
  /**
   * Plano 25 (RN-460): "Responder na conversa" — a dúvida aberta, sem o selo de quem desativou a IA Nutri (risco_revogado,
   * aviso_minimo), com o titular ativo. A tela decide pelo `conversaLiberada` entre o botão e o texto da US-447.
   */
  podeResponderNaConversa: boolean;
  /** Plano 25: a conversa por mensagens com o paciente está liberada e não pausada (pela função que a tela injeta). */
  conversaLiberada: boolean;
};
export type MensagemNaFicha = {
  id: string;
  criadaEm: Date;
  autor: Autor;
  texto: string | null;
  textoFixo: CodigoTextoFixo | null;
  categoria: string | null;
  risco: boolean;
  avaliacao: 'ajudou' | 'nao_ajudou' | null;
  duvida: SituacaoDaDuvida | null;
  /**
   * D22 (revisão da T11, I2): a pergunta com sinal de risco de quem desativou a IA Nutri, ainda na fila — vem SEM o texto; a
   * ficha mostra o selo e "Abrir dúvida" (o único caminho que audita a leitura e apaga a mensagem). Nulo nas demais.
   */
  seloRevogada: Extract<SeloDaDuvida, 'risco_revogado' | 'aviso_minimo'> | null;
};

/** A pergunta encaminhada à nutricionista e ainda não resolvida (o índice parcial ia_nutri_mensagens_fila_idx). */
const aberta = and(eq(iaNutriMensagens.autor, 'paciente'), isNotNull(iaNutriMensagens.encaminhadaEm), isNull(iaNutriMensagens.resolvidaEm));

/** D22: com risco de quem revogou, com texto → mostrada uma vez e apagada ao abrir; sem texto (depois de 30 dias) → aviso mínimo. */
const seloDe = (m: { risco: string | null; revogadaEm: Date | null; texto: string | null }): SeloDaDuvida | null =>
  !m.risco ? null : !m.revogadaEm ? 'risco' : m.texto ? 'risco_revogado' : 'aviso_minimo';

/** A situação da pergunta encaminhada (nula na não encaminhada). Plano 25 (RN-461): `respondida`. Também a da tela do paciente. */
export const situacaoDaDuvida = (m: { encaminhadaEm: Date | null; resolucao: string | null }): SituacaoDaDuvida | null =>
  !m.encaminhadaEm ? null : (RESOLUCOES as readonly string[]).includes(m.resolucao ?? '') ? (m.resolucao as Resolucao) : 'aberta';
const rotuloDaCategoria = (c: string | null): string | null => (c ? (ROTULO_CATEGORIA[c as CategoriaConversa] ?? null) : null);

/** US-175 "Fila": as dúvidas abertas, "Sinal de risco" primeiro e depois as mais antigas. Só lista (sem auditRead, como "Exames recebidos"). */
export async function filaDeDuvidas(ctx: TenantContext, db: Db = getDb()): Promise<ItemDaFila[]> {
  const r = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ id: iaNutriMensagens.id, patientId: iaNutriMensagens.patientId, paciente: patients.nome, criadaEm: iaNutriMensagens.createdAt, risco: iaNutriMensagens.risco, revogadaEm: iaNutriMensagens.revogadaEm, texto: iaNutriMensagens.texto })
        .from(iaNutriMensagens)
        .innerJoin(patients, eq(patients.id, iaNutriMensagens.patientId))
        .where(aberta)
        .orderBy(sql`(${iaNutriMensagens.risco} is null)`, asc(iaNutriMensagens.createdAt), asc(iaNutriMensagens.id)),
    db,
  );
  return r.map(({ risco, revogadaEm, texto, ...x }) => ({ ...x, selo: seloDe({ risco, revogadaEm, texto }) }));
}

/** US-175: as dúvidas abertas no contador do menu (Plano 25: somado em "Mensagens ({n})", RN-459). Só contagem. */
export async function contadorDeDuvidas(ctx: TenantContext, db: Db = getDb()): Promise<number> {
  const [{ n }] = await withTenant(ctx, (tx) => tx.select({ n: count() }).from(iaNutriMensagens).where(aberta), db);
  return n;
}

/**
 * US-175: abrir a dúvida — "Visualizou — IA Nutri (conversa com o paciente)" (auditRead) e `aberta_pela_nutri_em` (uma
 * vez). D22: a pergunta com risco de quem revogou é mostrada uma vez e apagada na mesma transação (o gatilho de DELETE só
 * deixa a equipe apagar essa, depois de aberta; o SET NULL de `responde_a` da mensagem que aponta para ela passa pelo
 * gatilho de colunas como ação referencial). Ordem DP-10: o paciente primeiro (FOR SHARE), depois a mensagem (FOR UPDATE).
 * Id inválido, de outro consultório, resposta da IA ou pergunta não encaminhada → null.
 */
export async function abrirDuvida(
  ctx: TenantContext,
  id: string,
  db: Db = getDb(),
  /**
   * Plano 25 (RN-460, RN-469): a conversa por mensagens do paciente está liberada e não pausada — a função vem da tela (o
   * módulo de Mensagens), porque a IA nunca lê o chat; roda nesta transação, depois das travas. Sem ela, `false`.
   */
  o: { conversaLiberada?: (tx: Tx, patientId: string) => Promise<boolean> } = {},
): Promise<DuvidaAberta | null> {
  if (!idValido(id)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [dono] = await tx.select({ patientId: iaNutriMensagens.patientId }).from(iaNutriMensagens).where(eq(iaNutriMensagens.id, id));
      if (!dono) return null;
      const [titular] = await tx
        .select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm })
        .from(patients)
        .where(eq(patients.id, dono.patientId))
        .for('share');
      const [m] = await tx
        .select({ m: iaNutriMensagens, paciente: patients.nome })
        .from(iaNutriMensagens)
        .innerJoin(patients, eq(patients.id, iaNutriMensagens.patientId))
        .where(and(eq(iaNutriMensagens.id, id), eq(iaNutriMensagens.autor, 'paciente'), isNotNull(iaNutriMensagens.encaminhadaEm)))
        .for('update', { of: iaNutriMensagens });
      if (!m) return null;
      if (!m.m.abertaPelaNutriEm) await tx.update(iaNutriMensagens).set({ abertaPelaNutriEm: new Date(), updatedAt: new Date() }).where(eq(iaNutriMensagens.id, id));
      const [r] = await tx
        .select({ texto: iaNutriMensagens.texto, textoFixo: iaNutriMensagens.textoFixo, categoria: iaNutriMensagens.categoria })
        .from(iaNutriMensagens)
        .where(eq(iaNutriMensagens.respondeA, id))
        .orderBy(desc(iaNutriMensagens.createdAt), desc(iaNutriMensagens.id))
        .limit(1);
      await auditRead(tx, { entidade: 'ia_nutri', entidadeId: id, patientId: m.m.patientId });
      const selo = seloDe(m.m);
      if (selo === 'risco_revogado') await tx.delete(iaNutriMensagens).where(eq(iaNutriMensagens.id, id)); // D22: apagada ao abrir
      const ativo = titular?.status === 'ativo' && !titular.anonimizadoEm;
      const podeResponderNaConversa = !m.m.resolvidaEm && !m.m.revogadaEm && ativo;
      return {
        id,
        patientId: m.m.patientId,
        paciente: m.paciente,
        criadaEm: m.m.createdAt,
        texto: m.m.texto,
        resposta: r ? { texto: r.texto, textoFixo: (r.textoFixo as CodigoTextoFixo | null) ?? null, categoria: rotuloDaCategoria(r.categoria) } : null,
        selo,
        resolvida: !!m.m.resolvidaEm,
        podeResponderNaConversa,
        conversaLiberada: o.conversaLiberada ? await o.conversaLiberada(tx, m.m.patientId) : false,
      };
    },
    db,
  );
}

/**
 * Plano 25 (US-447, RN-460; §6.2 v0.3): a dúvida da faixa "Respondendo à dúvida de {data}" na conversa do paciente — só id,
 * data e o selo `risco` (sem o texto: a pergunta é lida na tela dela, com o seu auditRead; sem auditRead aqui, como a fila
 * — regra 8). Não abre a dúvida. A aberta do paciente → `{ id, criadaEm, risco }` (rodada da T9, revisão CFN: com o selo
 * `risco`, a faixa mostra o protocolo); resolvida → `'tratada'`; de outro paciente, de outro consultório, inexistente (saiu
 * pelos 180 dias), não encaminhada, com o selo de quem desativou a IA Nutri ou id inválido → null.
 */
export async function duvidaParaResponder(ctx: TenantContext, patientId: string, id: string, db: Db = getDb()): Promise<{ id: string; criadaEm: Date; risco: boolean } | 'tratada' | null> {
  if (!idValido(id) || !idValido(patientId)) return null;
  const [d] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ id: iaNutriMensagens.id, criadaEm: iaNutriMensagens.createdAt, resolvidaEm: iaNutriMensagens.resolvidaEm, revogadaEm: iaNutriMensagens.revogadaEm, risco: iaNutriMensagens.risco })
        .from(iaNutriMensagens)
        .where(and(eq(iaNutriMensagens.id, id), eq(iaNutriMensagens.patientId, patientId), eq(iaNutriMensagens.autor, 'paciente'), isNotNull(iaNutriMensagens.encaminhadaEm))),
    db,
  );
  if (!d || d.revogadaEm) return null;
  return d.resolvidaEm ? 'tratada' : { id: d.id, criadaEm: d.criadaEm, risco: !!d.risco };
}

/**
 * US-175 "Marcar como vista" (D24 = b): o paciente vê no app "Sua dúvida foi vista no consultório." e recebe o push neutro;
 * nenhum texto livre da nutricionista vai pela plataforma. Ordem DP-10: lê o paciente da mensagem, trava o paciente (FOR
 * SHARE) e só então o UPDATE e o INSERT em notifications (filha de patients) — sem ciclo com a revogação, que trava o
 * paciente antes das mensagens. O aviso mínimo de quem desativou a IA Nutri (D22 b) resolve sem push: a conversa dele foi
 * apagada e não há o que ver no app. Já resolvida, apagada, de outro consultório ou a de risco de quem desativou ainda não
 * aberta (D22: só "Abrir dúvida" a tira da fila) → false.
 */
export async function marcarComoVista(ctx: TenantContext, id: string, deps: { db?: Db; agora?: Date } = {}): Promise<boolean> {
  if (!idValido(id)) return false;
  if (ctx.role !== 'nutri' || !ctx.actorUserId) throw new Error('marcarComoVista: só a sessão da nutricionista');
  const agora = deps.agora ?? new Date();
  const nutri = ctx.actorUserId;
  return withTenant(
    ctx,
    async (tx) => {
      const [dono] = await tx.select({ patientId: iaNutriMensagens.patientId }).from(iaNutriMensagens).where(eq(iaNutriMensagens.id, id));
      if (!dono) return false;
      await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, dono.patientId)).for('share');
      const [m] = await tx
        .update(iaNutriMensagens)
        .set({ abertaPelaNutriEm: sql`coalesce(${iaNutriMensagens.abertaPelaNutriEm}, now())`, resolvidaEm: agora, resolvidaPor: nutri, resolucao: 'vista', updatedAt: agora })
        // /code-review do PR #37 (D22): a de risco de quem desativou, ainda com o texto, só sai da fila por "Abrir dúvida" (que
        // mostra uma vez, audita e apaga) — nunca por um POST direto que a resolveria sem ninguém ler
        .where(and(eq(iaNutriMensagens.id, id), aberta, or(isNull(iaNutriMensagens.revogadaEm), isNull(iaNutriMensagens.texto))))
        .returning({ patientId: iaNutriMensagens.patientId, revogadaEm: iaNutriMensagens.revogadaEm });
      if (!m) return false;
      if (!m.revogadaEm) await avisarDuvidaVista(tx, { tenantId: ctx.tenantId, patientId: m.patientId }, agora);
      return true;
    },
    deps.db ?? getDb(),
  );
}

/**
 * Plano 25 (RN-460): as peças da resposta pela conversa (`responderDuvidaPelaConversa`, no módulo de Mensagens), na
 * transação dela. O módulo de Mensagens orquestra as travas na ordem global (RN-447 v0.3): o paciente da dúvida (lido aqui,
 * sem trava) → paciente FOR SHARE → conversa FOR NO KEY UPDATE → a dúvida FOR UPDATE (travarDuvidaParaResponder) → a
 * mensagem → a resolução (marcarRespondida; com o selo `risco`, nenhuma: a dúvida fica como está, CH-D82) → notifications.
 */
/** O paciente da pergunta encaminhada à nutricionista, sem trava (a do paciente vem antes da da dúvida). Outra coisa → null. */
export async function pacienteDaDuvida(tx: Tx, id: string): Promise<string | null> {
  if (!idValido(id)) return null;
  const [d] = await tx
    .select({ patientId: iaNutriMensagens.patientId })
    .from(iaNutriMensagens)
    .where(and(eq(iaNutriMensagens.id, id), eq(iaNutriMensagens.autor, 'paciente'), isNotNull(iaNutriMensagens.encaminhadaEm)));
  return d?.patientId ?? null;
}

/**
 * Trava a dúvida (FOR UPDATE) e reconfere sob a trava: aberta → `{ risco }` (o selo `risco`: rodada da T9, revisão CFN);
 * resolvida (vista, encerrada ou respondida por
 * outra nutricionista enquanto esta escrevia) → 'ja_tratada'; apagada ou com o selo de quem desativou a IA Nutri
 * (risco_revogado, aviso_minimo: RN-460) → 'indisponivel'. Quem perde a corrida com "Marcar como vista" espera aqui e lê
 * a linha já resolvida (o FOR UPDATE relê a versão mais nova no READ COMMITTED).
 */
export async function travarDuvidaParaResponder(tx: Tx, id: string): Promise<{ risco: boolean } | 'ja_tratada' | 'indisponivel'> {
  const [d] = await tx
    .select({ resolvidaEm: iaNutriMensagens.resolvidaEm, revogadaEm: iaNutriMensagens.revogadaEm, risco: iaNutriMensagens.risco })
    .from(iaNutriMensagens)
    .where(and(eq(iaNutriMensagens.id, id), eq(iaNutriMensagens.autor, 'paciente'), isNotNull(iaNutriMensagens.encaminhadaEm)))
    .for('update');
  if (!d || d.revogadaEm) return 'indisponivel';
  return d.resolvidaEm ? 'ja_tratada' : { risco: !!d.risco };
}

/**
 * RN-460: a resolução `respondida`, em nome da usuária da sessão (o gatilho ia_nutri_mensagens_regras confere), com a
 * dúvida já travada e conferida aberta por travarDuvidaParaResponder na mesma transação. Sem `duvida_vista`: o aviso ao
 * paciente é o da mensagem.
 */
export async function marcarRespondida(tx: Tx, ctx: TenantContext, id: string, agora: Date): Promise<void> {
  if (ctx.role !== 'nutri' || !ctx.actorUserId) throw new Error('marcarRespondida: só a sessão da nutricionista');
  await tx
    .update(iaNutriMensagens)
    .set({ abertaPelaNutriEm: sql`coalesce(${iaNutriMensagens.abertaPelaNutriEm}, now())`, resolvidaEm: agora, resolvidaPor: ctx.actorUserId, resolucao: 'respondida', updatedAt: agora })
    .where(eq(iaNutriMensagens.id, id));
}

/**
 * INT-03 / RNF-166: o push neutro "Há uma atualização para você no app." (tipo duvida_vista, tela /p/plano/ia), na
 * transação do evento. O motor decide a entrega (paciente ativo, com conta e push ativo — senão "ignorada").
 */
export async function avisarDuvidaVista(tx: Tx, o: { tenantId: string; patientId: string }, agora: Date): Promise<void> {
  await tx.insert(notifications).values({ tenantId: o.tenantId, patientId: o.patientId, canal: 'push', tipo: 'duvida_vista', agendadaPara: agora });
  await dispararEnvio(tx, o.tenantId);
}

/**
 * US-175 "Ver a conversa" (D7 = a): a aba "IA Nutri" da ficha — auditada (ler, entidade `ia_nutri`). Projeção fechada: nunca
 * fontes, modelo, versão do prompt, custo nem motivo técnico. Mesma ordem da tela do paciente (a pergunta antes da resposta
 * gravada no mesmo instante). Revisão da T11 (I2), D22 e D32: as linhas de quem desativou a IA Nutri (`revogada_em`) não
 * entram — o esqueleto guardado só para os limites do mês não é conversa —, salvo a pergunta com sinal de risco ainda na
 * fila, que vem sem o texto (o banco nem o devolve) e com `seloRevogada`: o texto só é lido uma vez, por `abrirDuvida`, que
 * audita e apaga. Ler pela ficha não abre a dúvida (não grava `aberta_pela_nutri_em`).
 */
export async function conversaNaFicha(ctx: TenantContext, patientId: string, db: Db = getDb()): Promise<MensagemNaFicha[]> {
  if (!idValido(patientId)) return [];
  return withTenant(
    ctx,
    async (tx) => {
      // paciente de outro consultório (a RLS esconde): nada, nem a linha de auditoria com o id dele
      const [p] = await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
      if (!p) return [];
      const ms = await tx
        .select({
          id: iaNutriMensagens.id,
          criadaEm: iaNutriMensagens.createdAt,
          autor: iaNutriMensagens.autor,
          // D22: o texto de quem desativou nunca sai do banco por aqui
          texto: sql<string | null>`case when ${iaNutriMensagens.revogadaEm} is null then ${iaNutriMensagens.texto} end`,
          textoFixo: sql<string | null>`case when ${iaNutriMensagens.revogadaEm} is null then ${iaNutriMensagens.textoFixo} end`,
          revogadaComTexto: sql<boolean>`(${iaNutriMensagens.revogadaEm} is not null and ${iaNutriMensagens.texto} is not null)`,
          categoria: iaNutriMensagens.categoria,
          risco: iaNutriMensagens.risco,
          avaliacao: iaNutriMensagens.avaliacao,
          encaminhadaEm: iaNutriMensagens.encaminhadaEm,
          resolucao: iaNutriMensagens.resolucao,
          revogadaEm: iaNutriMensagens.revogadaEm,
        })
        .from(iaNutriMensagens)
        .where(and(eq(iaNutriMensagens.patientId, patientId), or(isNull(iaNutriMensagens.revogadaEm), and(aberta, isNotNull(iaNutriMensagens.risco)))))
        .orderBy(asc(iaNutriMensagens.createdAt), sql`case ${iaNutriMensagens.autor} when 'paciente' then 0 else 1 end`, asc(iaNutriMensagens.id));
      await auditRead(tx, { entidade: 'ia_nutri', entidadeId: null, patientId });
      return ms.map(
        (m): MensagemNaFicha => ({
          id: m.id,
          criadaEm: m.criadaEm,
          autor: m.autor as Autor,
          texto: m.texto,
          textoFixo: (m.textoFixo as CodigoTextoFixo | null) ?? null,
          categoria: rotuloDaCategoria(m.categoria),
          risco: !!m.risco,
          avaliacao: (m.avaliacao as 'ajudou' | 'nao_ajudou' | null) ?? null,
          duvida: situacaoDaDuvida(m),
          seloRevogada: !m.revogadaEm ? null : m.revogadaComTexto ? 'risco_revogado' : 'aviso_minimo',
        }),
      );
    },
    db,
  );
}
