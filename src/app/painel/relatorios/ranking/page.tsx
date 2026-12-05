import { requireEquipe } from '@/lib/tenant-session';
import { telaDosRelatorios } from '../tela';

export const dynamic = 'force-dynamic';

/** Plano 26 (US-485): Relatórios › Ranking. Só da nutricionista (RN-480, RE-D36): a recepção cai em "Sem permissão". */
export default async function RelatoriosRanking({ searchParams }: PageProps<'/painel/relatorios/ranking'>) {
  const sessao = await requireEquipe('/painel/relatorios/ranking', { secao: 'ranking' });
  return telaDosRelatorios('ranking', sessao, await searchParams);
}
