/**
 * Plano 25 (US-441, US-443; RN-443, RN-444, RN-447, RN-449, RN-456, RN-458, RN-475; CH-D70, CH-D72): o envio de mensagem de
 * texto pelos dois lados (o anexo da nutricionista está em anexos.ts, T8a) e a resposta à dúvida da IA Nutri pela conversa
 * (T9, US-447), com os avisos na mesma transação (T4, avisos.ts). O gatilho chat_mensagens_regras e a política paciente_chat_envio
 * (0133) são a rede; o módulo confere antes e devolve os erros da tela (§6.2), sem gravar nada.
 *
 * Travas (RN-447): envio do paciente → paciente FOR UPDATE (a trava das ações do paciente: serializa com a pausa e com os
 * outros envios dele); envio da nutricionista → paciente FOR SHARE e conversa FOR NO KEY UPDATE (serializa com a pausa e
 * com outra nutricionista, sem segurar o FOR KEY SHARE que o INSERT do paciente e o marcador de leitura tomam pela FK).
 */
import { sql } from 'drizzle-orm';
import { textoDoFormulario } from './texto';
import { getDb, type Db, type Tx } from '@/db/client';
import { chatConversas, chatMensagens, patients, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getEnv } from '@/env';
import { marcarRespondida, pacienteDaDuvida, travarDuvidaParaResponder } from '@/modules/ia/nutri-paciente/duvidas';
import { detectarRisco } from '@/modules/ia/nutri-paciente/sinais-risco';
import { emHorarioSilencioso } from '@/modules/notificacoes/agendar';
import { idValido, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { LIMITE_FOTOS_DIA, LIMITE_MENSAGENS_DIA, LIMITE_MENSAGENS_HORA, MSG_MENSAGENS, MSG_PORTAL_MENSAGENS, RISCO_DO_TEXTO_FIXO, TEXTO_MAX, type CodigoTextoFixo } from './constantes';
import { avisarNutriDeMensagem, avisarPaciente } from './avisos';
import { dentroDoHorario, horarioParaPaciente, type Faixa } from './horario';
import { exigirNutri, exigirPacienteComConta } from './sessao';

export type CodigoErroDeEnvio = 'vazio' | 'longo' | 'conversa' | 'carimbo' | 'muitas';
/**
 * O erro com o texto exato da §6.2 do lado que enviou (painel ou portal). `textoFixo` só no `muitas` do paciente com sinal
 * de risco no texto recusado (revisão da T3, M8): a mensagem não é gravada, mas a tela mostra o socorro (RN-449).
 */
export type ErroDeEnvio = { erro: CodigoErroDeEnvio; mensagem: string; textoFixo?: CodigoTextoFixo };

const ERROS_PAINEL: Record<Exclude<CodigoErroDeEnvio, 'muitas'>, string> = {
  vazio: MSG_MENSAGENS.erros.semConteudo,
  longo: MSG_MENSAGENS.erros.textoLongo,
  conversa: MSG_MENSAGENS.erros.conversaFechada,
  carimbo: MSG_MENSAGENS.erros.semCarimbo,
};
const ERROS_PORTAL: Record<Exclude<CodigoErroDeEnvio, 'carimbo'>, string> = {
  vazio: MSG_PORTAL_MENSAGENS.erros.semConteudo,
  longo: MSG_PORTAL_MENSAGENS.erros.textoLongo,
  conversa: MSG_PORTAL_MENSAGENS.erros.pausadaNoEnvio,
  muitas: MSG_PORTAL_MENSAGENS.erros.muitas,
};
const erroPainel = (erro: keyof typeof ERROS_PAINEL): ErroDeEnvio => ({ erro, mensagem: ERROS_PAINEL[erro] });
const erroPortal = (erro: keyof typeof ERROS_PORTAL): ErroDeEnvio => ({ erro, mensagem: ERROS_PORTAL[erro] });

/**
 * RN-444: o texto sem espaços nas pontas, de 1 a 2.000 caracteres contados como o Postgres conta (pontos de código, como o
 * CHECK chat_mensagens_texto_tamanho). O NUL e o surrogate sem par saem antes (SUS-109: o 22021 levaria o texto ao log).
 * Rodada da T9 (pendência da T8, interface M1): a quebra de linha do formulário (`\r\n`, ou `\r` sozinho) vira `\n` antes
 * de contar e de gravar — o `maxLength` do campo conta a quebra como 1, e o texto que coube nele não volta como `longo`.
 */
export function textoDoEnvio(texto: unknown): string | 'vazio' | 'longo' {
  const t = typeof texto === 'string' ? textoDoFormulario(texto) : '';
  if (!t) return 'vazio';
  return [...t].length > TEXTO_MAX ? 'longo' : t;
}

type Titular = { id: string; status: string; anonimizadoEm: Date | null };
async function travarTitular(tx: Tx, patientId: string, modo: 'share' | 'update'): Promise<Titular | undefined> {
  const [p] = await tx
    .select({ id: patients.id, status: patients.status, anonimizadoEm: patients.anonimizadoEm })
    .from(patients)
    .where(sql`${patients.id} = ${patientId}`)
    .for(modo);
  return p;
}
const ativo = (p: Titular) => p.status === 'ativo' && !p.anonimizadoEm;

/**
 * RN-447 / RN-475: as conferências do envio da nutricionista, com as travas na ordem global — paciente (FOR SHARE) → conversa
 * (FOR NO KEY UPDATE). Titular ativo e conversa liberada e não pausada (`conversa`), carimbo do consultório (`carimbo`).
 * Paciente fora do consultório → PacienteNaoEncontradoError. Usada pelo envio de texto e pelo do anexo (T8a, `anexos.ts`, no
 * antesDaReserva, depois da trava do consultório).
 */
export async function conferirEnvioDaNutri(tx: Tx, ctx: TenantContext, patientId: string): Promise<{ patientId: string; fuso: string } | 'conversa' | 'carimbo'> {
  const p = await travarTitular(tx, patientId, 'share');
  if (!p) throw new PacienteNaoEncontradoError();
  if (!ativo(p)) return 'conversa';
  const [c] = await tx
    .select({ liberadaEm: chatConversas.liberadaEm, pausadaEm: chatConversas.pausadaEm })
    .from(chatConversas)
    .where(sql`${chatConversas.tenantId} = ${ctx.tenantId} and ${chatConversas.patientId} = ${p.id}`)
    .for('no key update');
  if (!c?.liberadaEm || c.pausadaEm) return 'conversa';
  const [t] = await tx.select({ nome: tenants.nomeProfissional, crn: tenants.crn, fuso: tenants.fuso }).from(tenants).where(sql`${tenants.id} = ${ctx.tenantId}`);
  if (!t?.nome || !t.crn) return 'carimbo';
  return { patientId: p.id, fuso: t.fuso };
}

/**
 * US-441: a nutricionista envia texto ao paciente. Conferências (nada gravado em nenhuma): texto, titular ativo e conversa
 * liberada e não pausada (`conversa`), carimbo do consultório (`carimbo`, RN-475). O carimbo vai para a linha pelo gatilho.
 * Paciente fora do consultório → PacienteNaoEncontradoError. Com anexo, o envio é o `salvarAnexoDaNutri` (T8a, `anexos.ts`):
 * lá o texto é opcional.
 */
export async function enviarComoNutri(
  ctx: TenantContext,
  patientId: string,
  i: { texto: string },
  db: Db = getDb(),
  /** Só para os testes de concorrência: roda depois do INSERT, com as travas seguras, antes do commit. */
  o: { aposGravar?: () => Promise<void> } = {},
): Promise<{ id: string } | ErroDeEnvio> {
  exigirNutri(ctx);
  if (!idValido(patientId)) throw new PacienteNaoEncontradoError();
  const texto = textoDoEnvio(i?.texto);
  if (texto === 'vazio' || texto === 'longo') return erroPainel(texto);
  return withTenant(
    ctx,
    async (tx) => {
      const ok = await conferirEnvioDaNutri(tx, ctx, patientId);
      if (typeof ok === 'string') return erroPainel(ok);
      const [m] = await tx
        .insert(chatMensagens)
        .values({ tenantId: ctx.tenantId, patientId: ok.patientId, autor: 'nutri', autorUserId: ctx.actorUserId!, texto })
        .returning({ id: chatMensagens.id });
      // RN-456: push e e-mail ao paciente, agrupados, na mesma transação (depois das travas do paciente e da conversa)
      await avisarPaciente(tx, { tenant: { id: ctx.tenantId, fuso: ok.fuso }, patientId: ok.patientId, tipo: 'chat_mensagem', agora: new Date() });
      await o.aposGravar?.();
      return { id: m.id };
    },
    db,
  );
}

/**
 * US-447 (RN-460; CH-D13): a nutricionista responde pela conversa a dúvida que a IA Nutri encaminhou. Uma transação, com as
 * travas na ordem global (RN-447 v0.3): o paciente da dúvida (lido sem trava) → paciente FOR SHARE e conversa FOR NO KEY
 * UPDATE (conferirEnvioDaNutri: titular ativo, conversa liberada e não pausada, carimbo) → a dúvida FOR UPDATE, reconferida
 * aberta e sem o selo de quem desativou a IA Nutri → INSERT da mensagem com `duvida_em` = `created_at` da dúvida (copiado no
 * banco, com os microssegundos; o texto da dúvida NUNCA vai para a mensagem, CH-D13) → a dúvida `respondida` em nome da
 * usuária → `avisarPaciente('chat_mensagem')` (sem `duvida_vista`). Nada é gravado em `ja_tratada` (resolvida enquanto ela
 * escrevia: quem perde a corrida com "Marcar como vista" espera a trava da dúvida e a lê resolvida), `nao_liberada`
 * (conversa não liberada, pausada ou titular inativo), `indisponivel` (apagada pelos 180 dias, com o selo de quem desativou,
 * de outro consultório, de outro paciente que não o `patientId` da tela, ou id inválido) nem no erro do texto ou do carimbo.
 * Texto só (o anexo vai pela conversa sem a dúvida). Rodada da T9: o `patientId` da tela é obrigatório (revisor-rls, M1) e,
 * com o selo `risco` (revisão CFN, DP-18), a mensagem é gravada e avisada, mas a dúvida NÃO é tocada — continua na fila até
 * "Marcar como vista", depois do contato; o retorno diz `risco: true`. Nem `aberta_pela_nutri_em` muda (re-revisão RLS da
 * rodada da T9, M1): o alerta de risco (risco-job), o alerta ao admin (retencao) e a guarda D22 leem esse marcador, e a
 * faixa não mostra a pergunta — quem abre a dúvida pela tela já o gravou em abrirDuvida.
 */
export async function responderDuvidaPelaConversa(
  ctx: TenantContext,
  duvidaId: string,
  i: { texto: string; /** O paciente da conversa aberta na tela (obrigatório): a dúvida de outro paciente é `indisponivel`. */ patientId: string },
  db: Db = getDb(),
  /** Só para os testes de concorrência: `aposTravar` com as travas seguras, antes de gravar; `aposGravar`, antes do commit. */
  o: { aposTravar?: (tx: Tx) => Promise<void>; aposGravar?: () => Promise<void> } = {},
): Promise<{ id: string; risco: boolean } | 'ja_tratada' | 'nao_liberada' | 'indisponivel' | ErroDeEnvio> {
  exigirNutri(ctx);
  const texto = textoDoEnvio(i?.texto);
  if (texto === 'vazio' || texto === 'longo') return erroPainel(texto);
  if (!idValido(duvidaId) || !idValido(i?.patientId)) return 'indisponivel';
  return withTenant(
    ctx,
    async (tx) => {
      const patientId = await pacienteDaDuvida(tx, duvidaId);
      if (!patientId || patientId !== i.patientId) return 'indisponivel';
      const ok = await conferirEnvioDaNutri(tx, ctx, patientId);
      if (ok === 'conversa') return 'nao_liberada';
      if (ok === 'carimbo') return erroPainel('carimbo');
      const duvida = await travarDuvidaParaResponder(tx, duvidaId);
      if (typeof duvida === 'string') return duvida;
      await o.aposTravar?.(tx);
      const agora = new Date();
      const [m] = await tx
        .insert(chatMensagens)
        .values({
          tenantId: ctx.tenantId,
          patientId: ok.patientId,
          autor: 'nutri',
          autorUserId: ctx.actorUserId!,
          texto,
          duvidaEm: sql`(select d.created_at from ia_nutri_mensagens d where d.id = ${duvidaId})`,
        })
        .returning({ id: chatMensagens.id });
      // DP-18 (revisão CFN da T9): com o selo `risco`, a dúvida fica como está — na fila até "Marcar como vista", depois do
      // contato, e sem marcar a abertura (re-revisão RLS, M1: o marcador silenciaria o alerta de risco)
      if (!duvida.risco) await marcarRespondida(tx, ctx, duvidaId, agora);
      // RN-456: o push e o e-mail de mensagem (agrupados), depois das travas do paciente, da conversa e da dúvida
      await avisarPaciente(tx, { tenant: { id: ctx.tenantId, fuso: ok.fuso }, patientId: ok.patientId, tipo: 'chat_mensagem', agora });
      await o.aposGravar?.();
      return { id: m.id, risco: duvida.risco };
    },
    db,
  );
}

/**
 * RN-458: o instante está "no horário" do aviso por e-mail à nutricionista — dentro das faixas com o horário ligado; com o
 * horário desligado, fora do silêncio das 21h às 8h. Lido SEM trava (snapshot simples) e ANTES de app_chat_aviso_nutri_devido:
 * salvarConfiguracao trava chat_configuracoes e depois chat_avisos_nutri, e a função trava chat_avisos_nutri — uma trava em
 * chat_configuracoes depois da função fecharia o ciclo (deadlock).
 */
async function noHorarioDoAviso(tx: Tx, tenantId: string, agora: Date): Promise<boolean> {
  const [t] = await tx.select({ fuso: tenants.fuso }).from(tenants).where(sql`${tenants.id} = ${tenantId}`);
  return avisoNoHorario(await horarioParaPaciente(tx), t.fuso, agora);
}

/**
 * RN-458, puro: dentro das faixas com o horário ligado; com o horário desligado — ou ligado sem nenhuma faixa (revisão da
 * T3, M7: não há horário definido) —, fora do silêncio das 21h às 8h no fuso do consultório.
 */
export function avisoNoHorario(h: { horarioAtivo: boolean; faixas: readonly Faixa[] }, fuso: string, agora: Date): boolean {
  return h.horarioAtivo && h.faixas.length > 0 ? dentroDoHorario(h.faixas, fuso, agora) : !emHorarioSilencioso(agora, fuso);
}

type EnvioDoPaciente = { id: string; textoFixo: CodigoTextoFixo | null };
/** O que o envio do paciente grava além do texto: a foto (T8b), em processamento, com o original do próprio paciente. */
export type FotoDoEnvio = { originalPath: string; bytes: number };

/**
 * RN-447, fase 1 do envio do paciente: trava o paciente (FOR UPDATE, a trava das ações do paciente) → confere titular,
 * conversa e limites (30 na última hora, 200 no dia; com foto, também 20 fotos no dia) → risco do texto. Nada gravado. No
 * envio com foto (T8b, `salvarFotoDoPaciente`), roda no `antesDaReserva` de salvarArquivo — a trava do paciente vem antes da
 * do tenant (cota), e os limites são conferidos sob ela (duas requisições ao mesmo tempo não passam do teto).
 */
export async function conferirDoPaciente(
  tx: Tx,
  ctx: TenantContext,
  o: { texto: string | null; foto: boolean },
): Promise<{ textoFixo: CodigoTextoFixo | null } | ErroDeEnvio | 'limite_fotos'> {
  const patientId = ctx.patientId!;
  const p = await travarTitular(tx, patientId, 'update');
  if (!p || !ativo(p)) return erroPortal('conversa');
  const [c] = await tx
    .select({ liberadaEm: chatConversas.liberadaEm, pausadaEm: chatConversas.pausadaEm })
    .from(chatConversas)
    .where(sql`${chatConversas.tenantId} = ${ctx.tenantId} and ${chatConversas.patientId} = ${patientId}`);
  if (!c?.liberadaEm || c.pausadaEm) return erroPortal('conversa');
  // RN-447: 30 na última hora e 200 no dia (no fuso do consultório), contadas no banco (nenhum Date do JS filtra criada_em).
  // O limite inferior (o menor dos dois inícios) deixa o índice da conversa ler só a janela, nunca o histórico (revisão da T3,
  // M1). `materialized` e a coluna `desde` pronta: inlinada, a comparação viraria `criada_em >= least(…)`, que a RLS de
  // chat_mensagens (barreira de segurança) não promove a condição do índice (EXPLAIN no relatório da T3)
  const [n] = (
    await tx.execute<{ hora: number; dia: number; fotos: number }>(sql`
      with t as materialized (
        select h.hora, h.dia, least(h.hora, h.dia) as desde
          from (select now() - interval '1 hour' as hora, (date_trunc('day', now() at time zone fuso) at time zone fuso) as dia
                  from tenants where id = ${ctx.tenantId}) h)
      select count(*) filter (where m.criada_em > t.hora)::int as hora,
             count(*) filter (where m.criada_em >= t.dia)::int as dia,
             count(*) filter (where m.criada_em >= t.dia and m.anexo_tipo is not null)::int as fotos
        from t join chat_mensagens m on m.criada_em >= t.desde
       where m.tenant_id = ${ctx.tenantId} and m.patient_id = ${patientId} and m.autor = 'paciente'`)
  ).rows;
  const sinal = o.texto === null ? null : detectarRisco(o.texto);
  if (n.hora >= LIMITE_MENSAGENS_HORA || n.dia >= LIMITE_MENSAGENS_DIA) {
    // revisão da T3, M8 (segurança do paciente): a mensagem não é gravada, mas o socorro aparece (RN-449)
    return sinal ? { ...erroPortal('muitas'), textoFixo: sinal.textoFixo } : erroPortal('muitas');
  }
  if (o.foto && n.fotos >= LIMITE_FOTOS_DIA) return 'limite_fotos';
  return { textoFixo: sinal?.textoFixo ?? null };
}

/**
 * RN-447, fase 2 (depois de conferirDoPaciente, na mesma transação): app_chat_aviso_nutri_devido → INSERT → e-mail à
 * nutricionista. A função do aviso roda em TODO envio que vai ser gravado (nunca num envio recusado) e ANTES do INSERT
 * (CH-D72): o FOR UPDATE dela, com a trava do paciente, serializa os envios, e a ordem de `criada_em` segue a ordem de
 * commit. O retorno dela fica só aqui dentro (o e-mail à nutricionista, avisarNutriDeMensagem, depois do INSERT); a resposta
 * ao paciente não depende dele (canal lateral, CH-D70). Com foto (T8b), a mensagem nasce `processando` com o original (a
 * política paciente_chat_envio amarra o ponteiro ao stored_files do próprio paciente), no `registrar` de salvarArquivo.
 */
export async function gravarDoPaciente(tx: Tx, ctx: TenantContext, o: { texto: string | null; textoFixo: CodigoTextoFixo | null; foto?: FotoDoEnvio }): Promise<EnvioDoPaciente> {
  const noHorario = await noHorarioDoAviso(tx, ctx.tenantId, new Date());
  const [aviso] = (await tx.execute<{ devido: boolean }>(sql`select app_chat_aviso_nutri_devido(${noHorario}) as devido`)).rows;
  const [m] = await tx
    .insert(chatMensagens)
    .values({
      tenantId: ctx.tenantId,
      patientId: ctx.patientId!,
      autor: 'paciente',
      autorUserId: ctx.actorUserId!,
      texto: o.texto,
      risco: o.textoFixo ? RISCO_DO_TEXTO_FIXO[o.textoFixo] : null,
      ...(o.foto ? { anexoStatus: 'processando', anexoTipo: 'imagem', anexoOriginalPath: o.foto.originalPath, anexoBytes: o.foto.bytes } : {}),
    })
    .returning({ id: chatMensagens.id });
  // RN-458: o e-mail sai (ou não) aqui dentro; nada dele volta ao paciente
  await avisarNutriDeMensagem(tx, { tenant: { id: ctx.tenantId }, devido: aviso.devido === true, appUrl: getEnv().APP_URL });
  return { id: m.id, textoFixo: o.textoFixo };
}

/**
 * US-443: o paciente envia texto à nutricionista. Devolve o `textoFixo` do sinal de risco (a tela mostra o socorro, RN-449)
 * ou um erro com o texto do portal; nada é gravado no erro. A resposta tem sempre as mesmas chaves — nunca diz se o e-mail
 * à nutricionista saiu (CH-D70). Só a sessão de paciente com conta (RN-440).
 */
export async function enviarComoPaciente(ctx: TenantContext, i: { texto: string }, db: Db = getDb()): Promise<{ id: string; textoFixo: CodigoTextoFixo | null } | ErroDeEnvio> {
  exigirPacienteComConta(ctx);
  const texto = textoDoEnvio(i?.texto);
  if (texto === 'vazio' || texto === 'longo') return erroPortal(texto);
  const r = await withTenant(
    ctx,
    async (tx) => {
      const ok = await conferirDoPaciente(tx, ctx, { texto, foto: false });
      if (ok === 'limite_fotos' || 'erro' in ok) return ok as ErroDeEnvio; // sem foto, nunca 'limite_fotos'
      return gravarDoPaciente(tx, ctx, { texto, textoFixo: ok.textoFixo });
    },
    db,
  );
  return 'erro' in r ? r : { id: r.id, textoFixo: r.textoFixo };
}
