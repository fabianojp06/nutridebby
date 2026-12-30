import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Db, Queryable } from '@/db/client';
import { adminActions, cobrancaConfig, tenants } from '@/db/schema';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { FUSO_DA_COBRANCA as FUSO } from '@/modules/assinatura/maquina';
import { MSG_ASSINATURA, preencher } from '@/modules/assinatura/textos';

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

/**
 * (rev.) A cobrança só pode ser ligada com o pagamento pelo NutriDeby disponível: vira `true` na Entrega 3, junto com a tela
 * de pagamento. Em produção, a Entrega 2 não tem como ser ligada pela tela.
 */
export const PAGAMENTO_DISPONIVEL = false;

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
 * espera e recebe "já está ligada"). Recusa sem o pagamento disponível e sem nenhuma conta isenta pela admin (rev.).
 * As elegíveis vão a `teste` com a data da ligação e o dia 0 em Brasília; a ação vai a `admin_actions`.
 */
export async function ligarCobranca(
  db: Db,
  input: { adminUserId: string; agora: Date },
  deps: { pagamentoDisponivel?: boolean } = {},
): Promise<{ ok: true; emTeste: number } | { erro: string }> {
  const { adminUserId, agora } = input;
  return db.transaction(async (tx) => {
    const [c] = await tx.select({ ligadaEm: cobrancaConfig.ligadaEm }).from(cobrancaConfig).for('update');
    if (c?.ligadaEm) return { erro: preencher(MSG_ASSINATURA.erroJaLigada, { data: dataEmBrasilia(c.ligadaEm) }) };
    if (!(deps.pagamentoDisponivel ?? PAGAMENTO_DISPONIVEL)) return { erro: MSG_ASSINATURA.erroPagamentoIndisponivel };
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
