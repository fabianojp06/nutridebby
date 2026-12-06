import { requireEquipe } from '@/lib/tenant-session';
import { telaDosRelatorios } from '../tela';

export const dynamic = 'force-dynamic';

/** Plano 26 (US-483): Relatórios › Agenda. T11b (RN-480): a nutricionista e, nas seções que ela vê, a recepção. */
export default async function RelatoriosAgenda({ searchParams }: PageProps<'/painel/relatorios/agenda'>) {
  const sessao = await requireEquipe('/painel/relatorios/agenda', { secao: 'agenda' });
  return telaDosRelatorios('agenda', sessao, await searchParams);
}
