import { and, eq } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { getDb, type Db } from '@/db/client';
import { anthropometry, storedFiles } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getBoss } from '@/jobs/boss';
import { FILA_DO_RELATORIO_DE_COMPOSICAO } from '@/jobs/queues';
import { signFileUrl } from '@/lib/signed-url';
import { auditRead } from '@/modules/plataforma/audit';
import { apagarArquivo, CotaEsgotadaError, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { buscarTenant } from '@/modules/plataforma/tenant-status';
import { empacotarOrientacao } from './relatorio-composicao-orientacao';
import { carregarPacienteParaEscrita, idValido, PacienteNaoEncontradoError } from './base';
import { montarRelatorio, normalizarOrientacao, type LinhaParaRelatorio } from './relatorio-composicao-regras';

/**
 * Entrega 2 (relatório de composição corporal): o lado do app — enfileira, diz o estado e entrega o PDF por URL assinada.
 * NÃO importa o documento nem o job (@react-pdf só no worker; guarda em exportacao.test.ts). Só a sessão `nutri`.
 *
 * Sem tabela de estado (a entrega não tem migration): o estado é o do job no pg-boss, achado pelo payload
 * `{ tenantId, patientId, avaliacaoId }`, e o resultado do job (`output`) leva o id do `stored_files` do PDF.
 */
export type DadosDoJobRelatorio = {
  tenantId: string;
  patientId: string;
  avaliacaoId: string;
  /** "Incluir % de gordura" marcado (o worker ainda confere a opção do consultório). */
  incluirGordura: boolean;
  /**
   * A orientação NÃO vai no payload (o pg-boss não tem RLS nem anonimização): fica num `stored_files` do paciente
   * (`relatorio-composicao-orientacao.ts`) e o job leva só o id; `null` sem orientação.
   */
  orientacaoArquivoId: string | null;
};
export type ResultadoDoJobRelatorio = { estado: 'pronto'; arquivoId: string } | { estado: 'falhou' | 'ignorado' };
export type EstadoDoRelatorio = 'nenhum' | 'gerando' | 'pronto' | 'falhou';
type Deps = { db?: Db; dataDir?: string; boss?: Pick<PgBoss, 'findJobs' | 'send'> };

const VIVO = new Set(['created', 'retry', 'active']);

export type RecusaDoPedido = 'orientacao' | 'sem_dados' | 'bloqueado' | 'nao_encontrado' | 'cota';
export type ResultadoDoPedido = { ok: true; jaGerando: boolean } | { ok: false; motivo: RecusaDoPedido; erro: string };

const assertNutri = (ctx: TenantContext) => {
  if (ctx.role !== 'nutri') throw new Error('relatório de composição: só a sessão nutri');
};

/** O job mais recente deste relatório (por avaliação), do consultório da sessão. */
async function ultimoJob(boss: Pick<PgBoss, 'findJobs'>, d: { tenantId: string; patientId: string; avaliacaoId: string }) {
  const jobs = await boss.findJobs<DadosDoJobRelatorio>(FILA_DO_RELATORIO_DE_COMPOSICAO, { data: { tenantId: d.tenantId, patientId: d.patientId, avaliacaoId: d.avaliacaoId } });
  return [...jobs].sort((a, b) => new Date(b.createdOn).getTime() - new Date(a.createdOn).getTime())[0] ?? null;
}

/**
 * "Gerar relatório em PDF": confere o paciente (bloqueado → recusa), a avaliação (de outro paciente → não encontrada), a
 * orientação (limite e texto seguro) e se há o que mostrar; grava o `ler` da avaliação (auditRead) e enfileira. Já há um job
 * vivo desta avaliação → `jaGerando`, sem outro.
 */
export async function pedirRelatorioDeComposicao(
  ctx: TenantContext,
  patientId: string,
  avaliacaoId: string,
  entrada: { incluirGordura: boolean; orientacao: unknown },
  deps: Deps = {},
): Promise<ResultadoDoPedido> {
  assertNutri(ctx);
  if (!idValido(patientId) || !idValido(avaliacaoId)) return { ok: false, motivo: 'nao_encontrado', erro: new PacienteNaoEncontradoError().message };
  const o = normalizarOrientacao(entrada.orientacao);
  if (!o.ok) return { ok: false, motivo: 'orientacao', erro: o.erro };
  const db = deps.db ?? getDb();
  const tenant = await buscarTenant(db, ctx.tenantId);
  const incluirGordura = entrada.incluirGordura && tenant?.mostrarPercGorduraPaciente === true;
  const r = await withTenant(
    ctx,
    async (tx) => {
      const pac = await carregarPacienteParaEscrita(tx, patientId); // bloqueado/anonimizado → PacienteBloqueadoError
      const linhas = (await tx.select().from(anthropometry).where(eq(anthropometry.patientId, patientId))) as LinhaParaRelatorio[];
      if (!linhas.some((l) => l.id === avaliacaoId)) return 'nao_encontrado' as const;
      const m = montarRelatorio({ linhas, nascimento: pac.dataNascimento ?? null, avaliacaoId, incluirGordura });
      if (!m.ok) return { recusa: m.recusa };
      await auditRead(tx, { entidade: 'antropometria', entidadeId: avaliacaoId, patientId });
      return 'ok' as const;
    },
    db,
  );
  if (r === 'nao_encontrado') return { ok: false, motivo: 'nao_encontrado', erro: new PacienteNaoEncontradoError().message };
  if (typeof r === 'object') return { ok: false, motivo: 'sem_dados', erro: r.recusa };
  const boss = deps.boss ?? (await getBoss());
  const dados = { tenantId: ctx.tenantId, patientId, avaliacaoId };
  const atual = await ultimoJob(boss, dados);
  if (atual && VIVO.has(atual.state)) return { ok: true, jaGerando: true };
  const arquivos = { db, dataDir: deps.dataDir };
  let guardada: Awaited<ReturnType<typeof salvarArquivo>> | null = null;
  if (o.valor) {
    try {
      guardada = await salvarArquivo(ctx, { tipo: 'avaliacao_laudo', conteudo: empacotarOrientacao(o.valor), permitidos: ['pdf'], patientId }, arquivos);
    } catch (e) {
      if (e instanceof CotaEsgotadaError) return { ok: false, motivo: 'cota', erro: e.message };
      throw e;
    }
  }
  const soltar = () => (guardada ? apagarArquivo(ctx, { caminho: guardada.caminho }, arquivos).catch(() => false) : Promise.resolve(false));
  const payload: DadosDoJobRelatorio = { ...dados, incluirGordura, orientacaoArquivoId: guardada?.id ?? null };
  let id: string | null;
  try {
    // `singletonKey` + `singletonSeconds`: dois pedidos ao mesmo tempo (duplo clique, duas abas) criam um job só
    id = await boss.send(FILA_DO_RELATORIO_DE_COMPOSICAO, payload, { singletonKey: `${ctx.tenantId}:${avaliacaoId}`, singletonSeconds: 30 });
  } catch (e) {
    await soltar();
    throw e;
  }
  if (!id) {
    await soltar();
    return { ok: true, jaGerando: true };
  }
  return { ok: true, jaGerando: false };
}

/** Estado para a tela e para o polling (sem auditoria). O PDF "pronto" só vale se o arquivo ainda existe. */
export async function estadoDoRelatorioDeComposicao(ctx: TenantContext, patientId: string, avaliacaoId: string, deps: Deps = {}): Promise<{ estado: EstadoDoRelatorio; arquivoId: string | null }> {
  assertNutri(ctx);
  if (!idValido(patientId) || !idValido(avaliacaoId)) return { estado: 'nenhum', arquivoId: null };
  const boss = deps.boss ?? (await getBoss());
  const job = await ultimoJob(boss, { tenantId: ctx.tenantId, patientId, avaliacaoId });
  if (!job) return { estado: 'nenhum', arquivoId: null };
  if (VIVO.has(job.state)) return { estado: 'gerando', arquivoId: null };
  const out = job.state === 'completed' ? (job.output as Partial<ResultadoDoJobRelatorio> | null) : null;
  if (out?.estado === 'pronto' && typeof out.arquivoId === 'string' && idValido(out.arquivoId)) {
    const existe = await withTenant(
      ctx,
      async (tx) => (await tx.select({ id: storedFiles.id }).from(storedFiles).where(and(eq(storedFiles.id, out.arquivoId!), eq(storedFiles.patientId, patientId), eq(storedFiles.tipo, 'avaliacao_laudo')))).length > 0,
      deps.db ?? getDb(),
    );
    return existe ? { estado: 'pronto', arquivoId: out.arquivoId } : { estado: 'nenhum', arquivoId: null };
  }
  return { estado: 'falhou', arquivoId: null };
}

/** "Baixar PDF": a URL assinada de 5 minutos (regra 9) e o `ler` da avaliação; sem relatório pronto → `null`, sem auditoria. */
export async function urlDoRelatorioDeComposicao(ctx: TenantContext, patientId: string, avaliacaoId: string, deps: Deps = {}): Promise<string | null> {
  const e = await estadoDoRelatorioDeComposicao(ctx, patientId, avaliacaoId, deps);
  if (e.estado !== 'pronto' || !e.arquivoId) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [f] = await tx
        .select({ caminho: storedFiles.caminho })
        .from(storedFiles)
        .where(and(eq(storedFiles.id, e.arquivoId!), eq(storedFiles.patientId, patientId), eq(storedFiles.tipo, 'avaliacao_laudo')));
      const [av] = await tx.select({ id: anthropometry.id }).from(anthropometry).where(and(eq(anthropometry.id, avaliacaoId), eq(anthropometry.patientId, patientId)));
      if (!f || !av) return null;
      await auditRead(tx, { entidade: 'antropometria', entidadeId: avaliacaoId, patientId });
      return signFileUrl(f.caminho);
    },
    deps.db ?? getDb(),
  );
}
