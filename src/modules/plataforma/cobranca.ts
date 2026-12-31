import { and, asc, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { Db, Queryable } from '@/db/client';
import { adminActions, cobrancaConfig, tenants } from '@/db/schema';
import { formatarData, hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { DIAS_SO_AVISA, FUSO_DA_COBRANCA as FUSO } from '@/modules/assinatura/maquina';
import { MSG_ASSINATURA, preencher } from '@/modules/assinatura/textos';
import type { ConfigAsaas } from '@/modules/cobranca/asaas/config';
import { MSG_COBRANCA } from '@/modules/cobranca/textos';

/**
 * Planos e Cobrança, Entrega 2 (E2-02): a chave global da cobrança (`cobranca_config`, linha única, fora da RLS; qualquer
 * contexto lê, só a admin muda — gatilho `cobranca_config_da_admin`). Sem a linha, desligada: o motor não faz nada.
 * E2-08: a ligação em lote, a prévia e a entrada em teste no aceite do convite e na reativação.
 *
 * Só `tenants`, `cobranca_config` e `admin_actions` (nenhuma tabela 🔒): o admin importa este arquivo
 * (`src/app/admin/sem-tabelas-tenant.test.ts`).
 */
export async function lerConfigDaCobranca(q: Queryable): Promise<{ ligadaEm: Date | null; bloqueioLigado: boolean }> {
  const [c] = await q.select({ ligadaEm: cobrancaConfig.ligadaEm, bloqueioLigado: cobrancaConfig.bloqueioLigado }).from(cobrancaConfig).limit(1);
  return c ? { ligadaEm: c.ligadaEm, bloqueioLigado: c.bloqueioLigado } : { ligadaEm: null, bloqueioLigado: false };
}

/** E3-09a: a config inteira da cobrança (a chave, o bloqueio, a nota fiscal e a lista de teste do sandbox). */
export type ConfigDaCobranca = {
  ligadaEm: Date | null;
  bloqueioLigado: boolean;
  nfServicoId: string | null;
  nfServicoCodigo: string | null;
  nfServicoNome: string | null;
  nfAliquotaIss: number | null;
  nfDescricao: string | null;
  consultoriosDeTeste: string[];
};

const COLUNAS_DA_CONFIG = {
  ligadaEm: cobrancaConfig.ligadaEm,
  bloqueioLigado: cobrancaConfig.bloqueioLigado,
  nfServicoId: cobrancaConfig.nfServicoId,
  nfServicoCodigo: cobrancaConfig.nfServicoCodigo,
  nfServicoNome: cobrancaConfig.nfServicoNome,
  nfAliquotaIss: cobrancaConfig.nfAliquotaIss,
  nfDescricao: cobrancaConfig.nfDescricao,
  consultoriosDeTeste: cobrancaConfig.consultoriosDeTeste,
};
const CONFIG_VAZIA: ConfigDaCobranca = { ligadaEm: null, bloqueioLigado: false, nfServicoId: null, nfServicoCodigo: null, nfServicoNome: null, nfAliquotaIss: null, nfDescricao: null, consultoriosDeTeste: [] };

function configDaLinha(c: { [K in keyof typeof COLUNAS_DA_CONFIG]: unknown } | undefined): ConfigDaCobranca {
  if (!c) return CONFIG_VAZIA;
  return {
    ligadaEm: c.ligadaEm as Date | null,
    bloqueioLigado: c.bloqueioLigado as boolean,
    nfServicoId: c.nfServicoId as string | null,
    nfServicoCodigo: c.nfServicoCodigo as string | null,
    nfServicoNome: c.nfServicoNome as string | null,
    nfAliquotaIss: c.nfAliquotaIss === null ? null : Number(c.nfAliquotaIss),
    nfDescricao: c.nfDescricao as string | null,
    consultoriosDeTeste: (c.consultoriosDeTeste as string[] | null) ?? [],
  };
}

/** `lerConfigDaCobranca` com a nota fiscal e a lista de teste (o motor e o resumo seguem com a leitura enxuta). */
export async function lerConfigCompletaDaCobranca(q: Queryable): Promise<ConfigDaCobranca> {
  const [c] = await q.select(COLUNAS_DA_CONFIG).from(cobrancaConfig).limit(1);
  return configDaLinha(c);
}

/**
 * E3-09a (Review Focus 5, §12.12): a cobrança real só liga com o Asaas de PRODUÇÃO configurado (sem ele ou com o sandbox, não)
 * e com a nota fiscal configurada (o nome do serviço e um entre o código do Asaas e o municipal).
 */
export function prontoParaCobrar(config: ConfigDaCobranca, asaas: Pick<ConfigAsaas, 'ambiente'> | null): { ok: true } | { erro: string } {
  if (!asaas || asaas.ambiente !== 'producao') return { erro: MSG_COBRANCA.admin.ligarSoComProducao };
  if (!config.nfServicoNome?.trim() || !(config.nfServicoId?.trim() || config.nfServicoCodigo?.trim())) return { erro: MSG_COBRANCA.admin.configureANota };
  return { ok: true };
}

/**
 * (rev.) A cobrança só pode ser ligada com o pagamento pelo NutriDeby disponível: `true` desde a Entrega 3 (E3-03), com a
 * tela de pagamento (`/conta/pagamento`).
 */
export const PAGAMENTO_DISPONIVEL = true;

const dataEmBrasilia = (d: Date) => formatarData(hojeNoFuso(FUSO, d));

/** Quem a ligação põe em teste (Decisão 3): isenta sem a marca da admin, com o DPA aceito (convite aceito) e ativa. */
const ELEGIVEL = and(
  eq(tenants.assinaturaEstado, 'isenta'),
  eq(tenants.assinaturaIsentaPelaAdmin, false),
  isNotNull(tenants.dpaAceitoEm),
  eq(tenants.status, 'ativa'),
  isNull(tenants.dadosEliminadosEm),
);

type ContaDaPrevia = { id: string; nome: string };
export type PreviaDaLigacao = {
  entramEmTeste: ContaDaPrevia[];
  isentasPelaAdmin: ContaDaPrevia[];
  semConviteAceito: ContaDaPrevia[];
  suspensas: ContaDaPrevia[];
};

/**
 * As quatro listas da tela da ligação, só das contas isentas (as que a admin marcou como ativa ou pausada não mudam com a
 * ligação). (rev.) A suspensa no dia da ligação fica de fora e entra em teste na reativação (`reativarConta`).
 */
export async function previaDaLigacao(db: Db): Promise<PreviaDaLigacao> {
  const linhas = await db
    .select({ id: tenants.id, nome: tenants.nomeExibicao, pelaAdmin: tenants.assinaturaIsentaPelaAdmin, dpa: tenants.dpaAceitoEm, status: tenants.status })
    .from(tenants)
    .where(and(eq(tenants.assinaturaEstado, 'isenta'), isNull(tenants.dadosEliminadosEm)))
    .orderBy(asc(tenants.nomeExibicao), asc(tenants.id));
  const p: PreviaDaLigacao = { entramEmTeste: [], isentasPelaAdmin: [], semConviteAceito: [], suspensas: [] };
  for (const l of linhas) {
    const conta = { id: l.id, nome: l.nome };
    if (l.pelaAdmin) p.isentasPelaAdmin.push(conta);
    else if (!l.dpa) p.semConviteAceito.push(conta);
    else if (l.status !== 'ativa') p.suspensas.push(conta);
    else p.entramEmTeste.push(conta);
  }
  return p;
}

/**
 * Liga a cobrança (Decisão 3), no contexto vazio, com a linha da config `FOR UPDATE` (duas admins ao mesmo tempo: a segunda
 * espera e recebe "já está ligada"). Recusa sem o pagamento disponível, sem o Asaas de produção e a nota fiscal
 * (`prontoParaCobrar`, E3-09a) e sem nenhuma conta isenta pela admin (rev.).
 * As elegíveis vão a `teste` com a data da ligação e o dia 0 em Brasília; a ação vai a `admin_actions`.
 */
export async function ligarCobranca(
  db: Db,
  input: { adminUserId: string; agora: Date },
  deps: { pagamentoDisponivel?: boolean; /** O Asaas do processo (`configDoAsaas`); sem ele, a ligação é recusada. */ asaas?: Pick<ConfigAsaas, 'ambiente'> | null } = {},
): Promise<{ ok: true; emTeste: number } | { erro: string }> {
  const { adminUserId, agora } = input;
  return db.transaction(async (tx) => {
    const [linhaDaConfig] = await tx.select(COLUNAS_DA_CONFIG).from(cobrancaConfig).for('update');
    const c = configDaLinha(linhaDaConfig);
    if (c.ligadaEm) return { erro: preencher(MSG_ASSINATURA.erroJaLigada, { data: dataEmBrasilia(c.ligadaEm) }) };
    if (!(deps.pagamentoDisponivel ?? PAGAMENTO_DISPONIVEL)) return { erro: MSG_ASSINATURA.erroPagamentoIndisponivel };
    const pronto = prontoParaCobrar(c, deps.asaas ?? null);
    if ('erro' in pronto) return pronto;
    const [isenta] = await tx.select({ id: tenants.id }).from(tenants).where(and(eq(tenants.assinaturaEstado, 'isenta'), eq(tenants.assinaturaIsentaPelaAdmin, true))).limit(1);
    if (!isenta) return { erro: MSG_ASSINATURA.erroNenhumaIsenta };
    const emTeste = await tx
      .update(tenants)
      .set({ assinaturaEstado: 'teste', assinaturaEstadoEm: agora, assinaturaCicloRef: hojeNoFuso(FUSO, agora), updatedAt: agora })
      .where(ELEGIVEL)
      .returning({ id: tenants.id });
    await tx.update(cobrancaConfig).set({ ligadaEm: agora, ligadaPor: adminUserId, updatedAt: agora }).where(eq(cobrancaConfig.id, true));
    await tx.insert(adminActions).values({ adminUserId, acao: 'ligar_cobranca', origem: 'admin' });
    return { ok: true as const, emTeste: emTeste.length };
  });
}

/**
 * Decisão 4 e (rev.) Decisão 3: com a cobrança ligada, a conta isenta sem a marca da admin, com o DPA aceito e ativa entra em
 * teste agora (dia 0 em Brasília). Chamada na transação do aceite do convite da nutricionista (`aceitarConvite`, depois do
 * aceite do DPA) e da reativação (`reativarConta`), no contexto vazio. Devolve se a conta entrou em teste.
 */
export async function entrarEmTesteSeLigada(tx: Queryable, tenantId: string, agora: Date): Promise<boolean> {
  const { ligadaEm } = await lerConfigDaCobranca(tx);
  if (!ligadaEm) return false;
  const r = await tx
    .update(tenants)
    .set({ assinaturaEstado: 'teste', assinaturaEstadoEm: agora, assinaturaCicloRef: hojeNoFuso(FUSO, agora), updatedAt: agora })
    .where(and(eq(tenants.id, tenantId), ELEGIVEL))
    .returning({ id: tenants.id });
  return r.length > 0;
}

// --- E3-09a: bloqueio automático, nota fiscal e consultórios de teste ------------------------------------------------------

/** Quando o bloqueio foi ligado pela última vez (a ação `ligar_bloqueio` mais recente), para a frase "ligado desde". */
export async function bloqueioLigadoDesde(q: Queryable): Promise<Date | null> {
  const [a] = await q.select({ em: adminActions.criadoEm }).from(adminActions).where(eq(adminActions.acao, 'ligar_bloqueio')).orderBy(desc(adminActions.criadoEm)).limit(1);
  return a?.em ?? null;
}

/** A data (dd/mm/aaaa) a partir da qual o bloqueio pode ser ligado: `ligada_em` (Brasília) mais 7 dias. */
export const bloqueioLiberadoEm = (ligadaEm: Date): string => formatarData(somarDias(hojeNoFuso(FUSO, ligadaEm), DIAS_SO_AVISA));

/**
 * Liga ou desliga o bloqueio automático (§7 trava 3), no contexto vazio, com a config `FOR UPDATE`. Ligar antes de
 * `ligada_em + 7 dias` ou com a cobrança desligada é recusado; desligar vale sempre. A ação vai a `admin_actions`.
 */
export async function definirBloqueio(db: Db, i: { adminUserId: string; ligado: boolean; agora: Date }): Promise<{ ok: true } | { erro: string }> {
  return db.transaction(async (tx) => {
    const [c] = await tx.select({ ligadaEm: cobrancaConfig.ligadaEm, ligado: cobrancaConfig.bloqueioLigado }).from(cobrancaConfig).for('update');
    if (i.ligado) {
      if (!c?.ligadaEm) return { erro: MSG_COBRANCA.admin.ligueACobranca };
      if (hojeNoFuso(FUSO, i.agora) < somarDias(hojeNoFuso(FUSO, c.ligadaEm), DIAS_SO_AVISA)) {
        return { erro: preencher(MSG_COBRANCA.admin.bloqueioAntesDaSemana, { data: bloqueioLiberadoEm(c.ligadaEm) }) };
      }
    }
    await tx.update(cobrancaConfig).set({ bloqueioLigado: i.ligado, updatedAt: i.agora }).where(eq(cobrancaConfig.id, true));
    await tx.insert(adminActions).values({ adminUserId: i.adminUserId, acao: i.ligado ? 'ligar_bloqueio' : 'desligar_bloqueio', origem: 'admin' });
    return { ok: true as const };
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Decisão 28: a lista dos consultórios que veem a tela de pagamento com o sandbox no servidor de produção. */
export async function definirConsultoriosDeTeste(db: Db, i: { adminUserId: string; tenantIds: string[] }): Promise<{ ok: true } | { erro: string }> {
  const ids = [...new Set(i.tenantIds)];
  if (ids.some((id) => !UUID.test(id))) return { erro: MSG_COBRANCA.admin.consultorioInexistente };
  return db.transaction(async (tx) => {
    if (ids.length) {
      const existentes = await tx.select({ id: tenants.id }).from(tenants).where(inArray(tenants.id, ids));
      if (existentes.length !== ids.length) return { erro: MSG_COBRANCA.admin.consultorioInexistente };
    }
    await tx.update(cobrancaConfig).set({ consultoriosDeTeste: ids, updatedAt: new Date() }).where(eq(cobrancaConfig.id, true));
    await tx.insert(adminActions).values({ adminUserId: i.adminUserId, acao: 'definir_consultorios_teste', origem: 'admin' });
    return { ok: true as const };
  });
}

/** Os consultórios para as caixas de seleção da lista de teste (nome e id; só `tenants`). */
export async function contasParaTeste(q: Queryable): Promise<ContaDaPrevia[]> {
  return q.select({ id: tenants.id, nome: tenants.nomeExibicao }).from(tenants).where(isNull(tenants.dadosEliminadosEm)).orderBy(asc(tenants.nomeExibicao), asc(tenants.id));
}

export type DadosDaNota = { servicoId: string | null; servicoCodigo: string | null; servicoNome: string; aliquotaIss: number; descricao: string };

/** Os dados fiscais da nota de cada pagamento (Decisão 20): o nome e a descrição, o código do serviço e o ISS de 0 a 5%. */
export async function definirNotaFiscal(db: Db, i: { adminUserId: string } & DadosDaNota): Promise<{ ok: true } | { erro: string }> {
  const M = MSG_COBRANCA.admin;
  const nome = i.servicoNome.trim();
  const descricao = i.descricao.trim();
  const servicoId = i.servicoId?.trim() || null;
  const servicoCodigo = i.servicoCodigo?.trim() || null;
  if (!nome) return { erro: M.notaNomeObrigatorio };
  if (!descricao) return { erro: M.notaDescricaoObrigatoria };
  if (!Number.isFinite(i.aliquotaIss) || i.aliquotaIss < 0 || i.aliquotaIss > 5) return { erro: M.notaAliquotaInvalida };
  if (!servicoId && !servicoCodigo) return { erro: M.notaServicoObrigatorio };
  return db.transaction(async (tx) => {
    await tx
      .update(cobrancaConfig)
      .set({ nfServicoId: servicoId, nfServicoCodigo: servicoCodigo, nfServicoNome: nome, nfAliquotaIss: i.aliquotaIss.toFixed(2), nfDescricao: descricao, updatedAt: new Date() })
      .where(eq(cobrancaConfig.id, true));
    await tx.insert(adminActions).values({ adminUserId: i.adminUserId, acao: 'configurar_nota_fiscal', origem: 'admin' });
    return { ok: true as const };
  });
}
