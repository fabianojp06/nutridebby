import { requireEquipe } from '@/lib/tenant-session';
import { telaDosRelatorios } from '../tela';

export const dynamic = 'force-dynamic';

/** Plano 26 (US-482): Relatórios › Planos alimentares. Só da nutricionista (RN-480, RE-D36): a recepção cai em "Sem permissão". */
export default async function RelatoriosPlanos({ searchParams }: PageProps<'/painel/relatorios/planos'>) {
  const sessao = await requireEquipe('/painel/relatorios/planos', { secao: 'planos' });
  return telaDosRelatorios('planos', sessao, await searchParams);
}
