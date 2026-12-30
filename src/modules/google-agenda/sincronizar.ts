import { and, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { enqueueEmail } from '@/email/queue';
import { urlDoApp } from '@/lib/url-do-app';
import { emailsDaNutri } from '@/modules/agenda/aviso-nutri';
import type { Db, Tx } from '@/db/client';
import { appointments, availabilityBlocks, googleAgendaConexoes, googleAgendaEventos, locaisAtendimento, patients, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { STATUS_OCUPA } from '@/modules/agenda/status';
import { inicioDoDia } from '@/modules/agenda/fuso';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { recordAudit } from '@/modules/plataforma/audit';
import { listarTenantsParaVarredura, tenantEmUso } from '@/modules/plataforma/tenant-status';
import { criarApi, type ApiGoogle, type ErroGoogle } from './api';
import { CAMINHO_DA_TELA } from './ambiente';
import { AVISO_RECONECTAR_HORAS, JANELA_FUTURO_DIAS, JANELA_PASSADO_DIAS, MAX_CHAMADAS_POR_RODADA, PRAZO_DA_RODADA_MS, type EnderecosGoogle } from './constantes';
import { corpoLevaNome, hashDoEvento, montarEvento, type CorpoDoEvento, type OrigemDoEvento, type StatusNoGoogle } from './evento';
import { accessToken } from './token';

/**
 * Plano 29 (RN-613, RN-616, RN-617, RN-632, TN-D44, TN-D71, TN-D73): a varredura por diferença que mantém a agenda do Google.
 * SÓ o worker importa (RN-639). Lê `appointments` e `availability_blocks` sem tocar nos caminhos que gravam a agenda (C-603),
 * compara com o que já foi enviado (`google_agenda_eventos`, hash por evento) e envia só a diferença. Nenhuma chamada HTTP com
 * transação aberta: ler → fechar → chamar o Google → abrir outra transação curta para gravar, sempre travando a conexão
 * `FOR SHARE` e conferindo `ativa` e o mesmo `calendario_id`. Log só com `tenantId`, contagens e códigos (RN-633).
 */

/** RN-613 (TN-D73): com o Plano 23 na `main`, `STATUS_OCUPA` (inclui `solicitada`) mais `realizada` e `faltou`. */
export const STATUS_NO_GOOGLE: readonly StatusNoGoogle[] = [...(STATUS_OCUPA as readonly StatusNoGoogle[]), 'realizada', 'faltou'];

export type DepsDaVarredura = {
  fetch?: typeof fetch;
  enderecos: EnderecosGoogle;
  clientId: string;
  clientSecret: string;
  appUrl: string;
  /** Relógio injetável (ms): o prazo de 120 s é conferido antes de cada chamada. */
  relogio?: () => number;
};

export type ResultadoDaRodada = {
  inseridos: number;
  alterados: number;
  apagados: number;
  falhas: number;
  parouPor?: 'teto' | 'prazo' | 'recusa' | 'conexao_mudou';
};

type Desejado = { tipo: 'consulta' | 'bloqueio'; id: string; inicio: Date; corpo: CorpoDoEvento; hash: string; levaNome: boolean; patientId: string | null };
type Existente = { origem: 'consulta' | 'bloqueio'; origemId: string; googleEventId: string; conteudoHash: string | null; comNome: boolean };
type Operacao =
  | { acao: 'upsert'; alvo: Desejado; existente: Existente | undefined }
  | { acao: 'apagar'; existente: Existente };

const chave = (tipo: string, id: string) => `${tipo}:${id}`;

/** Trava a conexão `FOR SHARE` e confere `ativa` e a mesma agenda (a desconexão e a reconexão pegam `FOR UPDATE`). */
async function conexaoSegue(tx: Tx, tenantId: string, calendarioId: string): Promise<boolean> {
  const [c] = await tx
    .select({ estado: googleAgendaConexoes.estado, calendarioId: googleAgendaConexoes.calendarioId })
    .from(googleAgendaConexoes)
    .where(eq(googleAgendaConexoes.tenantId, tenantId))
    .for('share');
  return !!c && c.estado === 'ativa' && c.calendarioId === calendarioId;
}

/**
 * Uma rodada de um consultório (RN-616). Sem conexão `ativa`, não faz nada. `parouPor`: o que interrompeu (o resto fica para a
 * próxima rodada, mais próximas de hoje primeiro).
 */
export async function sincronizarTenant(db: Db, tenantId: string, agora: Date, deps: DepsDaVarredura): Promise<ResultadoDaRodada> {
  const relogio = deps.relogio ?? Date.now;
  const inicioDaRodada = relogio();
  const r: ResultadoDaRodada = { inseridos: 0, alterados: 0, apagados: 0, falhas: 0 };
  const ctx: TenantContext = { tenantId, role: 'worker' };

  // (1) transação curta: a conexão, as origens e os eventos já enviados
  const lido = await withTenant(
    ctx,
    async (tx) => {
      const [con] = await tx.select().from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, tenantId));
      if (!con || con.estado !== 'ativa') return null;
      const [t] = await db.select({ fuso: tenants.fuso, endereco: tenants.enderecoConsultorio }).from(tenants).where(eq(tenants.id, tenantId));
      if (!t) return null;
      const hoje = hojeNoFuso(t.fuso, agora);
      const minimo = inicioDoDia(somarDias(hoje, -JANELA_PASSADO_DIAS), t.fuso);
      const maximo = inicioDoDia(somarDias(hoje, JANELA_FUTURO_DIAS), t.fuso);
      // (2) linha de outra agenda conta como ausente e sai da tabela, sem chamar o Google
      await tx.delete(googleAgendaEventos).where(and(eq(googleAgendaEventos.tenantId, tenantId), ne(googleAgendaEventos.calendarioId, con.calendarioId)));
      const consultas = await tx
        .select({
          id: appointments.id,
          patientId: appointments.patientId,
          inicio: appointments.inicio,
          fim: appointments.fim,
          modalidade: appointments.modalidade,
          status: appointments.status,
          localNome: locaisAtendimento.nome,
          localEndereco: locaisAtendimento.endereco,
          pacienteNome: patients.nome,
          pacienteStatus: patients.status,
          pacienteAnonimizadoEm: patients.anonimizadoEm,
        })
        .from(appointments)
        .leftJoin(patients, eq(patients.id, appointments.patientId))
        .leftJoin(locaisAtendimento, eq(locaisAtendimento.id, appointments.localId))
        .where(and(eq(appointments.tenantId, tenantId), inArray(appointments.status, [...STATUS_NO_GOOGLE]), gte(appointments.fim, minimo), lt(appointments.inicio, maximo)));
      const bloqueios = await tx
        .select({ id: availabilityBlocks.id, inicio: availabilityBlocks.inicio, fim: availabilityBlocks.fim })
        .from(availabilityBlocks)
        .where(and(eq(availabilityBlocks.tenantId, tenantId), gte(availabilityBlocks.fim, minimo), lt(availabilityBlocks.inicio, maximo)));
      const enviados = await tx.select().from(googleAgendaEventos).where(eq(googleAgendaEventos.tenantId, tenantId));
      return { con, t, consultas, bloqueios, enviados };
    },
    db,
  );
  if (!lido) return r;
  const { con, t } = lido;
  const calendarioId = con.calendarioId;

  // o corpo de cada origem; o nome só com a opção ligada, titular ativo ou arquivado e não anonimizado (RN-615)
  const desejados = new Map<string, Desejado>();
  for (const c of lido.consultas) {
    const nomeLiberado = con.enviarNome && (c.pacienteStatus === 'ativo' || c.pacienteStatus === 'arquivado') && c.pacienteAnonimizadoEm === null;
    const origem: OrigemDoEvento = {
      tipo: 'consulta',
      id: c.id,
      inicio: c.inicio,
      fim: c.fim,
      modalidade: c.modalidade as 'presencial' | 'online',
      status: c.status as StatusNoGoogle,
      local: c.localNome ? { nome: c.localNome, endereco: c.localEndereco } : null,
      nomeDoPaciente: nomeLiberado ? (c.pacienteNome ?? null) : null,
    };
    const corpo = montarEvento(origem, { fuso: t.fuso, appUrl: deps.appUrl, enderecoDoPerfil: t.endereco ?? null, comNome: nomeLiberado });
    desejados.set(chave('consulta', c.id), { tipo: 'consulta', id: c.id, inicio: c.inicio, corpo, hash: hashDoEvento(corpo), levaNome: corpoLevaNome(origem, nomeLiberado), patientId: c.patientId });
  }
  for (const b of lido.bloqueios) {
    const corpo = montarEvento({ tipo: 'bloqueio', id: b.id, inicio: b.inicio, fim: b.fim }, { fuso: t.fuso, appUrl: deps.appUrl, enderecoDoPerfil: null, comNome: false });
    desejados.set(chave('bloqueio', b.id), { tipo: 'bloqueio', id: b.id, inicio: b.inicio, corpo, hash: hashDoEvento(corpo), levaNome: false, patientId: null });
  }
  const enviados = new Map<string, Existente>();
  for (const e of lido.enviados) if (e.calendarioId === calendarioId) enviados.set(chave(e.origem, e.origemId), e);

  // (3) as diferenças: sem origem → apagar (primeiro: é o que sai do Google); hash diferente ou nulo → enviar, a mais próxima de hoje primeiro
  const ops: Operacao[] = [];
  for (const [k, e] of enviados) if (!desejados.has(k)) ops.push({ acao: 'apagar', existente: e });
  const pendentes: Operacao[] = [];
  for (const [k, d] of desejados) {
    const e = enviados.get(k);
    if (!e || e.conteudoHash === null || e.conteudoHash !== d.hash) pendentes.push({ acao: 'upsert', alvo: d, existente: e });
  }
  const dist = (o: Operacao) => (o.acao === 'upsert' ? Math.abs(o.alvo.inicio.getTime() - agora.getTime()) : 0);
  pendentes.sort((a, b) => dist(a) - dist(b));
  ops.push(...pendentes);

  // o access token só é pedido se alguma operação for chamar o Google (nada a mudar = nenhuma chamada)
  let api: ApiGoogle | null = null;
  let falhaDeToken: 'token_revogado' | 'erro_google' | null = null;
  const apiPronta = async (): Promise<ApiGoogle | null> => {
    if (api) return api;
    if (falhaDeToken) return null;
    const t = await accessToken(db, tenantId, { fetch: deps.fetch, enderecos: deps.enderecos, clientId: deps.clientId, clientSecret: deps.clientSecret });
    if ('erro' in t) {
      falhaDeToken = t.erro;
      return null;
    }
    return (api = criarApi({ fetch: deps.fetch, enderecos: deps.enderecos, accessToken: t.token }));
  };

  let chamadas = 0;
  let falhaTemporaria = false;
  let motivoDaRecusa: 'token_revogado' | 'agenda_apagada' | null = null;
  /** Traduz um erro do Google para o fim da rodada; `true` = a rodada para aqui. */
  const tratar = (erro: ErroGoogle): boolean => {
    if (erro === 'token_revogado' || erro === 'agenda_apagada') {
      r.parouPor = 'recusa';
      motivoDaRecusa = erro;
    } else {
      falhaTemporaria = true;
      r.falhas++;
    }
    return true;
  };

  for (const op of ops) {
    if (chamadas >= MAX_CHAMADAS_POR_RODADA) {
      r.parouPor = 'teto';
      break;
    }
    if (relogio() - inicioDaRodada >= PRAZO_DA_RODADA_MS) {
      r.parouPor = 'prazo';
      break;
    }
    const g = await apiPronta();
    if (!g) {
      tratar(falhaDeToken ?? 'erro_google');
      break;
    }

    if (op.acao === 'apagar') {
      chamadas++;
      const res = await g.apagar(calendarioId, op.existente.googleEventId);
      if (res !== 'ok' && res.erro !== 'nao_existe') {
        tratar(res.erro);
        break;
      }
      const segue = await withTenant(
        ctx,
        async (tx) => {
          if (!(await conexaoSegue(tx, tenantId, calendarioId))) return false;
          await tx.delete(googleAgendaEventos).where(and(eq(googleAgendaEventos.tenantId, tenantId), eq(googleAgendaEventos.origem, op.existente.origem), eq(googleAgendaEventos.origemId, op.existente.origemId)));
          return true;
        },
        db,
      );
      if (!segue) {
        r.parouPor = 'conexao_mudou';
        break;
      }
      r.apagados++;
      continue;
    }

    const { alvo, existente } = op;
    // intenção, ANTES da chamada (TN-D71): "pode existir no Google"; com nome, também o `exportar` (RN-632)
    const intencao = await withTenant(
      ctx,
      async (tx) => {
        if (!(await conexaoSegue(tx, tenantId, calendarioId))) return false;
        await tx
          .insert(googleAgendaEventos)
          .values({ tenantId, origem: alvo.tipo, origemId: alvo.id, calendarioId, googleEventId: alvo.corpo.id, conteudoHash: null, comNome: alvo.levaNome })
          .onConflictDoUpdate({
            target: [googleAgendaEventos.tenantId, googleAgendaEventos.origem, googleAgendaEventos.origemId],
            set: { calendarioId, googleEventId: alvo.corpo.id, conteudoHash: null, comNome: alvo.levaNome, enviadoEm: sql`now()` },
          });
        if (alvo.levaNome) await recordAudit(tx, { acao: 'exportar', entidade: 'google_agenda', entidadeId: alvo.id, patientId: alvo.patientId });
        return true;
      },
      db,
    );
    if (!intencao) {
      r.parouPor = 'conexao_mudou';
      break;
    }
    // a chamada, sem transação aberta (insert 409 → patch; patch 404/410 → insert)
    let inseriu = !existente;
    chamadas++;
    let res = existente ? await g.atualizar(calendarioId, alvo.corpo) : await g.inserir(calendarioId, alvo.corpo);
    if (res !== 'ok' && existente && res.erro === 'nao_existe') {
      chamadas++;
      inseriu = true;
      res = await g.inserir(calendarioId, alvo.corpo);
    } else if (res !== 'ok' && !existente && res.erro === 'ja_existe') {
      chamadas++;
      inseriu = false;
      res = await g.atualizar(calendarioId, alvo.corpo);
    }
    if (res !== 'ok') {
      tratar(res.erro === 'ja_existe' || res.erro === 'nao_existe' ? 'erro_google' : res.erro);
      break;
    }
    const segue = await withTenant(
      ctx,
      async (tx) => {
        if (!(await conexaoSegue(tx, tenantId, calendarioId))) return false;
        await tx
          .update(googleAgendaEventos)
          .set({ conteudoHash: alvo.hash, comNome: alvo.levaNome, enviadoEm: sql`now()` })
          .where(and(eq(googleAgendaEventos.tenantId, tenantId), eq(googleAgendaEventos.origem, alvo.tipo), eq(googleAgendaEventos.origemId, alvo.id)));
        return true;
      },
      db,
    );
    if (!segue) {
      r.parouPor = 'conexao_mudou';
      break;
    }
    if (inseriu) r.inseridos++;
    else r.alterados++;
  }

  // RN-619: a recusa leva a conexão a `reconectar` (só se ainda `ativa` e na mesma agenda) e avisa por e-mail
  if (motivoDaRecusa) await pedirReconexao(db, tenantId, calendarioId, motivoDaRecusa, agora, deps.appUrl);

  // (5) a saúde da conexão (TN-D80): sem falha temporária → último envio; com ela → a falha e o começo da série
  if (r.parouPor !== 'conexao_mudou' && r.parouPor !== 'recusa') {
    await withTenant(
      ctx,
      async (tx) => {
        if (!(await conexaoSegue(tx, tenantId, calendarioId))) return;
        const quando = sql`${agora.toISOString()}::timestamptz`;
        await tx
          .update(googleAgendaConexoes)
          .set(
            falhaTemporaria
              ? { ultimaFalhaEm: agora, falhandoDesde: sql`coalesce(${googleAgendaConexoes.falhandoDesde}, ${quando})`, updatedAt: agora }
              : { ultimoEnvioEm: agora, falhandoDesde: null, updatedAt: agora },
          )
          .where(and(eq(googleAgendaConexoes.tenantId, tenantId), eq(googleAgendaConexoes.estado, 'ativa'), eq(googleAgendaConexoes.calendarioId, calendarioId)));
      },
      db,
    );
  }
  logger.info({ tenantId, inseridos: r.inseridos, alterados: r.alterados, apagados: r.apagados, falhas: r.falhas, parouPor: r.parouPor }, 'google agenda: rodada');
  return r;
}

/**
 * RN-619: `UPDATE … SET estado = 'reconectar', motivo = … WHERE estado = 'ativa' AND calendario_id = <lido>` sob a trava da linha.
 * Sem linha afetada (a conexão foi desconectada ou reconectada no meio) nada muda e nenhum e-mail sai. Com linha, um e-mail
 * `google_agenda_reconectar` a cada nutricionista, no máximo um a cada 24 h (`aviso_reconectar_em`), na mesma transação. O worker
 * nunca leva `reconectar` → `ativa`: só a reconexão da nutricionista.
 */
async function pedirReconexao(db: Db, tenantId: string, calendarioId: string, motivo: 'token_revogado' | 'agenda_apagada', agora: Date, appUrl: string): Promise<void> {
  await withTenant(
    { tenantId, role: 'worker' },
    async (tx) => {
      const [c] = await tx
        .select({ aviso: googleAgendaConexoes.avisoReconectarEm })
        .from(googleAgendaConexoes)
        .where(and(eq(googleAgendaConexoes.tenantId, tenantId), eq(googleAgendaConexoes.estado, 'ativa'), eq(googleAgendaConexoes.calendarioId, calendarioId)))
        .for('update');
      if (!c) return;
      const avisar = c.aviso === null || agora.getTime() - c.aviso.getTime() > AVISO_RECONECTAR_HORAS * 3_600_000;
      await tx
        .update(googleAgendaConexoes)
        .set({ estado: 'reconectar', motivo, updatedAt: agora, ...(avisar ? { avisoReconectarEm: agora } : {}) })
        .where(and(eq(googleAgendaConexoes.tenantId, tenantId), eq(googleAgendaConexoes.estado, 'ativa'), eq(googleAgendaConexoes.calendarioId, calendarioId)));
      if (!avisar) return;
      const link = urlDoApp(appUrl, CAMINHO_DA_TELA);
      for (const para of await emailsDaNutri(tx, tenantId)) await enqueueEmail({ tipo: 'google_agenda_reconectar', para, link }, { tenantId, tx });
    },
    db,
  );
}

/**
 * A varredura de 2 em 2 min (job `google-agenda-varredura`): percorre os consultórios — um `withTenant` `worker` por consultório,
 * porque com FORCE RLS uma consulta sem tenant devolve 0 linhas — e enfileira `google-agenda` de cada um com a conexão `ativa`
 * (`singletonKey` = tenantId). Consultório suspenso é pulado (RN-630); E2-05: também o fora de uso (só exportar, encerrada). Devolve quantos enfileirou.
 */
export async function sincronizarTodos(db: Db, agora: Date, deps: { boss: PgBoss }): Promise<number> {
  void agora; // a varredura só enfileira; a janela de cada consultório é lida na rodada dele
  const ativo = tenantEmUso;
  let n = 0;
  for (const t of await listarTenantsParaVarredura(db)) {
    if (!(await ativo(db, t.id))) continue;
    const tem = await withTenant(
      { tenantId: t.id, role: 'worker' },
      async (tx) => (await tx.select({ id: googleAgendaConexoes.id }).from(googleAgendaConexoes).where(and(eq(googleAgendaConexoes.tenantId, t.id), eq(googleAgendaConexoes.estado, 'ativa')))).length > 0,
      db,
    );
    if (!tem) continue;
    await deps.boss.send('google-agenda', { tenantId: t.id }, { singletonKey: t.id });
    n++;
  }
  return n;
}
