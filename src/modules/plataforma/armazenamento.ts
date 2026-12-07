import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { storedFiles, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getEnv } from '@/env';
import { detectarTipo, type TipoArquivo } from '@/lib/file-type';
import { logger } from '@/lib/logger';

export const COTA_BYTES = 5 * 1024 ** 3; // RN-18: 5 GB por tenant
export const COTA_AVISO = 0.8;
export const MSG_COTA_ESGOTADA = 'Espaço de armazenamento esgotado. Fale com o suporte.';

export type TipoDeArquivo =
  | 'logo' | 'capa' | 'exame' | 'plano_pdf' | 'diario_foto' | 'diario_foto_original' | 'orientacao_pdf' | 'exportacao'
  | 'documento_base' | 'documento_assinado' | 'documento_digitalizado' | 'exame_original' | 'exame_pagina' | 'ia_autorizacao_termo'
  | 'chat_anexo' | 'chat_anexo_original' | 'avaliacao_foto' | 'avaliacao_anexo' | 'avaliacao_laudo'
  // Plano 28 (regra 9): a foto do site profissional — do consultório, sem dono (fora de TIPOS_DO_PACIENTE)
  | 'site_foto'
  // Plano 29 (RN-623): o PDF do formulário em branco — do consultório, sem dono (fora de TIPOS_DO_PACIENTE)
  | 'formulario_pdf';

/** D4: arquivos com dono (paciente). O resto é do consultório. Plano 12: o original e as páginas do exame enviado. Plano 14A: o termo de autorização de IA em papel. Plano 21: fotos e anexos da avaliação física. */
export const TIPOS_DO_PACIENTE: readonly TipoDeArquivo[] = [
  'exame', 'plano_pdf', 'diario_foto', 'diario_foto_original', 'exportacao', 'documento_base', 'documento_assinado', 'documento_digitalizado',
  'exame_original', 'exame_pagina', 'ia_autorizacao_termo', 'chat_anexo', 'chat_anexo_original', 'avaliacao_foto', 'avaliacao_anexo', 'avaliacao_laudo',
];
export type ArquivoSalvo = { id: string; caminho: string; bytes: number; mime: string };

export class CotaEsgotadaError extends Error {
  override name = 'CotaEsgotadaError';
  constructor() {
    super(MSG_COTA_ESGOTADA);
  }
}
export class TipoNaoPermitidoError extends Error {
  override name = 'TipoNaoPermitidoError';
  constructor() {
    super('Formato de arquivo não permitido.');
  }
}

type Deps = { db?: Db; dataDir?: string };

export function nivelDeUso(bytes: number): {
  percentual: number;
  nivel: 'ok' | 'aviso' | 'esgotado';
} {
  const percentual = Math.min(100, Math.floor((bytes / COTA_BYTES) * 100));
  const nivel =
    bytes >= COTA_BYTES ? 'esgotado' : bytes >= COTA_BYTES * COTA_AVISO ? 'aviso' : 'ok';
  return { percentual, nivel };
}

/** Caminho absoluto dentro de DATA_DIR; qualquer coisa que escape da pasta é erro (path traversal). */
export function resolverCaminho(dataDir: string, caminho: string): string {
  const raiz = path.resolve(dataDir);
  const alvo = path.resolve(raiz, caminho);
  if (!caminho || !alvo.startsWith(raiz + path.sep))
    throw new Error('caminho fora do diretório de dados');
  return alvo;
}

/**
 * Salva um arquivo do tenant. O tipo vem do conteúdo (nunca do nome); SVG nunca é guardado
 * (a Tarefa 10 converte o logo SVG em PNG antes). A cota é reservada na mesma transação do
 * registro: a linha do tenant fica travada até o commit, então uploads simultâneos não passam do limite.
 * ORDEM DE TRAVAS (evita deadlock): dono do arquivo (paciente, em `antesDaReserva`) → tenant (cota) → `registrar`.
 * É a mesma ordem de `apagarArquivo` (`naMesmaTransacao` → tenant). O caminho de gravação é o de `gravarArquivos`.
 */
export async function salvarArquivo(
  ctx: TenantContext,
  input: {
    tipo: TipoDeArquivo;
    conteudo: Buffer;
    permitidos: readonly TipoArquivo['ext'][];
    /** Grava o registro que aponta para o arquivo (exame, exportação) na mesma transação. */
    registrar?: (tx: Tx, arquivo: ArquivoSalvo) => Promise<void>;
    /** Roda na transação ANTES da reserva de cota: é onde se trava o dono do arquivo (paciente). */
    antesDaReserva?: (tx: Tx) => Promise<void>;
    /** Só a exportação LGPD (obrigação legal, art. 18): o arquivo conta na cota, mas não é barrado por ela. */
    naoBarrarPelaCota?: boolean;
    /** D4: dono do arquivo — obrigatório nos TIPOS_DO_PACIENTE, proibido no resto. */
    patientId?: string;
    /**
     * Caminho do arquivo que este substitui (a foto original do diário trocada pelo JPEG), apagado logo depois por
     * `apagarArquivo`: a cota é conferida pela diferença — trocar por um arquivo menor nunca é barrado por ela. A reserva
     * continua sendo do arquivo inteiro; quem devolve o espaço do substituído é o `apagarArquivo` dele.
     */
    substitui?: string;
  },
  deps: Deps = {},
): Promise<ArquivoSalvo> {
  const { conteudo, registrar, substitui, ...resto } = input;
  const [arquivo] = await gravarArquivos(
    ctx,
    'salvarArquivo',
    {
      ...resto,
      conteudos: [conteudo],
      // O tamanho do substituído vem do registro (no tenant, pela RLS), nunca de quem chama
      liberados: substitui
        ? async (tx) => (await tx.select({ bytes: storedFiles.bytes }).from(storedFiles).where(eq(storedFiles.caminho, substitui)))[0]?.bytes ?? 0
        : undefined,
      registrar: registrar && ((tx, [a]) => registrar(tx, a)),
    },
    deps,
  );
  return arquivo;
}

/**
 * Plano 12 (DEP-09 reduzida, PM-8): vários arquivos com UMA reserva de cota (a soma) e um `registrar` só — tudo ou nada.
 * Só o envio de exame pelo paciente usa: a sessão de paciente não tem DELETE em stored_files e não conseguiria desfazer um
 * envio gravado pela metade. Tudo é conferido antes de gravar (tipo pelo conteúdo de cada um); o conteúdo vai ao disco antes
 * da transação (como salvarArquivo); a mesma ordem de travas: dono (`antesDaReserva`) → tenant (cota) → `registrar`.
 */
export async function salvarArquivos(
  ctx: TenantContext,
  input: {
    tipo: TipoDeArquivo;
    conteudos: readonly Buffer[];
    permitidos: readonly TipoArquivo['ext'][];
    patientId?: string;
    antesDaReserva?: (tx: Tx) => Promise<void>;
    registrar?: (tx: Tx, arquivos: ArquivoSalvo[]) => Promise<void>;
  },
  deps: Deps = {},
): Promise<ArquivoSalvo[]> {
  return gravarArquivos(ctx, 'salvarArquivos', input, deps);
}

/**
 * Regra 9 num lugar só (revisão da T2 do Plano 12): o caminho de gravação de `salvarArquivo` e de `salvarArquivos`.
 * Dono obrigatório nos TIPOS_DO_PACIENTE (D4); tipo pelo conteúdo de CADA arquivo, conferido antes de gravar qualquer um,
 * com SVG sempre recusado; caminho só com tenant, tipo e UUID (nunca texto do usuário); o `.tmp` no formato
 * `<destino>.<pid>.tmp` que `limparTmpOrfaos` varre; conteúdo no disco ANTES da transação (a linha do tenant e o dono
 * ficam travados só pelo `rename`, não pelo tempo de escrita de um arquivo grande); uma reserva de cota pela soma, num
 * UPDATE condicional na linha do tenant; INSERT em stored_files, `registrar` e `rename` na mesma transação; no erro, sai
 * todo `.tmp` e todo arquivo já renomeado (o commit falhou depois da gravação).
 */
async function gravarArquivos(
  ctx: TenantContext,
  quem: 'salvarArquivo' | 'salvarArquivos',
  input: {
    tipo: TipoDeArquivo;
    conteudos: readonly Buffer[];
    permitidos: readonly TipoArquivo['ext'][];
    patientId?: string;
    antesDaReserva?: (tx: Tx) => Promise<void>;
    /** Bytes de um arquivo substituído (lidos do registro, na transação): a cota é conferida pela diferença. */
    liberados?: (tx: Tx) => Promise<number>;
    naoBarrarPelaCota?: boolean;
    registrar?: (tx: Tx, arquivos: ArquivoSalvo[]) => Promise<void>;
  },
  deps: Deps,
): Promise<ArquivoSalvo[]> {
  const db = deps.db ?? getDb();
  const dataDir = deps.dataDir ?? getEnv().DATA_DIR;
  if (TIPOS_DO_PACIENTE.includes(input.tipo) !== Boolean(input.patientId)) {
    throw new Error(`${quem}: patientId ${input.patientId ? 'proibido' : 'obrigatório'} para o tipo ${input.tipo}`);
  }
  if (!input.conteudos.length) throw new TipoNaoPermitidoError();
  const itens = input.conteudos.map((conteudo) => {
    const real = conteudo.length ? detectarTipo(conteudo) : null;
    if (!real || real.ext === 'svg' || !input.permitidos.includes(real.ext)) throw new TipoNaoPermitidoError();
    const id = randomUUID();
    const caminho = `${ctx.tenantId}/${input.tipo}/${id}.${real.ext}`;
    const destino = resolverCaminho(dataDir, caminho);
    return { id, caminho, destino, tmp: `${destino}.${process.pid}.tmp`, conteudo, bytes: conteudo.length, mime: real.mime };
  });
  const total = itens.reduce((s, i) => s + i.bytes, 0);
  const gravados: string[] = [];
  try {
    for (const i of itens) {
      await mkdir(path.dirname(i.destino), { recursive: true, mode: 0o750 });
      await writeFile(i.tmp, i.conteudo, { mode: 0o640, flag: 'wx' });
    }
    return await withTenant(
      ctx,
      async (tx) => {
        if (input.antesDaReserva) await input.antesDaReserva(tx);
        const liberados = input.liberados ? await input.liberados(tx) : 0;
        const reserva = await tx
          .update(tenants)
          .set({ armazenamentoBytes: sql`${tenants.armazenamentoBytes} + ${total}` })
          .where(
            and(
              eq(tenants.id, ctx.tenantId),
              input.naoBarrarPelaCota ? undefined : sql`${tenants.armazenamentoBytes} + ${total} - ${liberados} <= ${COTA_BYTES}`,
            ),
          )
          .returning({ id: tenants.id });
        if (!reserva.length) throw new CotaEsgotadaError();
        await tx.insert(storedFiles).values(
          itens.map((i) => ({ id: i.id, tenantId: ctx.tenantId, tipo: input.tipo, caminho: i.caminho, bytes: i.bytes, mime: i.mime, criadoPor: ctx.actorUserId ?? null, patientId: input.patientId ?? null })),
        );
        const arquivos = itens.map((i) => ({ id: i.id, caminho: i.caminho, bytes: i.bytes, mime: i.mime }));
        if (input.registrar) await input.registrar(tx, arquivos);
        for (const i of itens) {
          await rename(i.tmp, i.destino);
          gravados.push(i.destino);
        }
        return arquivos;
      },
      db,
    );
  } catch (err) {
    for (const i of itens) await rm(i.tmp, { force: true }).catch(() => undefined);
    for (const d of gravados) await rm(d, { force: true }).catch(() => undefined); // o commit falhou depois da gravação
    throw err;
  }
}

/**
 * Apaga o registro e devolve o espaço; por padrão o arquivo sai do disco depois do commit (falha no `rm`
 * só vira aviso de arquivo órfão). Ordem de travas: `naMesmaTransacao` (paciente/dono) → tenant (cota), igual a `salvarArquivo`.
 * `removerAntesDoCommit`: o `rm` roda na transação e, se falhar, nada é apagado.
 */
export async function apagarArquivo(
  ctx: TenantContext,
  filtro: { id: string } | { caminho: string },
  deps: Deps & {
    naMesmaTransacao?: (tx: Tx) => Promise<boolean>;
    removerAntesDoCommit?: boolean;
  } = {},
): Promise<boolean> {
  const db = deps.db ?? getDb();
  const dataDir = deps.dataDir ?? getEnv().DATA_DIR;
  const onde =
    'id' in filtro ? eq(storedFiles.id, filtro.id) : eq(storedFiles.caminho, filtro.caminho);
  const apagado = await withTenant(
    ctx,
    async (tx) => {
      if (deps.naMesmaTransacao && !(await deps.naMesmaTransacao(tx))) return null;
      const [row] = await tx
        .delete(storedFiles)
        .where(onde)
        .returning({ caminho: storedFiles.caminho, bytes: storedFiles.bytes });
      if (!row) return null;
      await tx
        .update(tenants)
        .set({ armazenamentoBytes: sql`greatest(${tenants.armazenamentoBytes} - ${row.bytes}, 0)` })
        .where(eq(tenants.id, ctx.tenantId));
      if (deps.removerAntesDoCommit)
        await rm(resolverCaminho(dataDir, row.caminho), { force: true });
      return row;
    },
    db,
  );
  if (!apagado) return false;
  if (!deps.removerAntesDoCommit) {
    await rm(resolverCaminho(dataDir, apagado.caminho), { force: true }).catch((err: unknown) =>
      // RNF-11: a mensagem do erro de disco leva o caminho; no log, só o código
      logger.warn({ motivo: motivoDoErro(err), tenantId: ctx.tenantId }, 'arquivo órfão no disco'),
    );
  }
  return true;
}

/** Para o log: o código do erro (ENOENT, EACCES…), nunca a mensagem — a de disco leva o caminho (RNF-11). */
export const motivoDoErro = (err: unknown): string =>
  err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : 'erro';

/**
 * Plano 03 (c): `salvarArquivo`/`salvarArquivos` (`gravarArquivos`) gravam `<destino>.<pid>.tmp` antes da transação; uma queda deixa o .tmp.
 * Uma pasta ilegível (ou que some no meio) e um .tmp que não sai não param a varredura dos outros tenants:
 * o log leva só o tenant e o motivo, nunca o caminho.
 */
export async function limparTmpOrfaos(dataDir: string, agora: Date, idadeMinMs = 24 * 3600_000): Promise<number> {
  const avisar = (tenantId: string, err: unknown) => logger.warn({ tenantId, motivo: motivoDoErro(err) }, 'falha na limpeza de .tmp órfãos');
  const ler = (pasta: string, tenantId: string) =>
    readdir(pasta, { withFileTypes: true }).catch((err: unknown) => {
      avisar(tenantId, err);
      return [];
    });
  let apagados = 0;
  for (const tenant of await readdir(dataDir, { withFileTypes: true }).catch(() => [])) {
    if (!tenant.isDirectory()) continue;
    for (const tipo of await ler(path.join(dataDir, tenant.name), tenant.name)) {
      if (!tipo.isDirectory()) continue;
      const pasta = path.join(dataDir, tenant.name, tipo.name);
      for (const f of await ler(pasta, tenant.name)) {
        if (!/\.\d+\.tmp$/.test(f.name)) continue;
        const caminho = path.join(pasta, f.name);
        // um .tmp que acabou de virar o arquivo final (rename) some entre o readdir e o stat: não é órfão
        const info = await stat(caminho).catch(() => null);
        if (!info || agora.getTime() - info.mtimeMs < idadeMinMs) continue;
        try {
          await rm(caminho, { force: true });
          apagados++;
        } catch (err) {
          avisar(tenant.name, err);
        }
      }
    }
  }
  return apagados;
}
