import { and, asc, count, eq, isNotNull, lt, ne, or, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { getDb, type Db, type Tx } from '@/db/client';
import { anthropometry, anthropometryFiles, patients, storedFiles } from '@/db/schema';
import { TenantContextError, withTenant, type TenantContext } from '@/db/tenant';
import { detectarTipo } from '@/lib/file-type';
import { paraJpegSemMetadados } from '@/lib/jpeg';
import { logger } from '@/lib/logger';
import { criarSemaforo } from '@/lib/semaforo';
import { signFileUrl } from '@/lib/signed-url';
import { ponteiroDeTarefa, SOLTAR_RELATORIO_APOS_DIAS } from '@/modules/ia/bioimpedancia/varredura';
import { auditRead } from '@/modules/plataforma/audit';
import { apagarArquivo, motivoDoErro, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { MSG_ANTROPO, POSICOES_DE_FOTO, type Fase } from './antropometria-constantes';
import { carregarPacienteParaEscrita, idValido, PacienteNaoEncontradoError } from './base';
import { formatarData } from './datas';
import { faseDaAvaliacao, metodoDaAvaliacao } from './ferramentas-avaliacao';

/**
 * Plano 21 (RN-352, AF-D19): as fotos e os anexos (e o laudo do equipamento) das avaliações físicas do titular, na
 * anonimização — molde de apagarTermosDeAutorizacao (lgpd.ts). Cada arquivo no seu apagarArquivo, com o `rm` antes do commit
 * e a linha de anthropometry_files apagada no naMesmaTransacao (FK `NO ACTION` para stored_files: por isso fora de
 * anexosDoPaciente, cujo laço não apaga a linha). Contexto `worker`, titular bloqueado com a guarda vencida ou já anonimizado:
 * quem confere é o gatilho anthropometry_files_sem_apagar (AF-D62); sem carregarPacienteParaEscrita, que recusaria o
 * bloqueado. A linha que já saiu (outra execução) não apaga o arquivo de novo (`false`). Idempotente.
 */
export async function apagarArquivosDasAvaliacoes(ctx: TenantContext, patientId: string, deps: { db?: Db; dataDir?: string }): Promise<number> {
  if (ctx.role !== 'worker') throw new Error('apagarArquivosDasAvaliacoes: só no contexto worker');
  const db = deps.db ?? getDb();
  const arquivos = await withTenant(
    ctx,
    (tx) => tx.select({ id: anthropometryFiles.id, caminho: anthropometryFiles.arquivoPath }).from(anthropometryFiles).where(eq(anthropometryFiles.patientId, patientId)),
    db,
  );
  let apagados = 0;
  for (const f of arquivos) {
    const ok = await apagarArquivo(ctx, { caminho: f.caminho }, {
      db,
      dataDir: deps.dataDir,
      removerAntesDoCommit: true,
      naMesmaTransacao: async (tx) =>
        (
          await tx
            .delete(anthropometryFiles)
            .where(and(eq(anthropometryFiles.id, f.id), eq(anthropometryFiles.patientId, patientId), eq(anthropometryFiles.arquivoPath, f.caminho)))
            .returning({ id: anthropometryFiles.id })
        ).length > 0,
    });
    if (ok) apagados++;
  }
  return apagados;
}

/** Com o paciente travado (depois do UPDATE da anonimização): um arquivo de avaliação gravado depois da lista desfaz tudo. */
export async function arquivosDeAvaliacaoRestantes(tx: Tx, patientId: string): Promise<boolean> {
  const [f] = await tx.select({ id: anthropometryFiles.id }).from(anthropometryFiles).where(eq(anthropometryFiles.patientId, patientId)).limit(1);
  return !!f;
}

/**
 * Rede de segurança da varredura diária (RN-352, R-346; molde de apagarFotosDosBloqueados): paciente já anonimizado que ainda
 * tenha linha em anthropometry_files — resíduo de uma volta atrás para imagem anterior ao PR 1, cuja anonimização não conhecia
 * os arquivos da avaliação — perde os arquivos e as linhas. O bloqueado ainda na guarda fica com os dele (prontuário). Erro
 * só no log, com o código (a mensagem de disco leva o caminho, RNF-11); um paciente com erro não para os outros.
 */
export async function apagarArquivosDosAnonimizados(ctx: TenantContext, db: Db, deps: { dataDir?: string }): Promise<void> {
  const falhou = (err: unknown) =>
    logger.error({ motivo: motivoDoErro(err), tenantId: ctx.tenantId }, 'falha ao apagar arquivos da avaliação física de paciente anonimizado');
  let comArquivo: { id: string }[];
  try {
    comArquivo = await withTenant(
      ctx,
      (tx) =>
        tx
          .selectDistinct({ id: patients.id })
          .from(patients)
          .innerJoin(anthropometryFiles, and(eq(anthropometryFiles.tenantId, patients.tenantId), eq(anthropometryFiles.patientId, patients.id)))
          .where(isNotNull(patients.anonimizadoEm)),
      db,
    );
  } catch (err) {
    return falhou(err);
  }
  for (const { id } of comArquivo) {
    try {
      await apagarArquivosDasAvaliacoes(ctx, id, { db, dataDir: deps.dataDir });
    } catch (err) {
      falhou(err);
    }
  }
}

/**
 * Plano 21B (RN-667, LB-D27, I-1): a rede diária do relatório da balança que ficou SEM dono — um `avaliacao_laudo` que nem
 * `ia_tarefas.laudo_path` nem `anthropometry_files` apontam (uma volta atrás, um erro entre o arquivo e a linha, a imagem
 * anterior). Apaga o do titular bloqueado ou anonimizado e o com mais de 7 dias; o recente e o que tem dono ficam. A
 * conferência dos dois donos é refeita no `naMesmaTransacao` (com o paciente travado): um dono que apareceu entre a seleção
 * e a transação → `false`, nada apagado. Mora aqui (e não em `src/modules/ia`) porque cita `anthropometry_files`; o outro dono
 * é conferido por `ponteiroDeTarefa` (a direção pacientes → ia é permitida, RN-661). Contexto `worker`; erro só no log, com o código.
 */
export async function apagarLaudosSemDono(
  ctx: TenantContext,
  deps: { db?: Db; dataDir?: string; agora?: Date; /** Só nos testes: um dono que aparece entre a seleção e a transação. */ depoisDaLista?: () => Promise<unknown> } = {},
): Promise<number> {
  if (ctx.role !== 'worker') throw new Error('apagarLaudosSemDono: só no contexto worker');
  const db = deps.db ?? getDb();
  const agora = deps.agora ?? new Date();
  const corte = new Date(agora.getTime() - SOLTAR_RELATORIO_APOS_DIAS * 24 * 3600_000);
  const semDono = (tx: Tx, caminho: string) =>
    tx
      .select({ id: anthropometryFiles.id })
      .from(anthropometryFiles)
      .where(eq(anthropometryFiles.arquivoPath, caminho))
      .limit(1)
      .then(async ([f]) => !f && !(await ponteiroDeTarefa(tx, caminho)));
  const candidatos = await withTenant(
    ctx,
    async (tx) => {
      const lidos = await tx
        .select({ caminho: storedFiles.caminho, patientId: storedFiles.patientId })
        .from(storedFiles)
        .innerJoin(patients, and(eq(patients.tenantId, storedFiles.tenantId), eq(patients.id, storedFiles.patientId)))
        .where(
          and(
            eq(storedFiles.tipo, 'avaliacao_laudo'),
            or(lt(storedFiles.createdAt, corte), eq(patients.status, 'bloqueado'), isNotNull(patients.anonimizadoEm)),
          ),
        );
      const sem: typeof lidos = [];
      for (const l of lidos) if (await semDono(tx, l.caminho)) sem.push(l);
      return sem;
    },
    db,
  );
  await deps.depoisDaLista?.();
  let apagados = 0;
  for (const c of candidatos) {
    try {
      const ok = await apagarArquivo(ctx, { caminho: c.caminho }, {
        db,
        dataDir: deps.dataDir,
        removerAntesDoCommit: true,
        naMesmaTransacao: async (tx) => {
          if (c.patientId) await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, c.patientId)).for('update');
          return semDono(tx, c.caminho);
        },
      });
      if (ok) apagados++;
    } catch (err) {
      logger.error({ motivo: motivoDoErro(err), tenantId: ctx.tenantId }, 'falha ao apagar relatório da balança sem dono');
    }
  }
  return apagados;
}

// ---------------------------------------------------------------------------------------------------------------------
// Plano 21 (T6): fotos e anexos na tela — incluir, listar, ver, comparar, abrir e excluir (US-338, US-339, RN-347 a RN-350)

export type TipoDaLinha = 'foto' | 'anexo' | 'laudo_equipamento';
export type Posicao = (typeof POSICOES_DE_FOTO)[number];
export type ArquivoDaAvaliacao = { id: string; tipo: TipoDaLinha; posicao: Posicao | null; formato: 'jpg' | 'png' | 'pdf'; bytes: number; criadoEm: Date };

const TIPOS_DA_LINHA: readonly string[] = ['foto', 'anexo', 'laudo_equipamento'] satisfies TipoDaLinha[];
/** RN-347: entrada de no máximo 15 MB por arquivo (a rota confere antes pelo `content-length` e pela leitura limitada). */
export const ARQUIVO_ENTRADA_MAX_BYTES = 15 * 1024 * 1024;
/** RN-347: 8 MB somados por avaliação, depois da conversão. */
export const ARQUIVOS_POR_AVALIACAO_MAX_BYTES = 8 * 1024 * 1024;
/** RN-347: 5 anexos por avaliação (o laudo do equipamento conta). */
export const ANEXOS_POR_AVALIACAO = 5;
/** RNF-335: quanto um envio espera por uma vaga de conversão antes do 503. */
export const ESPERA_DA_CONVERSAO_MS = 10_000;
const MAX_PIXELS = 40_000_000;
const FOTO_LADO_MAX = 2000;
const FOTO_QUALIDADE = 80;
// o JPEG anexado (um laudo fotografado) no molde do laudo enviado pelo paciente (Plano 12, PM-9: 2000 px, 85)
const ANEXO_LADO_MAX = 2000;
const ANEXO_QUALIDADE = 85;

/**
 * RNF-335 (AF-D65): no máximo 2 conversões ao mesmo tempo por processo; as outras esperam até `ESPERA_DA_CONVERSAO_MS`.
 * Mora aqui (e não na rota, que só exporta os métodos HTTP) para o teste ocupar as vagas.
 */
export const conversoesDaAvaliacao = criarSemaforo(2);

/** A avaliação da URL não existe ou é de outro paciente (a action e a rota respondem 404). */
export class AvaliacaoNaoEncontradaError extends Error {
  override name = 'AvaliacaoNaoEncontradaError';
  constructor() {
    super('Avaliação não encontrada');
  }
}

/** Erros por campo (`arquivo`, `posicao`, `concordou`, `geral`), só com os textos de `MSG_ANTROPO` (nunca o nome do arquivo, RN-369). */
export class AvaliacaoArquivoError extends Error {
  override name = 'AvaliacaoArquivoError';
  constructor(readonly erros: Record<string, string>) {
    super('Arquivo da avaliação recusado');
  }
}

const ehPosicao = (v: unknown): v is Posicao => typeof v === 'string' && (POSICOES_DE_FOTO as readonly string[]).includes(v);
// a caixa do formulário chega como "on"; nunca pré-marcada (RN-348)
const concordou = (v: unknown): boolean => v === 'on' || v === true;
const ordemDaPosicao = (p: string | null) => (p === null ? POSICOES_DE_FOTO.length : (POSICOES_DE_FOTO as readonly string[]).indexOf(p));

function assertNutri(ctx: TenantContext, oQue: string): void {
  // RN-330: numa sessão de paciente, o staff_only de anthropometry_files devolveria vazio em silêncio
  if (ctx.role !== 'nutri') throw new TenantContextError(`${oQue} é só da sessão da nutricionista`);
}

/**
 * RN-347: o tipo pelo conteúdo, nunca pelo nome. Foto: JPEG ou PNG → JPEG sem metadados (EXIF, GPS, ICC), lado maior de
 * 2.000 px, qualidade 80, 40 MP no máximo; `rotate()` aplica a orientação antes de tirar o EXIF. Anexo e laudo: PDF como
 * veio; JPEG regravado sem metadados; PNG regravado como PNG sem metadados (AF-D66).
 */
async function converter(tipo: TipoDaLinha, conteudo: Buffer): Promise<{ conteudo: Buffer; formato: 'jpg' | 'png' | 'pdf' }> {
  const real = conteudo.length ? detectarTipo(conteudo) : null;
  if (tipo === 'foto') {
    if (!real || (real.ext !== 'jpg' && real.ext !== 'png')) throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.fotoTipo });
    try {
      return { conteudo: await paraJpegSemMetadados(sharp(conteudo, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).rotate(), FOTO_LADO_MAX, FOTO_QUALIDADE), formato: 'jpg' };
    } catch {
      throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.imagemIlegivel });
    }
  }
  if (!real || (real.ext !== 'pdf' && real.ext !== 'jpg' && real.ext !== 'png')) throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.anexoTipo });
  if (real.ext === 'pdf') return { conteudo, formato: 'pdf' };
  try {
    const img = sharp(conteudo, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).rotate();
    if (real.ext === 'jpg') return { conteudo: await paraJpegSemMetadados(img, ANEXO_LADO_MAX, ANEXO_QUALIDADE), formato: 'jpg' };
    return { conteudo: await img.png().toBuffer(), formato: 'png' };
  } catch {
    throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.anexoTipo });
  }
}

/**
 * Plano 21B (I-2, RN-643): a conversão do relatório da balança importado — a mesma do laudo da AF-04 (PDF como veio; JPEG
 * sem metadados, 2.000 px, qualidade 85; PNG regravado sem metadados). Mora aqui (e não em `src/modules/ia`, que não pode
 * importar este arquivo) para a rota de importação a chamar na vaga do semáforo `conversoesDaAvaliacao`. Tipo fora de PDF,
 * JPEG e PNG → `AvaliacaoArquivoError`.
 */
export async function converterRelatorioDaBalanca(conteudo: Buffer): Promise<{ conteudo: Buffer; formato: 'jpg' | 'png' | 'pdf' }> {
  return converter('laudo_equipamento', conteudo);
}

/**
 * Plano 21B (T7, RN-650, LB-D27): o relatório que a tarefa guardava passa a ser o laudo do equipamento da avaliação — o
 * INSERT da linha de `anthropometry_files` com o MESMO caminho (sem cópia), o formato e os bytes do `stored_files`. Roda na
 * transação do "Salvar", DEPOIS de `encerrarImportacao` (que anula `ia_tarefas.laudo_path`; o gatilho de `anthropometry_files`
 * recusa o caminho enquanto ele ainda é de uma tarefa). Mesmos tetos da AF-04: 8 MB e um laudo por avaliação.
 */
export async function anexarRelatorioImportado(tx: Tx, o: { tenantId: string; patientId: string; avaliacaoId: string; caminho: string; autoraId: string }): Promise<void> {
  const [f] = await tx.select({ mime: storedFiles.mime, bytes: storedFiles.bytes }).from(storedFiles).where(and(eq(storedFiles.caminho, o.caminho), eq(storedFiles.patientId, o.patientId)));
  if (!f) throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.anexoTipo });
  const formato = f.mime === 'application/pdf' ? 'pdf' : f.mime === 'image/png' ? 'png' : 'jpg';
  if (f.bytes > ARQUIVOS_POR_AVALIACAO_MAX_BYTES) throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.passariaDe8Mb });
  const [ja] = await tx
    .select({ id: anthropometryFiles.id })
    .from(anthropometryFiles)
    .where(and(eq(anthropometryFiles.anthropometryId, o.avaliacaoId), eq(anthropometryFiles.patientId, o.patientId), eq(anthropometryFiles.tipo, 'laudo_equipamento')));
  if (ja) throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.laudoDuplicado });
  await tx.insert(anthropometryFiles).values({
    tenantId: o.tenantId, patientId: o.patientId, anthropometryId: o.avaliacaoId, tipo: 'laudo_equipamento', posicao: null,
    arquivoPath: o.caminho, formato, bytes: f.bytes, concordanciaEm: null, criadoPor: o.autoraId,
  });
}

/**
 * US-338 (RN-347, RN-348, RN-368): converte fora da transação e grava por `salvarArquivo`. No `antesDaReserva`, na ordem da
 * RN-368: paciente (`carregarPacienteParaEscrita`: bloqueado ou anonimizado → `PacienteBloqueadoError`) → avaliação
 * (`FOR UPDATE`, do paciente da URL) → os tetos conferidos sob a trava (posição livre, 5 anexos, 1 laudo, 8 MB somados com
 * os bytes convertidos); a cota do consultório vem depois, dentro de `salvarArquivo`. A linha de `anthropometry_files` nasce
 * no `registrar`; na foto, `concordancia_em` vai preenchido e o gatilho troca pela sessão e pelo relógio do banco. O nome
 * original do arquivo nunca chega aqui.
 */
export async function incluirArquivoDaAvaliacao(
  ctx: TenantContext,
  patientId: string,
  avaliacaoId: string,
  e: { tipo: TipoDaLinha; posicao?: unknown; concordou?: unknown; conteudo: Buffer },
  deps: { db?: Db; dataDir?: string } = {},
): Promise<{ id: string }> {
  assertNutri(ctx, 'a inclusão de foto ou anexo');
  const autora = ctx.actorUserId;
  if (!autora) throw new TenantContextError('a inclusão de foto ou anexo exige a usuária da sessão');
  if (!TIPOS_DA_LINHA.includes(e.tipo)) throw new AvaliacaoArquivoError({ geral: MSG_ANTROPO.formulario });
  const tipo = e.tipo;
  const posicao = tipo === 'foto' && ehPosicao(e.posicao) ? e.posicao : null;
  if (tipo === 'foto') {
    const erros: Record<string, string> = {};
    if (!posicao) erros.posicao = MSG_ANTROPO.escolhaPosicao;
    if (!concordou(e.concordou)) erros.concordou = MSG_ANTROPO.confirmeConcordancia;
    if (Object.keys(erros).length) throw new AvaliacaoArquivoError(erros);
  }
  if (e.conteudo.length > ARQUIVO_ENTRADA_MAX_BYTES) throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.passaDe15Mb });
  if (!idValido(avaliacaoId)) throw new AvaliacaoNaoEncontradaError();
  const convertido = await converter(tipo, e.conteudo);

  let linha = '';
  await salvarArquivo(
    ctx,
    {
      // Plano 21B (LB-D3): o laudo do equipamento é gravado como `avaliacao_laudo` (o relatório da balança pendente vira este);
      // os laudos já gravados como `avaliacao_anexo` ficam como estão (sem backfill)
      tipo: tipo === 'foto' ? 'avaliacao_foto' : tipo === 'laudo_equipamento' ? 'avaliacao_laudo' : 'avaliacao_anexo',
      conteudo: convertido.conteudo,
      // a foto já convertida é sempre JPEG (CHECK anthropometry_files_foto_jpg)
      permitidos: tipo === 'foto' ? ['jpg'] : ['pdf', 'jpg', 'png'],
      patientId,
      antesDaReserva: async (tx) => {
        await carregarPacienteParaEscrita(tx, patientId);
        const [a] = await tx
          .select({ id: anthropometry.id })
          .from(anthropometry)
          .where(and(eq(anthropometry.id, avaliacaoId), eq(anthropometry.patientId, patientId)))
          .for('update');
        if (!a) throw new AvaliacaoNaoEncontradaError();
        const existentes = await tx
          .select({ tipo: anthropometryFiles.tipo, posicao: anthropometryFiles.posicao, bytes: anthropometryFiles.bytes })
          .from(anthropometryFiles)
          .where(and(eq(anthropometryFiles.anthropometryId, avaliacaoId), eq(anthropometryFiles.patientId, patientId)));
        if (tipo === 'foto' && existentes.some((f) => f.tipo === 'foto' && f.posicao === posicao)) throw new AvaliacaoArquivoError({ posicao: MSG_ANTROPO.posicaoOcupada });
        if (tipo === 'laudo_equipamento' && existentes.some((f) => f.tipo === 'laudo_equipamento')) throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.laudoDuplicado });
        if (tipo !== 'foto' && existentes.filter((f) => f.tipo !== 'foto').length >= ANEXOS_POR_AVALIACAO) throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.anexosNoMaximo });
        if (existentes.reduce((s, f) => s + f.bytes, 0) + convertido.conteudo.length > ARQUIVOS_POR_AVALIACAO_MAX_BYTES) {
          throw new AvaliacaoArquivoError({ arquivo: MSG_ANTROPO.passariaDe8Mb });
        }
      },
      registrar: async (tx, arquivo) => {
        const [l] = await tx
          .insert(anthropometryFiles)
          .values({
            tenantId: ctx.tenantId,
            patientId,
            anthropometryId: avaliacaoId,
            tipo,
            posicao,
            arquivoPath: arquivo.caminho,
            formato: convertido.formato,
            bytes: arquivo.bytes,
            // RN-348: o gatilho troca pelo relógio do banco e grava `concordancia_por` com a sessão
            concordanciaEm: tipo === 'foto' ? new Date() : null,
            criadoPor: autora,
          })
          .returning({ id: anthropometryFiles.id });
        linha = l.id;
      },
    },
    deps,
  );
  return { id: linha };
}

/**
 * A lista "Fotos e anexos" do detalhe (RN-349): posição, tipo, formato, tamanho e data — sem URL nem caminho. Roda dentro da
 * leitura auditada do detalhe (`avaliacaoDetalhada`), sem `auditRead` próprio. Fotos na ordem das posições, depois o laudo e
 * os anexos na ordem em que entraram.
 */
export async function arquivosDaAvaliacao(tx: Tx, patientId: string, avaliacaoId: string): Promise<ArquivoDaAvaliacao[]> {
  if (!idValido(patientId) || !idValido(avaliacaoId)) return [];
  const r = await tx
    .select({
      id: anthropometryFiles.id,
      tipo: anthropometryFiles.tipo,
      posicao: anthropometryFiles.posicao,
      formato: anthropometryFiles.formato,
      bytes: anthropometryFiles.bytes,
      criadoEm: anthropometryFiles.createdAt,
    })
    .from(anthropometryFiles)
    .where(and(eq(anthropometryFiles.patientId, patientId), eq(anthropometryFiles.anthropometryId, avaliacaoId)))
    .orderBy(asc(anthropometryFiles.createdAt), asc(anthropometryFiles.id));
  const grupo = (t: string) => (t === 'foto' ? 0 : t === 'laudo_equipamento' ? 1 : 2);
  return (r as ArquivoDaAvaliacao[]).toSorted((a, b) => grupo(a.tipo) - grupo(b.tipo) || ordemDaPosicao(a.posicao) - ordemDaPosicao(b.posicao));
}

/** A coluna "Fotos" da lista (RNF-331): as contagens de todas as avaliações do paciente numa consulta só. */
export async function arquivosPorAvaliacao(tx: Tx, patientId: string): Promise<Map<string, { fotos: number; anexos: number }>> {
  if (!idValido(patientId)) return new Map();
  const r = await tx
    .select({
      id: anthropometryFiles.anthropometryId,
      fotos: count(sql`case when ${anthropometryFiles.tipo} = 'foto' then 1 end`),
      anexos: count(sql`case when ${anthropometryFiles.tipo} <> 'foto' then 1 end`),
    })
    .from(anthropometryFiles)
    .where(eq(anthropometryFiles.patientId, patientId))
    .groupBy(anthropometryFiles.anthropometryId);
  return new Map(r.map((x) => [x.id, { fotos: x.fotos, anexos: x.anexos }]));
}

/**
 * "Ver fotos" (US-338, RN-349): só a avaliação do paciente da URL (outro paciente ou id fora do formato → `null`, sem
 * `auditRead`); as fotos na ordem das posições, cada uma com a URL de `signFileUrl` (5 minutos). Com foto, um `ler` de
 * `antropometria_arquivos` a cada abertura.
 */
export async function fotosDaAvaliacao(
  ctx: TenantContext,
  patientId: string,
  avaliacaoId: string,
  db: Db = getDb(),
): Promise<{ data: string; fase: Fase; fotos: { posicao: Posicao; url: string }[] } | null> {
  assertNutri(ctx, 'as fotos da avaliação');
  if (!idValido(patientId) || !idValido(avaliacaoId)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [a] = await tx
        .select({ id: anthropometry.id, data: anthropometry.data, fase: anthropometry.fase })
        .from(anthropometry)
        .where(and(eq(anthropometry.id, avaliacaoId), eq(anthropometry.patientId, patientId)));
      if (!a) return null;
      const [p] = await tx.select({ dataNascimento: patients.dataNascimento }).from(patients).where(eq(patients.id, patientId));
      const fotos = await tx
        .select({ posicao: anthropometryFiles.posicao, caminho: anthropometryFiles.arquivoPath })
        .from(anthropometryFiles)
        .where(and(eq(anthropometryFiles.patientId, patientId), eq(anthropometryFiles.anthropometryId, avaliacaoId), eq(anthropometryFiles.tipo, 'foto')));
      if (fotos.length) await auditRead(tx, { entidade: 'antropometria_arquivos', entidadeId: avaliacaoId, patientId });
      return {
        data: a.data,
        fase: faseDaAvaliacao(a, p?.dataNascimento ?? null),
        fotos: fotos
          .filter((f): f is { posicao: Posicao; caminho: string } => ehPosicao(f.posicao))
          .toSorted((x, y) => ordemDaPosicao(x.posicao) - ordemDaPosicao(y.posicao))
          .map((f) => ({ posicao: f.posicao, url: signFileUrl(f.caminho) })),
      };
    },
    db,
  );
}

type LadoDaComparacao = { data: string; fase: Fase; url: string };
export type ComparacaoDeFotos = {
  opcoes: { id: string; rotulo: string }[];
  posicao: Posicao;
  a: LadoDaComparacao | null;
  b: LadoDaComparacao | null;
  erro: string | null;
  /** As avaliações escolhidas (pedidas ou o padrão), para os seletores da tela. */
  escolhidas: { a: string | null; b: string | null };
};

/**
 * "Comparar fotos" (US-339, RN-349): as opções são as avaliações do paciente com alguma foto ("{dd/mm/aaaa} · {fase} ·
 * {método}", da mais antiga para a mais recente); posição padrão "Frente"; sem escolha, a primeira e a última com foto na
 * posição. Um id pedido que não é de avaliação do paciente da URL → `null` (404, sem `auditRead`). A mesma avaliação nos
 * dois → o erro, sem foto. Um `ler` de `antropometria_arquivos` por avaliação mostrada, só quando mostra foto.
 */
export async function compararFotos(
  ctx: TenantContext,
  patientId: string,
  q: { a?: string; b?: string; posicao?: string },
  db: Db = getDb(),
): Promise<ComparacaoDeFotos | null> {
  assertNutri(ctx, 'a comparação de fotos');
  if (!idValido(patientId)) return null;
  const pedido = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
  const qa = pedido(q.a);
  const qb = pedido(q.b);
  if ((qa !== null && !idValido(qa)) || (qb !== null && !idValido(qb))) return null;
  const posicao: Posicao = ehPosicao(q.posicao) ? q.posicao : 'frente';
  return withTenant(
    ctx,
    async (tx) => {
      const [p] = await tx.select({ dataNascimento: patients.dataNascimento }).from(patients).where(eq(patients.id, patientId));
      if (!p) return null;
      const avaliacoes = await tx
        .select({
          id: anthropometry.id,
          data: anthropometry.data,
          fase: anthropometry.fase,
          metodoComposicao: anthropometry.metodoComposicao,
          protocolo: anthropometry.protocolo,
          percGordura: anthropometry.percGordura,
        })
        .from(anthropometry)
        .where(eq(anthropometry.patientId, patientId))
        .orderBy(asc(anthropometry.data), asc(anthropometry.createdAt));
      const porId = new Map(avaliacoes.map((a) => [a.id, a]));
      if ((qa !== null && !porId.has(qa)) || (qb !== null && !porId.has(qb))) return null;
      const fotos = await tx
        .select({ avaliacao: anthropometryFiles.anthropometryId, posicao: anthropometryFiles.posicao, caminho: anthropometryFiles.arquivoPath })
        .from(anthropometryFiles)
        .where(and(eq(anthropometryFiles.patientId, patientId), eq(anthropometryFiles.tipo, 'foto')));
      const comFoto = new Set(fotos.map((f) => f.avaliacao));
      const naPosicao = new Map(fotos.filter((f) => f.posicao === posicao).map((f) => [f.avaliacao, f.caminho]));
      const nascimento = p.dataNascimento;
      const opcoesRows = avaliacoes.filter((a) => comFoto.has(a.id));
      const opcoes = opcoesRows.map((a) => ({
        id: a.id,
        rotulo: MSG_ANTROPO.opcaoComparar(formatarData(a.data), MSG_ANTROPO.fases[faseDaAvaliacao(a, nascimento)], MSG_ANTROPO.metodos[metodoDaAvaliacao(a)]),
      }));
      const comFotoNaPosicao = opcoesRows.filter((a) => naPosicao.has(a.id));
      const aId = qa ?? comFotoNaPosicao[0]?.id ?? null;
      const ultima = comFotoNaPosicao.at(-1)?.id ?? null;
      const bId = qb ?? (ultima !== aId ? ultima : null);
      const escolhidas = { a: aId, b: bId };
      if (aId !== null && aId === bId) return { opcoes, posicao, a: null, b: null, erro: MSG_ANTROPO.duasDiferentes, escolhidas };
      const lado = (id: string | null): LadoDaComparacao | null => {
        const caminho = id === null ? undefined : naPosicao.get(id);
        const a = id === null ? undefined : porId.get(id);
        return caminho && a ? { data: a.data, fase: faseDaAvaliacao(a, nascimento), url: signFileUrl(caminho) } : null;
      };
      const ladoA = lado(aId);
      const ladoB = lado(bId);
      const mostradas = [ladoA ? aId : null, ladoB ? bId : null].filter((x): x is string => x !== null);
      if (mostradas.length) await auditRead(tx, mostradas.map((id) => ({ entidade: 'antropometria_arquivos', entidadeId: id, patientId })));
      return { opcoes, posicao, a: ladoA, b: ladoB, erro: null, escolhidas };
    },
    db,
  );
}

/**
 * "Abrir" um anexo ou o laudo (US-338, RN-349): só o arquivo da avaliação e do paciente da URL (a foto só se vê pela página
 * de fotos); sem casar → `null`, sem `auditRead`. Com o arquivo, um `ler` de `antropometria_arquivos` e a URL de 5 minutos.
 */
export async function urlDoAnexo(ctx: TenantContext, patientId: string, avaliacaoId: string, arquivoId: string, db: Db = getDb()): Promise<string | null> {
  assertNutri(ctx, 'o anexo da avaliação');
  if (!idValido(patientId) || !idValido(avaliacaoId) || !idValido(arquivoId)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [f] = await tx
        .select({ caminho: anthropometryFiles.arquivoPath })
        .from(anthropometryFiles)
        .where(
          and(
            eq(anthropometryFiles.id, arquivoId),
            eq(anthropometryFiles.patientId, patientId),
            eq(anthropometryFiles.anthropometryId, avaliacaoId),
            ne(anthropometryFiles.tipo, 'foto'),
          ),
        );
      if (!f) return null;
      await auditRead(tx, { entidade: 'antropometria_arquivos', entidadeId: avaliacaoId, patientId });
      return signFileUrl(f.caminho);
    },
    db,
  );
}

/**
 * RN-350: o começo de todo `naMesmaTransacao` de exclusão (de um arquivo ou da avaliação) — retrava o paciente
 * (`carregarPacienteParaEscrita`: o bloqueio sobe como `PacienteBloqueadoError`, para a action mostrar a mensagem; só o
 * paciente ausente vira `false`) e a avaliação do paciente (`FOR NO KEY UPDATE`; ausente → `false`). Revisão da T6 (I1):
 * de propósito, diferente do trecho literal do brief — erro de banco (deadlock, conexão, cancelamento) sobe, em vez de
 * virar `false` e sumir no `apagarArquivo`.
 */
export async function travarParaExcluir(tx: Tx, patientId: string, avaliacaoId: string): Promise<boolean> {
  try {
    await carregarPacienteParaEscrita(tx, patientId);
  } catch (e) {
    if (e instanceof PacienteNaoEncontradoError) return false;
    throw e;
  }
  const [a] = await tx
    .select({ id: anthropometry.id })
    .from(anthropometry)
    .where(and(eq(anthropometry.id, avaliacaoId), eq(anthropometry.patientId, patientId)))
    .for('no key update');
  return !!a;
}

/**
 * Excluir uma foto ou um anexo (US-338, RN-350): `apagarArquivo`, com a linha de `anthropometry_files` apagada no
 * `naMesmaTransacao` (FK `NO ACTION`), depois de retravar paciente e avaliação. `false` quando a avaliação ou o arquivo não
 * são do paciente da URL (ou já saíram); o bloqueio → `PacienteBloqueadoError`, nada apagado.
 */
export async function excluirArquivoDaAvaliacao(
  ctx: TenantContext,
  patientId: string,
  avaliacaoId: string,
  arquivoId: string,
  deps: { db?: Db; dataDir?: string } = {},
): Promise<boolean> {
  assertNutri(ctx, 'a exclusão de foto ou anexo');
  if (!idValido(patientId) || !idValido(avaliacaoId) || !idValido(arquivoId)) return false;
  const db = deps.db ?? getDb();
  const doArquivo = and(eq(anthropometryFiles.id, arquivoId), eq(anthropometryFiles.patientId, patientId), eq(anthropometryFiles.anthropometryId, avaliacaoId));
  const [f] = await withTenant(ctx, (tx) => tx.select({ caminho: anthropometryFiles.arquivoPath }).from(anthropometryFiles).where(doArquivo), db);
  if (!f) return false;
  return apagarArquivo(ctx, { caminho: f.caminho }, {
    db,
    dataDir: deps.dataDir,
    naMesmaTransacao: async (tx) => {
      if (!(await travarParaExcluir(tx, patientId, avaliacaoId))) return false;
      const apagadas = await tx.delete(anthropometryFiles).where(and(doArquivo, eq(anthropometryFiles.arquivoPath, f.caminho))).returning({ id: anthropometryFiles.id });
      return apagadas.length > 0;
    },
  });
}

/** Para `excluirAntropometria` (RN-350): os arquivos da avaliação (id e caminho), lidos com a avaliação já travada. */
export async function arquivosParaExcluir(tx: Tx, patientId: string, avaliacaoId: string): Promise<{ id: string; caminho: string }[]> {
  return tx
    .select({ id: anthropometryFiles.id, caminho: anthropometryFiles.arquivoPath })
    .from(anthropometryFiles)
    .where(and(eq(anthropometryFiles.patientId, patientId), eq(anthropometryFiles.anthropometryId, avaliacaoId)))
    .orderBy(asc(anthropometryFiles.createdAt), asc(anthropometryFiles.id));
}

/** Apaga a linha de um arquivo da avaliação (no `naMesmaTransacao` do `apagarArquivo` dele). `false` se já saiu. */
export async function apagarLinhaDoArquivo(tx: Tx, patientId: string, avaliacaoId: string, f: { id: string; caminho: string }): Promise<boolean> {
  const apagadas = await tx
    .delete(anthropometryFiles)
    .where(
      and(
        eq(anthropometryFiles.id, f.id),
        eq(anthropometryFiles.patientId, patientId),
        eq(anthropometryFiles.anthropometryId, avaliacaoId),
        eq(anthropometryFiles.arquivoPath, f.caminho),
      ),
    )
    .returning({ id: anthropometryFiles.id });
  return apagadas.length > 0;
}
