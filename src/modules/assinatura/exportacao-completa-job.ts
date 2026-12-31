import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq, inArray, isNotNull, isNull, lt, lte, or } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { Db, Tx } from '@/db/client';
import { appointments, exportacoesConsultorio, locaisAtendimento, patients, user } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { enqueueEmail } from '@/email/queue';
import type { EmailMessage } from '@/email/types';
import { logger } from '@/lib/logger';
import { urlDoApp } from '@/lib/url-do-app';
import { ROTULO_MODALIDADE } from '@/modules/agenda/constantes';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { ROTULO_STATUS } from '@/modules/agenda/status';
import { celulaTexto } from '@/modules/financeiro/csv';
import { lancamentosDoConsultorio } from '@/modules/financeiro/titular';
import { zipDoPaciente } from '@/modules/pacientes/exportacao-job';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import type { renderizarProntuario } from '@/modules/pacientes/prontuario-pdf';
import { motivoDoErro, resolverCaminho } from '@/modules/plataforma/armazenamento';
import { buscarTenant, getAcessoDoConsultorio, listarTenantsParaVarredura } from '@/modules/plataforma/tenant-status';
import { EXPORTACAO_COMPLETA_PATH } from './acesso';
import {
  comAnonimizadoDepois,
  EXPORTACAO_COMPLETA_PERDIDA_MS,
  EXPORTACAO_COMPLETA_VALIDADE_MS,
  nomeDoZip,
  pastaDaExportacao,
  type ArquivoDaExportacao,
} from './exportacao-completa';
import { ultimoDiaDaExportacao, type SituacaoDoCiclo } from './maquina';

/**
 * E2-06: a geração da exportação completa do consultório (job `exportacao-consultorio`, só no worker: importa o PDF do
 * prontuário). Os arquivos vão para `DATA_DIR/exportacoes-consultorio/<tenant>/<pedido>/`, fora de `stored_files` e da
 * cota (a pasta some em 7 dias). Nada de dado de paciente no log: só ids e o motivo do erro.
 */

const BOM = '\uFEFF';
const FIM = '\r\n';
const SEP = ';';
const MANIFESTO = '.progresso.json';
const AGENDA = 'agenda.csv';
const FINANCEIRO = 'financeiro.csv';

type Enfileirar = (msg: EmailMessage, tx: Tx) => Promise<unknown>;
export type DepsDaExportacaoCompleta = {
  db: Db;
  dataDir: string;
  now?: Date;
  /** APP_URL do worker: o link do e-mail. */
  appUrl?: string;
  boss?: PgBoss;
  enfileirar?: Enfileirar;
  renderizar?: typeof renderizarProntuario;
  /** A última tentativa do pg-boss: a falha vira "falhou" em vez de voltar à fila. */
  ultimaTentativa?: boolean;
};

const planilha = (linhas: string[][]) => BOM + linhas.map((l) => l.join(SEP) + FIM).join('');

/** "250,00", "-75,50": como no CSV do Financeiro (número que a planilha lê, sem "R$" nem milhar). */
function reais(centavos: number): string {
  const abs = Math.abs(centavos);
  return `${centavos < 0 ? '-' : ''}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

/** O nome do paciente na planilha: vazio no anonimizado (o nome dele já foi trocado; a linha fica pelo histórico). */
const nomeNaPlanilha = (p: { nome: string | null; anonimizadoEm: Date | null } | null) => (p && !p.anonimizadoEm ? p.nome : null);

/** `agenda.csv`: todas as consultas, da mais antiga à mais nova, na hora do consultório. */
async function csvDaAgenda(tx: Tx, fuso: string): Promise<string> {
  const linhas = await tx
    .select({
      inicio: appointments.inicio,
      status: appointments.status,
      modalidade: appointments.modalidade,
      nome: patients.nome,
      anonimizadoEm: patients.anonimizadoEm,
      local: locaisAtendimento.nome,
    })
    .from(appointments)
    .leftJoin(patients, and(eq(patients.tenantId, appointments.tenantId), eq(patients.id, appointments.patientId)))
    .leftJoin(locaisAtendimento, and(eq(locaisAtendimento.tenantId, appointments.tenantId), eq(locaisAtendimento.id, appointments.localId)))
    .orderBy(asc(appointments.inicio), asc(appointments.id));
  return planilha([
    ['Data', 'Hora', 'Paciente', 'Situação', 'Local', 'Tipo'],
    ...linhas.map((c) => {
      const { data, hora } = partesNoFuso(c.inicio, fuso);
      return [
        formatarData(data),
        hora,
        celulaTexto(nomeNaPlanilha(c)),
        ROTULO_STATUS[c.status as keyof typeof ROTULO_STATUS] ?? '',
        celulaTexto(c.local),
        ROTULO_MODALIDADE[c.modalidade as keyof typeof ROTULO_MODALIDADE] ?? '',
      ];
    }),
  ]);
}

/** `financeiro.csv`: os lançamentos do consultório (com e sem paciente), pela data de referência (RN-306). */
async function csvDoFinanceiro(tx: Tx, hoje: string): Promise<string> {
  const linhas = await lancamentosDoConsultorio(tx, hoje);
  return planilha([
    ['Data', 'Tipo', 'Categoria', 'Descrição', 'Paciente', 'Valor', 'Situação', 'Forma de pagamento'],
    ...linhas.map((l) => [
      formatarData(l.data),
      l.tipoRotulo,
      celulaTexto(l.categoria),
      celulaTexto(l.descricao),
      celulaTexto(l.paciente),
      reais(l.valorCentavos),
      l.situacaoRotulo,
      l.formaRotulo ?? '',
    ]),
  ]);
}

/** Grava pelo temporário + rename: a pasta nunca fica com um arquivo pela metade. */
async function gravar(alvo: string, conteudo: Buffer | string): Promise<void> {
  const tmp = `${alvo}.tmp`;
  await writeFile(tmp, conteudo);
  await rename(tmp, alvo);
}

async function lerManifesto(pasta: string): Promise<Record<string, number>> {
  try {
    return JSON.parse(await readFile(path.join(pasta, MANIFESTO), 'utf8')) as Record<string, number>;
  } catch {
    return {};
  }
}

const tamanho = async (alvo: string) => (await stat(alvo).catch(() => null))?.size ?? null;

/**
 * Gera a exportação completa: um ZIP por paciente não anonimizado (`paciente-<id>.zip`, o mesmo da exportação da equipe,
 * em sequência), `agenda.csv` e `financeiro.csv`. A nova tentativa continua de onde parou: o ZIP já gravado com o tamanho
 * do manifesto não é refeito. No fim, numa transação só: "pronta" por 7 dias, a lista dos arquivos e o e-mail a quem
 * pediu. Pedido que não está pendente: 'ignorada'. Consultório com o acesso fechado (suspenso, encerrado, eliminado):
 * 'falhou', sem e-mail.
 */
export async function gerarExportacaoCompleta(
  data: { tenantId: string; exportacaoId: string },
  deps: DepsDaExportacaoCompleta,
): Promise<'pronta' | 'falhou' | 'ignorada'> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const ctx: TenantContext = { tenantId: data.tenantId, role: 'worker' };
  const marcarFalhou = () =>
    withTenant(
      ctx,
      (tx) =>
        tx
          .update(exportacoesConsultorio)
          .set({ status: 'falhou', updatedAt: now })
          .where(and(eq(exportacoesConsultorio.id, data.exportacaoId), eq(exportacoesConsultorio.status, 'pendente'))),
      db,
    );
  const [pedido] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select()
        .from(exportacoesConsultorio)
        .where(and(eq(exportacoesConsultorio.id, data.exportacaoId), eq(exportacoesConsultorio.status, 'pendente'))),
    db,
  );
  if (!pedido) return 'ignorada';
  const acesso = await getAcessoDoConsultorio(db, data.tenantId);
  if (acesso === null || acesso === 'fechado') {
    await marcarFalhou();
    logger.info({ tenantId: data.tenantId, exportacaoId: data.exportacaoId }, 'exportação completa com o acesso fechado: não gerada');
    return 'falhou';
  }
  try {
    const tenant = await buscarTenant(db, data.tenantId);
    const fuso = tenant?.fuso ?? 'America/Sao_Paulo';
    const situacao: SituacaoDoCiclo | null =
      tenant?.assinaturaEstado === 'so_exportar' && tenant.assinaturaEstadoEm
        ? { estado: 'so_exportar', estadoEm: tenant.assinaturaEstadoEm, periodoFim: null, cicloRef: null, renovacaoCancelada: false }
        : null;
    const pasta = resolverCaminho(deps.dataDir, pastaDaExportacao(data.tenantId, data.exportacaoId));
    await mkdir(pasta, { recursive: true });

    const lista = await withTenant(
      ctx,
      (tx) => tx.select({ id: patients.id }).from(patients).where(isNull(patients.anonimizadoEm)).orderBy(asc(patients.createdAt), asc(patients.id)),
      db,
    );
    const manifesto = await lerManifesto(pasta);
    for (const { id } of lista) {
      const nome = nomeDoZip(id);
      const alvo = path.join(pasta, nome);
      if (manifesto[nome] !== undefined && manifesto[nome] === (await tamanho(alvo))) continue;
      const zip = await zipDoPaciente(
        db,
        { id: data.tenantId, fuso, nomeExibicao: tenant?.nomeExibicao ?? 'NutriDeby' },
        id,
        { dataDir: deps.dataDir, now, renderizar: deps.renderizar },
      );
      await gravar(alvo, zip);
      manifesto[nome] = zip.length;
      await gravar(path.join(pasta, MANIFESTO), JSON.stringify(manifesto));
    }

    const [agenda, financeiro] = await withTenant(
      ctx,
      async (tx) => [await csvDaAgenda(tx, fuso), await csvDoFinanceiro(tx, hojeNoFuso(fuso, now))],
      db,
    );
    await gravar(path.join(pasta, AGENDA), agenda);
    await gravar(path.join(pasta, FINANCEIRO), financeiro);

    const expiraEm = new Date(now.getTime() + EXPORTACAO_COMPLETA_VALIDADE_MS);
    const appUrl = deps.appUrl ?? '';
    const enfileirar: Enfileirar =
      deps.enfileirar ?? ((msg, tx) => enqueueEmail(msg, { tx, tenantId: data.tenantId, ...(deps.boss ? { boss: deps.boss } : {}) }));
    const arquivos = await withTenant(
      ctx,
      async (tx): Promise<ArquivoDaExportacao[] | null> => {
        const [atual] = await tx
          .select({ status: exportacoesConsultorio.status })
          .from(exportacoesConsultorio)
          .where(eq(exportacoesConsultorio.id, data.exportacaoId))
          .for('update');
        if (atual?.status !== 'pendente') return null;
        // o paciente anonimizado durante a geração sai da lista (o ZIP dele é apagado logo abaixo)
        const ids = lista.map((p) => p.id);
        const anonimizados = new Set(
          ids.length
            ? (await tx.select({ id: patients.id }).from(patients).where(and(inArray(patients.id, ids), isNotNull(patients.anonimizadoEm)))).map((p) => p.id)
            : [],
        );
        const zips: ArquivoDaExportacao[] = [];
        for (const { id } of lista) {
          if (anonimizados.has(id)) continue;
          const bytes = await tamanho(path.join(pasta, nomeDoZip(id)));
          if (bytes === null) throw new Error('ZIP do paciente sumiu da pasta');
          zips.push({ nome: nomeDoZip(id), bytes, patientId: id });
        }
        const lista2: ArquivoDaExportacao[] = [
          { nome: AGENDA, bytes: Buffer.byteLength(agenda) },
          { nome: FINANCEIRO, bytes: Buffer.byteLength(financeiro) },
          ...zips,
        ];
        await tx
          .update(exportacoesConsultorio)
          .set({ status: 'pronta', arquivos: lista2, prontaEm: now, expiraEm, updatedAt: now })
          .where(eq(exportacoesConsultorio.id, data.exportacaoId));
        const [quem] = await tx.select({ email: user.email }).from(user).where(eq(user.id, pedido.solicitadoPor));
        if (quem)
          await enfileirar(
            {
              tipo: 'exportacao_consultorio_pronta',
              para: quem.email,
              link: urlDoApp(appUrl, EXPORTACAO_COMPLETA_PATH),
              // no "só exportar", não passa do último dia do estado (a conta é encerrada no dia 30, E2-09)
              validoAte: formatarData(ultimoDiaDaExportacao(expiraEm, situacao)),
            },
            tx,
          );
        return lista2;
      },
      db,
    );
    if (!arquivos) return 'ignorada';
    // o que não está na lista (manifesto, ZIP de quem foi anonimizado, sobra de outra tentativa) sai da pasta
    const ficam = new Set(arquivos.map((a) => a.nome));
    for (const f of await readdir(pasta)) if (!ficam.has(f)) await rm(path.join(pasta, f), { force: true });
    return 'pronta';
  } catch (err) {
    logger.error(
      { motivo: motivoDoErro(err), tenantId: data.tenantId, exportacaoId: data.exportacaoId, definitivo: !!deps.ultimaTentativa },
      'falha ao gerar a exportação completa',
    );
    if (!deps.ultimaTentativa) throw err;
    await marcarFalhou();
    await rm(resolverCaminho(deps.dataDir, pastaDaExportacao(data.tenantId, data.exportacaoId)), { recursive: true, force: true }).catch(() => undefined);
    return 'falhou';
  }
}

/**
 * A varredura diária (`retencao-lgpd`): a pronta vencida perde a pasta e vira "expirada", e também a pronta ainda no prazo
 * com paciente do consultório anonimizado depois de `pronta_em` (E2-09: os ZIPs e as planilhas têm os dados de antes);
 * a pendente com mais de 2 horas (o job se perdeu) vira "falhou". Devolve quantas expiraram. Um tenant com erro não para os outros (só o motivo no log).
 */
export async function expirarExportacoesCompletas(db: Db, now: Date, deps: { dataDir: string }): Promise<number> {
  let expiradas = 0;
  for (const t of await listarTenantsParaVarredura(db)) {
    const ctx: TenantContext = { tenantId: t.id, role: 'worker' };
    try {
      const vencidas = await withTenant(
        ctx,
        (tx) =>
          tx
            .select({ id: exportacoesConsultorio.id })
            .from(exportacoesConsultorio)
            .where(and(eq(exportacoesConsultorio.status, 'pronta'), or(lte(exportacoesConsultorio.expiraEm, now), comAnonimizadoDepois))),
        db,
      );
      for (const v of vencidas) {
        // a pasta primeiro: se o UPDATE falhar, a próxima varredura apaga de novo (force) e marca
        await rm(resolverCaminho(deps.dataDir, pastaDaExportacao(t.id, v.id)), { recursive: true, force: true });
        await withTenant(
          ctx,
          (tx) =>
            tx
              .update(exportacoesConsultorio)
              .set({ status: 'expirada', arquivos: null, updatedAt: now })
              .where(and(eq(exportacoesConsultorio.id, v.id), eq(exportacoesConsultorio.status, 'pronta'))),
          db,
        );
        expiradas++;
      }
      const perdidas = await withTenant(
        ctx,
        (tx) =>
          tx
            .update(exportacoesConsultorio)
            .set({ status: 'falhou', updatedAt: now })
            .where(
              and(
                eq(exportacoesConsultorio.status, 'pendente'),
                lt(exportacoesConsultorio.createdAt, new Date(now.getTime() - EXPORTACAO_COMPLETA_PERDIDA_MS)),
              ),
            )
            .returning({ id: exportacoesConsultorio.id }),
        db,
      );
      // o que a geração perdida deixou pela metade
      for (const p of perdidas) await rm(resolverCaminho(deps.dataDir, pastaDaExportacao(t.id, p.id)), { recursive: true, force: true });
    } catch (err) {
      logger.error({ motivo: motivoDoErro(err), tenantId: t.id }, 'falha ao expirar as exportações completas');
    }
  }
  return expiradas;
}
