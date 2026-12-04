import { getDb, type Db } from '@/db/client';
import type { TenantRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { situacaoDoWhatsappNaTransacao, type SituacaoWhatsapp } from '@/modules/notificacoes/whatsapp/conexao';
import { situacaoDaCotaNaTransacao, type SituacaoCota } from '@/modules/notificacoes/whatsapp/cota';
import { lerCartoesDoInicio } from '@/modules/inicio/cartoes';
import { garantirLocaisIniciais } from './locais';
import type { ResumoDoDia } from './inicio-dia';
import type { Novidades } from './presenca';

export { resumoDoDia, resumoDoDiaNaTransacao, type ResumoDoDia } from './inicio-dia';

export const MSG_INICIO = {
  semConsultaHoje: 'Nenhuma consulta hoje.',
  semProximaHoje: 'Nenhuma consulta pela frente hoje.',
} as const;

/** Os títulos das listas de "O que o paciente fez na agenda" (o Início da nutricionista e o da recepção, Plano 26). */
export const TITULOS_DAS_NOVIDADES = {
  pedidosRemarcacao: 'Pedidos de remarcação',
  marcadasPeloPaciente: 'Marcadas pelo paciente (últimos 7 dias)',
  canceladasPeloPaciente: 'Canceladas pelo paciente (últimos 7 dias)',
} as const satisfies Record<keyof Novidades, string>;

/**
 * Plano 26 (RN-514): textos do Início da recepção sem fonte na spec (§6.2). RASCUNHO: vão à tabela de textos do Plano 26 na
 * T12. Os `aria-label` contêm o texto visível (WCAG 2.5.3).
 */
export const MSG_INICIO_RECEPCAO = {
  semPresenca: 'Nenhuma consulta sem registro de presença.',
  semNovidades: 'Nada de novo na agenda nos últimos 7 dias.',
  verAgenda: 'Ver a agenda',
  verAgendaRotulo: 'Ver a agenda de hoje',
  verPendencias: 'Ver todas as pendências',
  responder: 'Responder',
  responderRotulo: 'Responder solicitações',
} as const;

/** Cartão "Próxima consulta" vazio: se já houve consulta hoje (todas passaram), "Nenhuma consulta hoje." seria falso. */
export const textoSemProxima = (hoje: ResumoDoDia['hoje']): string => (hoje.total > 0 ? MSG_INICIO.semProximaHoje : MSG_INICIO.semConsultaHoje);

export type Inicio = {
  whatsapp: SituacaoWhatsapp;
  /** RN-09: só com o WhatsApp ligado. */
  cota: SituacaoCota | null;
  /** Plano 28 (T1): os cartões que aparecem, na ordem do registro (`CARTOES_DO_INICIO`); cada `dados` é o do cartão dele. */
  cartoes: { id: string; dados: unknown }[];
};

/**
 * Tudo o que o Início do painel lê, numa transação só (achado 3 do /code-review do PR #12): cada leitura em paralelo
 * abria uma transação, e o Início de duas nutricionistas ao mesmo tempo ocupava o pool de 10 conexões. Em sequência,
 * uma conexão por abertura do Início. Só sessão de nutricionista (os diários, como o soNutri). Plano 28 (T1): os avisos
 * (WhatsApp e cota) ficam aqui; os cartões vêm do registro `CARTOES_DO_INICIO` (`src/modules/inicio/cartoes.ts`).
 */
export async function lerInicio(
  ctx: TenantContext,
  tenant: Pick<TenantRow, 'id' | 'enderecoConsultorio' | 'fuso' | 'goLiveEm' | 'taxaFaltasBase' | 'waCotaMensal' | 'documentosLiberados' | 'antecedenciaMinH'>,
  agora: Date,
  o: { whatsappLigado: boolean },
  db: Db = getDb(),
): Promise<Inicio> {
  if (ctx.role !== 'nutri') throw new Error('o Início do painel é só da sessão da nutricionista');
  return withTenant(
    ctx,
    async (tx) => {
      await garantirLocaisIniciais(tx, tenant); // Plano 23 (AG-D45): o consultório criado depois da migration ganha o "Consultório"
      const whatsapp = await situacaoDoWhatsappNaTransacao(tx, o.whatsappLigado);
      return {
        whatsapp,
        cota: whatsapp.ligado ? await situacaoDaCotaNaTransacao(tx, tenant, agora) : null,
        cartoes: await lerCartoesDoInicio(tx, { ctx, tenant, agora, ligados: { documentos: tenant.documentosLiberados } }),
      };
    },
    db,
  );
}
