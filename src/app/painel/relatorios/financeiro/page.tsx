import { requireEquipe } from '@/lib/tenant-session';
import { telaDosRelatorios } from '../tela';

export const dynamic = 'force-dynamic';

/** Plano 26 (US-484): Relatórios › Financeiro. T11b (RN-480): a nutricionista e, nas seções que ela vê, a recepção. */
export default async function RelatoriosFinanceiro({ searchParams }: PageProps<'/painel/relatorios/financeiro'>) {
  const sessao = await requireEquipe('/painel/relatorios/financeiro', { secao: 'financeiro' });
  return telaDosRelatorios('financeiro', sessao, await searchParams);
}
