import { eq } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import type { Pergunta } from '@/modules/pacientes/anamnese-tipos';
import { chaveDoLimite, consumirLimite } from '@/modules/agenda/limite-ip';
import { auditRead } from '@/modules/plataforma/audit';
import { lerLink, macDoLinkConfere, type LinkLido } from './link-token';
import { envioDoTitularNaTransacao, responderQuestionario, type ResultadoResposta } from './paciente';

/**
 * RN-527 / RN-528 (US-524): a resposta pelo link do e-mail, SEM login — contexto de paciente sem conta (`semConta`; este
 * arquivo está em SEM_CONTA_PERMITIDOS, o único do Plano 27). O token (`link-token.ts`) é sem estado: o uso único é a
 * situação do envio. A cada abertura e de novo na resposta, sob a trava do titular (QP-D54, molde `link-documento.ts`):
 * o MAC com o e-mail ATUAL lido no banco, o consultório `ativa`, o titular `ativo` e não anonimizado e o envio aberto
 * (`ENVIO_VISIVEL`). Indisponível → "Este questionário não está mais aberto." (nunca 500 nem 42501). Limite por IP: 30
 * aberturas ou respostas em 10 minutos. A abertura grava `auditRead` (entidade `questionario`, id do envio, ator nulo, IP).
 */
export const LIMITE_LINK = { tentativas: 30, janelaS: 600 } as const;

export type DepsLinkQuestionario = { db?: Db; agora?: Date; ip: string | null; ipDoLimite: string | null };

/**
 * O que a página do link recebe (RN-528): o nome do consultório (e o fuso dele, RN-557), a data da consulta, a abertura e as
 * perguntas do snapshot.
 * **Nunca** o nome do modelo, o nome do paciente nem resposta — a lista de chaves é conferida em `link.test.ts`.
 */
export type FormularioDoLink = { introducao: string | null; perguntas: Pergunta[]; consultaInicio: Date | null };
export type EstadoDoLink = { estado: 'aberto'; consultorio: string; fuso: string; formulario: FormularioDoLink } | { estado: 'invalido' | 'respondido' | 'fechado' | 'limite' };

const ctxDoLink = (l: LinkLido, ip: string | null): TenantContext => ({ tenantId: l.tenantId, role: 'paciente', patientId: l.patientId, semConta: true, ip });

/** 30 aberturas ou respostas por IP em 10 minutos (RN-527), contadas antes de abrir o token. */
const dentroDoLimite = (deps: DepsLinkQuestionario) =>
  consumirLimite(deps.db ?? getDb(), chaveDoLimite('questionario', deps.ipDoLimite ?? 'sem-ip'), LIMITE_LINK.tentativas, LIMITE_LINK.janelaS, deps.agora ?? new Date());

/** A página `/questionario/[token]`: o estado do link e, aberto, o formulário (com o `auditRead` da abertura). */
export async function abrirPeloLink(token: unknown, deps: DepsLinkQuestionario): Promise<EstadoDoLink> {
  if (!(await dentroDoLimite(deps))) return { estado: 'limite' };
  const l = typeof token === 'string' ? lerLink(token) : null;
  if (!l) return { estado: 'invalido' };
  return withTenant(
    ctxDoLink(l, deps.ip),
    async (tx): Promise<EstadoDoLink> => {
      const ids = { tenantId: l.tenantId, patientId: l.patientId, envioId: l.envioId };
      const { estado, envio } = await envioDoTitularNaTransacao(tx, ids, deps.agora ?? new Date(), (t) => macDoLinkConfere(l, t.email));
      if (estado !== 'aberto' || !envio) return { estado: estado === 'aberto' ? 'invalido' : estado };
      const [t] = await tx.select({ nome: tenants.nomeExibicao, fuso: tenants.fuso }).from(tenants).where(eq(tenants.id, l.tenantId));
      await auditRead(tx, { entidade: 'questionario', entidadeId: l.envioId, patientId: l.patientId });
      return {
        estado: 'aberto',
        consultorio: t?.nome ?? '',
        fuso: t?.fuso ?? 'America/Sao_Paulo',
        formulario: { introducao: envio.snapshot.introducao ?? null, perguntas: envio.snapshot.perguntas, consultaInicio: envio.consultaInicio },
      };
    },
    deps.db ?? getDb(),
  );
}

/** POST `/api/questionario/[token]`: a resposta pelo link (RN-529, canal `link`), com o MAC conferido sob a trava do titular. */
export async function responderPeloLink(token: unknown, bruto: unknown, deps: DepsLinkQuestionario): Promise<ResultadoResposta> {
  if (!(await dentroDoLimite(deps))) return { ok: false, estado: 'limite' };
  const l = typeof token === 'string' ? lerLink(token) : null;
  if (!l) return { ok: false, estado: 'invalido' };
  return responderQuestionario(ctxDoLink(l, deps.ip), l.envioId, bruto, { db: deps.db, agora: deps.agora, conferirTitular: (t) => macDoLinkConfere(l, t.email) });
}
