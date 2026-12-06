import { requireEquipe } from '@/lib/tenant-session';
import { telaDosRelatorios } from '../tela';

export const dynamic = 'force-dynamic';

/** Plano 26 (US-481): Relatórios › Atendimentos. Só da nutricionista (RN-480, RE-D36): a recepção cai em "Sem permissão". */
export default async function RelatoriosAtendimentos({ searchParams }: PageProps<'/painel/relatorios/atendimentos'>) {
  const sessao = await requireEquipe('/painel/relatorios/atendimentos', { secao: 'atendimentos' });
  return telaDosRelatorios('atendimentos', sessao, await searchParams);
}
