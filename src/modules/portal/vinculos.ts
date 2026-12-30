import { asc, eq } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { patients, tenants, type TenantRow } from '@/db/schema';
import { withConta } from '@/db/tenant';
import { acessoDoConsultorio } from '@/modules/assinatura/acesso';

/**
 * `tenantStatus` (E2-05): `ativa` só com o consultório em uso (`acessoDoConsultorio` = `aberto`); suspenso, em "só exportar",
 * encerrado ou eliminado dão `suspensa` — o portal e a escolha de vínculo recusam, como no consultório suspenso.
 */
export type Vinculo = { tenantId: string; patientId: string; nomeNutri: string; tenantStatus: 'ativa' | 'suspensa' };

const statusDoVinculo = (t: { status: string; assinaturaEstado: string; dadosEliminadosEm: Date | null }): Vinculo['tenantStatus'] =>
  acessoDoConsultorio(t) === 'aberto' ? 'ativa' : 'suspensa';
export type VinculoQualquer = Vinculo & { pacienteStatus: 'ativo' | 'arquivado' | 'bloqueado'; anonimizado: boolean };

/** RN-08: o vínculo dá acesso ao portal (arquivado, bloqueado e anonimizado não). O mesmo filtro nas duas leituras abaixo. */
const daAcessoAoPortal = (pacienteStatus: string, anonimizado: boolean) => pacienteStatus === 'ativo' && !anonimizado;

/**
 * D2 / §3: os vínculos (consultório, prontuário) da conta de paciente. Sem `todos`, só os que dão acesso ao portal
 * (RN-08: arquivado, bloqueado e anonimizado ficam de fora). Contexto `conta`: só patients da própria conta.
 * `tenants` não tem RLS (nome e status do consultório; a linha inteira em `vinculosComConsultorio`).
 */
export async function vinculosDaConta(userId: string, o?: { db?: Db; todos?: false }): Promise<Vinculo[]>;
export async function vinculosDaConta(userId: string, o: { db?: Db; todos: true }): Promise<VinculoQualquer[]>;
export async function vinculosDaConta(userId: string, o: { db?: Db; todos?: boolean } = {}): Promise<Vinculo[] | VinculoQualquer[]> {
  const linhas = await withConta(
    userId,
    (tx) =>
      tx
        .select({
          tenantId: patients.tenantId,
          patientId: patients.id,
          pacienteStatus: patients.status,
          anonimizadoEm: patients.anonimizadoEm,
          nomeNutri: tenants.nomeExibicao,
          status: tenants.status,
          assinaturaEstado: tenants.assinaturaEstado,
          dadosEliminadosEm: tenants.dadosEliminadosEm,
        })
        .from(patients)
        .innerJoin(tenants, eq(tenants.id, patients.tenantId))
        .where(eq(patients.userId, userId))
        .orderBy(asc(tenants.nomeExibicao), asc(tenants.id)),
    o.db ?? getDb(),
  );
  const todos = linhas.map((l) => ({
    tenantId: l.tenantId,
    patientId: l.patientId,
    nomeNutri: l.nomeNutri,
    tenantStatus: statusDoVinculo(l),
    pacienteStatus: l.pacienteStatus as VinculoQualquer['pacienteStatus'],
    anonimizado: l.anonimizadoEm !== null,
  }));
  if (o.todos) return todos;
  return todos
    .filter((v) => daAcessoAoPortal(v.pacienteStatus, v.anonimizado))
    .map(({ tenantId, patientId, nomeNutri, tenantStatus }) => ({ tenantId, patientId, nomeNutri, tenantStatus }));
}

/** P08-13: um vínculo com acesso ao portal e a linha inteira do consultório (requirePaciente não relê `tenants`). */
export type VinculoComConsultorio = { vinculo: Vinculo; tenant: TenantRow };

/**
 * P08-13 (S-7): os vínculos de `vinculosDaConta` (mesmo filtro e ordem), com a linha de `tenants` no mesmo join — uma ida
 * ao banco a menos por requisição do portal. A linha só serve para o consultório escolhido: quem chama devolve a lista em
 * `Vinculo`, sem os dados dos outros consultórios.
 */
export async function vinculosComConsultorio(userId: string, db: Db = getDb()): Promise<VinculoComConsultorio[]> {
  const linhas = await withConta(
    userId,
    (tx) =>
      tx
        .select({ patientId: patients.id, pacienteStatus: patients.status, anonimizadoEm: patients.anonimizadoEm, tenant: tenants })
        .from(patients)
        .innerJoin(tenants, eq(tenants.id, patients.tenantId))
        .where(eq(patients.userId, userId))
        .orderBy(asc(tenants.nomeExibicao), asc(tenants.id)),
    db,
  );
  return linhas
    .filter((l) => daAcessoAoPortal(l.pacienteStatus, l.anonimizadoEm !== null))
    .map((l) => ({
      vinculo: { tenantId: l.tenant.id, patientId: l.patientId, nomeNutri: l.tenant.nomeExibicao, tenantStatus: statusDoVinculo(l.tenant) },
      tenant: l.tenant,
    }));
}

/**
 * D3 + RN-15: com 1 vínculo entra direto; com 2+ vale o do cookie, só se ainda for vínculo (cookie velho ou forjado →
 * escolher). Consultório suspenso barra só aquele vínculo: sem nenhum ativo → `suspensa`; cookie no suspenso com outro
 * ativo → escolher (o suspenso aparece desabilitado na escolha).
 * `pedido`: o consultório do link (`?v=`, link-portal.ts) vale antes do cookie, com a mesma conferência (vínculo da conta,
 * consultório não suspenso); se não vale, é ignorado e fica a regra do cookie.
 */
export function escolherVinculo(
  vinculos: Vinculo[],
  cookie: string | undefined,
  pedido?: string,
): { tipo: 'ok'; vinculo: Vinculo } | { tipo: 'escolher' } | { tipo: 'sem_acesso' } | { tipo: 'suspensa' } {
  if (!vinculos.length) return { tipo: 'sem_acesso' };
  const ativos = vinculos.filter((v) => v.tenantStatus === 'ativa');
  if (!ativos.length) return { tipo: 'suspensa' };
  if (vinculos.length === 1) return { tipo: 'ok', vinculo: vinculos[0] };
  const escolhido = (pedido && ativos.find((v) => v.tenantId === pedido)) || ativos.find((v) => v.tenantId === cookie);
  return escolhido ? { tipo: 'ok', vinculo: escolhido } : { tipo: 'escolher' };
}
