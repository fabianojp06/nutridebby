/**
 * Planos e Cobrança, Entrega 2 (E2-04; Decisão 6): o resumo diário aos admins, às 08:30 de Brasília, 30 minutos depois do motor.
 *
 * - Montado do que o motor GRAVOU no dia (`assinatura_historico`: mudou, segurada, falhou) e das contas `encerrada` com o
 *   inventário já avisado; nunca da memória do motor. Por isso a nova tentativa depois de uma falha sai com as mudanças do dia.
 * - Idempotente: `assinatura_resumos (dia)` é marcado na MESMA transação dos e-mails (`on conflict do nothing returning`);
 *   se um enfileiramento falha, a marca volta atrás junto. Duas execuções no mesmo dia: a segunda não manda nada.
 * - Sem a cobrança ligada, não envia (a entrega entra adormecida). Só o nome do consultório e o estado: nenhum dado de paciente.
 *
 * Regra 1 do CLAUDE.md: lê `tenants` e `user` (fora da RLS) e, uma conta por vez, `assinatura_historico` no contexto `worker`
 * do próprio consultório. `assinatura_resumos` não tem tenant_id; o gatilho dela só pede o papel `worker`.
 */
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Db, Tx } from '@/db/client';
import { assinaturaHistorico, assinaturaResumos, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { enqueueEmail } from '@/email/queue';
import type { EmailMessage } from '@/email/types';
import { getWorkerEnv } from '@/env';
import { urlDoApp } from '@/lib/url-do-app';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import { lerConfigDaCobranca } from '@/modules/plataforma/cobranca';
import { emailsDosAdmins } from '@/modules/plataforma/monitoramento';
import { bloqueioLiberado, FUSO_DA_COBRANCA } from './maquina';

type Resumo = Extract<EmailMessage, { tipo: 'resumo_assinaturas' }>;
type Enfileirar = (msg: EmailMessage, tx: Tx) => Promise<unknown>;

/** Contexto `worker` sem consultório real: só para gravar em tabela sem tenant_id (`assinatura_resumos`). */
const SEM_CONSULTORIO = '00000000-0000-0000-0000-000000000000';

async function montar(db: Db, hoje: string): Promise<Omit<Resumo, 'tipo' | 'para' | 'data' | 'modo' | 'painelUrl'>> {
  const contas = await db.select({ id: tenants.id, nome: tenants.nomeExibicao }).from(tenants).where(isNull(tenants.dadosEliminadosEm)).orderBy(tenants.nomeExibicao, tenants.id);
  // E3: `pagaram` e `falhasDaCobranca` nascem vazias na Task 4 (o e-mail some com as seções); a Task 10 as preenche
  const r: Omit<Resumo, 'tipo' | 'para' | 'data' | 'modo' | 'painelUrl'> = { mudaram: [], seguradas: [], aguardandoEliminacao: [], falhas: [], pagaram: [], falhasDaCobranca: [] };
  for (const c of contas) {
    const linhas = await withTenant(
      { tenantId: c.id, role: 'worker' },
      (tx) => tx.select({ tipo: assinaturaHistorico.tipo, de: assinaturaHistorico.de, para: assinaturaHistorico.para }).from(assinaturaHistorico).where(and(eq(assinaturaHistorico.tenantId, c.id), eq(assinaturaHistorico.dia, hoje))),
      db,
    );
    for (const l of linhas) {
      if (l.tipo === 'mudou' && l.de && l.para) r.mudaram.push({ nome: c.nome, de: l.de as EstadoAssinatura, para: l.para as EstadoAssinatura });
      else if (l.tipo === 'segurada' && l.para) r.seguradas.push({ nome: c.nome, para: l.para as EstadoAssinatura });
      else if (l.tipo === 'falhou') r.falhas.push({ nome: c.nome });
    }
  }
  const encerradas = await db
    .select({ nome: tenants.nomeExibicao })
    .from(tenants)
    .where(and(eq(tenants.assinaturaEstado, 'encerrada'), isNotNull(tenants.eliminacaoAvisadaEm), isNull(tenants.dadosEliminadosEm)))
    .orderBy(tenants.nomeExibicao, tenants.id);
  r.aguardandoEliminacao = encerradas.map((e) => ({ nome: e.nome }));
  return r;
}

/** Devolve quantos admins receberam (0 = cobrança desligada, resumo do dia já enviado ou nenhum admin). */
export async function enviarResumo(db: Db, agora: Date, deps: { enfileirar?: Enfileirar; appUrl?: string } = {}): Promise<number> {
  const config = await lerConfigDaCobranca(db);
  if (!config.ligadaEm) return 0;
  const hoje = hojeNoFuso(FUSO_DA_COBRANCA, agora);
  // Barato: o dia já marcado não monta nada
  const [ja] = await db.select({ dia: assinaturaResumos.dia }).from(assinaturaResumos).where(eq(assinaturaResumos.dia, hoje));
  if (ja) return 0;

  const listas = await montar(db, hoje);
  const modo = bloqueioLiberado(config, agora) ? 'bloqueio' : 'so_avisa';
  const painelUrl = urlDoApp(deps.appUrl ?? getWorkerEnv().APP_URL, '/admin');
  const enfileirar: Enfileirar = deps.enfileirar ?? ((msg, tx) => enqueueEmail(msg, { tx }));

  return withTenant(
    { tenantId: SEM_CONSULTORIO, role: 'worker' },
    async (tx) => {
      const marcado = await tx.insert(assinaturaResumos).values({ dia: hoje }).onConflictDoNothing().returning({ dia: assinaturaResumos.dia });
      if (!marcado.length) return 0;
      const admins = await emailsDosAdmins(tx);
      for (const para of admins) await enfileirar({ tipo: 'resumo_assinaturas', para, data: formatarData(hoje), modo, ...listas, painelUrl }, tx);
      return admins.length;
    },
    db,
  );
}
