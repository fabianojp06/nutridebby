import { requireNutri } from '@/lib/tenant-session';
import { ROTA_DO_RELATORIO } from '@/modules/nps/constantes';
import { telaDosRelatorios } from '../tela';

export const dynamic = 'force-dynamic';

/**
 * PD-135 (RN-NPS-10 a RN-NPS-12): Relatórios › Satisfação (NPS). Só da nutricionista: `requireNutri` (fora de
 * ROTAS_DA_RECEPCAO — a recepção nem chega aqui; a seção também fica fora de `secoesPermitidas` dela e a RLS nega a tabela).
 * A leitura (`relatorioNps`) grava um `auditRead` por visualização da lista (o motivo é texto livre do paciente).
 */
export default async function RelatoriosNps({ searchParams }: PageProps<'/painel/relatorios/nps'>) {
  const { ctx, tenant } = await requireNutri(ROTA_DO_RELATORIO);
  return telaDosRelatorios('nps', { ctx, tenant, papel: 'nutri', financeiro: true }, await searchParams);
}
