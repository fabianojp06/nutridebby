import { sql } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { patients, type TenantRow } from '@/db/schema';
import type { TenantContext } from '@/db/tenant';
import { contarAniversariantesDeHojeNaTransacao } from '@/modules/agenda/aniversarios';
import { resumoDoDiaNaTransacao, type ResumoDoDia } from '@/modules/agenda/inicio-dia';
import { contarOpinioesNovasNaTransacao } from '@/modules/site/opinioes';
import { contarPendenciasDePresencaNaTransacao, indicadoresDaAgendaNaTransacao, novidadesDaAgendaNaTransacao, type Indicadores, type Novidades } from '@/modules/agenda/presenca';
import { contarSolicitacoesNaTransacao } from '@/modules/agenda/solicitacoes';
import { contadorDeMensagensNaTransacao, haConversaLiberadaNaTransacao } from '@/modules/mensagens/caixa';
import { contagemDeTarefasDoInicioNaTransacao } from '@/modules/tarefas/tarefas';
import { contarAguardandoAssinatura } from '@/modules/documentos/documentos';
import { pedidosDoTitularAbertosNaTransacao, type PedidoDoTitularAberto } from '@/modules/pacientes/lgpd';
import { metricasDeSucessoNaTransacao, type MetricasSucesso } from '@/modules/plataforma/metricas-sucesso';
import { contarDiariosNaoVistosNaTransacao } from '@/modules/portal/diario-nutri';

/**
 * Plano 28 (T1, SP-D55, RN-583 a RN-587): o registro de cartões do Início da nutricionista. Cada cartão é uma linha daqui e um
 * componente em `src/app/painel/inicio/` (mapa.tsx); plano novo pendura o cartão dele com uma linha e um componente, sem
 * mexer em `page.tsx` nem em `lerInicio`.
 *
 * Contrato: `aparece` só olha chave de recurso (nada de banco); `ler` roda na transação única do `lerInicio`, em sequência
 * (nunca `Promise.all` no mesmo `tx`), conta o que precisa e devolve `null` quando o cartão não deve aparecer. Um `ler` que
 * lança derruba a página (RN-586). A auditoria do diário da "Próxima consulta" continua no `resumoDoDiaNaTransacao`, como antes.
 */
export type TenantDoInicio = Pick<TenantRow, 'id' | 'enderecoConsultorio' | 'fuso' | 'goLiveEm' | 'taxaFaltasBase' | 'waCotaMensal' | 'documentosLiberados' | 'antecedenciaMinH'>;

/** As chaves de recurso que decidem `aparece`: nascem com o que existe na `main` (documentos); plano novo acrescenta a dele. */
export type RecursosLigados = { documentos: boolean };

export type ContextoDoInicio = {
  ctx: TenantContext;
  tenant: TenantDoInicio;
  agora: Date;
  ligados: RecursosLigados;
  /** Leituras que mais de um cartão usa (o dia, as métricas): lidas uma vez, na ordem do registro. */
  memo: Map<string, unknown>;
};

export type CartaoDoInicio<T = unknown> = {
  id: string;
  /** O `data-guia` que o componente do cartão carrega, literal no `.tsx` (o manual guiado aponta para ele). */
  guia?: string;
  papeis: readonly 'nutri'[];
  aparece: (c: ContextoDoInicio) => boolean;
  ler: (tx: Tx, c: ContextoDoInicio) => Promise<T | null>;
};

async function uma<T>(c: ContextoDoInicio, chave: string, ler: () => Promise<T>): Promise<T> {
  if (!c.memo.has(chave)) c.memo.set(chave, await ler());
  return c.memo.get(chave) as T;
}
const dia = (tx: Tx, c: ContextoDoInicio) => uma<ResumoDoDia>(c, 'dia', () => resumoDoDiaNaTransacao(tx, c.tenant.fuso, c.agora));
const metricas = (tx: Tx, c: ContextoDoInicio) => uma<MetricasSucesso>(c, 'metricas', () => metricasDeSucessoNaTransacao(tx, c.tenant, c.agora));

const sempre = () => true;
const NUTRI = ['nutri'] as const;

export type DadosDaAgenda = { indicadores: Indicadores; pendentes: number; novidades: Novidades };

export type DadosDeTarefas = { atrasadas: number; hoje: number };

/** Os cartões na ordem de hoje (spec §4.3): `tarefas` (Plano 29) e `mensagens` (25) depois dos cartões do 23, antes de `opinioes-novas` (28 PR 2). */
export const CARTOES_DO_INICIO: readonly CartaoDoInicio[] = [
  { id: 'proxima', guia: 'proxima-consulta', papeis: NUTRI, aparece: sempre, ler: (tx, c) => dia(tx, c) },
  { id: 'hoje', papeis: NUTRI, aparece: sempre, ler: async (tx, c) => (await dia(tx, c)).hoje },
  {
    // RN-584: sem paciente ativo com conta no app e sem registro novo, o cartão "Diários para ver" não aparece
    id: 'diarios',
    papeis: NUTRI,
    aparece: sempre,
    ler: async (tx) => {
      const naoVistos = await contarDiariosNaoVistosNaTransacao(tx);
      if (naoVistos > 0) return naoVistos;
      const r = await tx.execute<{ ha: boolean }>(sql`select exists (select 1 from ${patients} where ${patients.status} = 'ativo' and ${patients.userId} is not null) as ha`);
      return r.rows[0].ha ? 0 : null;
    },
  },
  { id: 'agenda-dia', papeis: NUTRI, aparece: sempre, ler: async (tx, c) => (await dia(tx, c)).agenda },
  { id: 'app-semana', papeis: NUTRI, aparece: sempre, ler: async (tx, c) => (await metricas(tx, c)).cs02 },
  {
    id: 'agenda-resumo',
    papeis: NUTRI,
    aparece: sempre,
    ler: async (tx, c): Promise<DadosDaAgenda> => ({
      indicadores: await indicadoresDaAgendaNaTransacao(tx, c.tenant.fuso, c.agora), // US-037 / CS-03 / D18
      pendentes: await contarPendenciasDePresencaNaTransacao(tx, c.agora),
      novidades: await novidadesDaAgendaNaTransacao(tx, c.agora),
    }),
  },
  { id: 'criterios', papeis: NUTRI, aparece: sempre, ler: async (tx, c) => { const m = await metricas(tx, c); return { cs01: m.cs01, cs03: m.cs03 }; } },
  // Plano 23 (US-409, §4.1): só quando há pedido no prazo de resposta
  { id: 'solicitacoes', papeis: NUTRI, aparece: sempre, ler: async (tx, c) => { const n = await contarSolicitacoesNaTransacao(tx, c.tenant, c.agora); return n > 0 ? n : null; } },
  // Plano 23 (US-412, §4.1): só quando alguém faz aniversário hoje
  { id: 'aniversariantes', papeis: NUTRI, aparece: sempre, ler: async (tx, c) => { const n = await contarAniversariantesDeHojeNaTransacao(tx, c.tenant.fuso, c.agora); return n > 0 ? n : null; } },
  // Plano 29 (T10c, RN-585, RN-609): só com tarefa aberta para hoje ou atrasada; só os dois números: a variante só de contagem nem lê
  // título nem nome do paciente (revisão RLS da Fase B). A variante `(tx)` mantém a transação única do `lerInicio`.
  {
    id: 'tarefas',
    papeis: NUTRI,
    aparece: sempre,
    ler: async (tx, c): Promise<DadosDeTarefas | null> => {
      const { atrasadas, hoje } = await contagemDeTarefasDoInicioNaTransacao(tx, c.tenant.fuso, c.agora);
      return atrasadas + hoje > 0 ? { atrasadas, hoje } : null;
    },
  },
  // Plano 25 (T10c, RN-585): com conversa liberada para algum paciente ou com mensagem não lida; só o número, sem nome nem texto
  {
    id: 'mensagens',
    papeis: NUTRI,
    aparece: sempre,
    ler: async (tx) => {
      const naoLidas = await contadorDeMensagensNaTransacao(tx);
      if (naoLidas > 0) return naoLidas;
      return (await haConversaLiberadaNaTransacao(tx)) ? 0 : null;
    },
  },
  // Plano 28 (T8, RN-584, SP-D77): só com opinião nova para moderar
  { id: 'opinioes-novas', papeis: NUTRI, aparece: sempre, ler: (tx) => contarOpinioesNovasNaTransacao(tx) },
  // US-046 / D17
  { id: 'pedidos-titular', papeis: NUTRI, aparece: sempre, ler: async (tx): Promise<PedidoDoTitularAberto[] | null> => { const p = await pedidosDoTitularAbertosNaTransacao(tx); return p.length ? p : null; } },
  // P-B8 (Plano 10A): só com os documentos liberados (D20) e algo a assinar
  { id: 'documentos-aguardando', guia: 'documentos-aguardando', papeis: NUTRI, aparece: (c) => c.ligados.documentos, ler: async (tx) => (await contarAguardandoAssinatura(tx)) || null },
  { id: 'atalhos', guia: 'atalhos', papeis: NUTRI, aparece: sempre, ler: async () => true },
];

/** Lê os cartões que aparecem, em sequência, e devolve `{ id, dados }` na ordem do registro. */
export async function lerCartoesDoInicio(tx: Tx, c: Omit<ContextoDoInicio, 'memo'>): Promise<{ id: string; dados: unknown }[]> {
  const contexto: ContextoDoInicio = { ...c, memo: new Map() };
  const lidos: { id: string; dados: unknown }[] = [];
  for (const cartao of CARTOES_DO_INICIO) {
    if (!cartao.papeis.includes(contexto.ctx.role as 'nutri') || !cartao.aparece(contexto)) continue;
    const dados = await cartao.ler(tx, contexto);
    if (dados !== null) lidos.push({ id: cartao.id, dados });
  }
  return lidos;
}
