import { and, eq, isNull } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { getDb, type Db } from '@/db/client';
import { contents } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getBoss } from '@/jobs/boss';
import { FILA_DA_LAMINA } from '@/jobs/queues';
import { idValido } from '@/modules/pacientes/base';
import { criarConteudo, excluirConteudo } from './conteudos';
import { ehIdDoModelo, MSG_LAMINA, modeloPorId, type IdDoModelo, type LaminaValidada } from './lamina-modelos';
import { validarLamina } from './lamina-validacao';

/**
 * Lâminas com a marca (PD-136, fase 1): o lado do app. Valida o que a nutricionista digitou, cria a ORIENTAÇÃO em rascunho
 * (com o título da lâmina) e enfileira o PDF; diz o estado para a tela. NÃO importa o documento nem o job (@react-pdf só
 * no worker; guardas em exportacao.test.ts: lista de proibidos e "só a partir de src/worker/**"). Só a sessão `nutri` (a recepção é negada nos
 * Conteúdos: requireNutri na tela e `assertNutri` aqui).
 *
 * Sem tabela nova (sem migration): a lâmina não fica guardada estruturada — a biblioteca guarda o PDF, anexado pelo worker
 * pelo `trocarPdf` (tipo `orientacao_pdf`, regra 9). O estado é o do job no pg-boss, achado pelo payload
 * `{ tenantId, contentId }`; o `output` leva só o estado. O payload leva o texto da lâmina (material genérico, sem dado de
 * paciente); nada dele vai para log.
 */
export type DadosDoJobLamina = { tenantId: string; contentId: string; lamina: LaminaValidada };
export type ResultadoDoJobLamina = { estado: 'pronto' | 'nao_coube' | 'cota' | 'falhou' | 'ignorado' };
export type EstadoDaLamina = 'nenhum' | 'gerando' | 'pronto' | 'nao_coube' | 'cota' | 'falhou';
type Deps = { db?: Db; dataDir?: string; boss?: Pick<PgBoss, 'findJobs' | 'send'> };

const VIVO = new Set(['created', 'retry', 'active']);

export type ResultadoDoPedidoLamina = { ok: true; contentId: string; jaGerando: boolean } | { ok: false; erros: Record<string, string> };

const assertNutri = (ctx: TenantContext) => {
  if (ctx.role !== 'nutri') throw new Error('lâmina com a marca: só a sessão nutri');
};

/** O job mais recente da lâmina deste conteúdo, do consultório da sessão. */
async function ultimoJob(boss: Pick<PgBoss, 'findJobs'>, d: { tenantId: string; contentId: string }) {
  const jobs = await boss.findJobs<DadosDoJobLamina>(FILA_DA_LAMINA, { data: { tenantId: d.tenantId, contentId: d.contentId } });
  return [...jobs].sort((a, b) => new Date(b.createdOn).getTime() - new Date(a.createdOn).getTime())[0] ?? null;
}

/** Resumo do conteúdo: o subtítulo da lâmina (até 120 caracteres; o resumo aceita 300). */
const resumoDa = (l: LaminaValidada) => {
  const b = l.blocos.find((x) => x.tipo === 'subtitulo');
  return b && b.tipo === 'subtitulo' ? b.valor.texto : '';
};

/**
 * "Gerar lâmina em PDF". `reaproveitar`: o conteúdo da tentativa anterior desta tela (a que não coube ou falhou) — se ainda
 * é uma orientação em RASCUNHO sem PDF, ganha o título novo e o job sai para ele (sem um rascunho vazio a mais); senão, um
 * conteúdo novo. Já há um job vivo para ele → `jaGerando`, sem outro.
 */
export async function pedirLamina(ctx: TenantContext, modeloId: unknown, bruto: unknown, opcoes: { reaproveitar?: unknown } = {}, deps: Deps = {}): Promise<ResultadoDoPedidoLamina> {
  assertNutri(ctx);
  const modelo = modeloPorId(modeloId);
  if (!modelo) return { ok: false, erros: { geral: MSG_LAMINA.naoEncontrado } };
  const v = validarLamina(modelo, bruto);
  if (!v.ok) return v;
  const db = deps.db ?? getDb();
  const boss = deps.boss ?? (await getBoss());
  const lamina = v.lamina;
  const agora = new Date();
  let contentId: string | null = null;
  if (typeof opcoes.reaproveitar === 'string' && idValido(opcoes.reaproveitar)) {
    const id = opcoes.reaproveitar;
    contentId = await withTenant(
      ctx,
      async (tx) => {
        const r = await tx
          .update(contents)
          .set({ titulo: lamina.titulo, resumo: resumoDa(lamina), updatedAt: agora })
          .where(and(eq(contents.id, id), eq(contents.tipo, 'orientacao'), eq(contents.status, 'rascunho'), isNull(contents.pdfPath)))
          .returning({ id: contents.id });
        return r[0]?.id ?? null;
      },
      db,
    );
    if (contentId) {
      const atual = await ultimoJob(boss, { tenantId: ctx.tenantId, contentId });
      if (atual && VIVO.has(atual.state)) return { ok: true, contentId, jaGerando: true };
    }
  }
  const novo = !contentId;
  if (!contentId) contentId = await criarConteudo(ctx, 'orientacao', { titulo: lamina.titulo, resumo: resumoDa(lamina), etiquetas: '', visibilidade: 'todos' }, { db, agora });
  const payload: DadosDoJobLamina = { tenantId: ctx.tenantId, contentId, lamina };
  let id: string | null;
  try {
    // sem `singletonSeconds`: a janela dele barraria o "gerar de novo" logo depois de um "não coube" (o slot vale também para o
    // job já concluído). O job vivo do rascunho reaproveitado é conferido acima; o conteúdo novo não tem outro job
    id = await boss.send(FILA_DA_LAMINA, payload);
  } catch (e) {
    // a fila falhou: o rascunho recém-criado (vazio) sai, para não sobrar na biblioteca
    if (novo) await excluirConteudo(ctx, contentId, { db, dataDir: deps.dataDir }).catch(() => undefined);
    throw e;
  }
  return { ok: true, contentId, jaGerando: !id };
}

/**
 * Estado e modelo da lâmina deste conteúdo, para a tela e para o polling (sem auditoria). Com o PDF no conteúdo, "pronto"
 * ANTES de olhar o desfecho do job (um segundo envio do mesmo rascunho termina `ignorado` — o PDF já entrou — e não pode
 * virar "Não foi possível gerar"). O modelo vem do payload (o link "Gerar de novo a partir do modelo").
 */
export async function lerLamina(ctx: TenantContext, contentId: string, deps: Deps = {}): Promise<{ estado: EstadoDaLamina; modelo: IdDoModelo | null }> {
  assertNutri(ctx);
  if (!idValido(contentId)) return { estado: 'nenhum', modelo: null };
  const boss = deps.boss ?? (await getBoss());
  const job = await ultimoJob(boss, { tenantId: ctx.tenantId, contentId });
  if (!job) return { estado: 'nenhum', modelo: null };
  const modelo = ehIdDoModelo(job.data?.lamina?.modelo) ? job.data.lamina.modelo : null;
  if (VIVO.has(job.state)) return { estado: 'gerando', modelo };
  const [c] = await withTenant(ctx, (tx) => tx.select({ pdfPath: contents.pdfPath }).from(contents).where(eq(contents.id, contentId)), deps.db ?? getDb());
  if (!c) return { estado: 'nenhum', modelo };
  if (c.pdfPath) return { estado: 'pronto', modelo };
  if (job.state !== 'completed') return { estado: 'falhou', modelo };
  const estado = (job.output as Partial<ResultadoDoJobLamina> | null)?.estado;
  if (estado === 'nao_coube' || estado === 'cota' || estado === 'falhou') return { estado, modelo };
  return { estado: 'nenhum', modelo }; // pronto sem o PDF (a nutricionista o removeu) ou ignorado (conteúdo de outro tipo, consultório suspenso)
}

/** Só o estado (a rota do polling). */
export const estadoDaLamina = async (ctx: TenantContext, contentId: string, deps: Deps = {}): Promise<EstadoDaLamina> => (await lerLamina(ctx, contentId, deps)).estado;
