import { requireEquipe } from '@/lib/tenant-session';
import { telaDosRelatorios } from './tela';

export const dynamic = 'force-dynamic';

/** Plano 26 (US-480): Relatórios › Pacientes. T11b (RN-480): a nutricionista e, nas seções que ela vê, a recepção. */
export default async function RelatoriosPacientes({ searchParams }: PageProps<'/painel/relatorios'>) {
  const sessao = await requireEquipe('/painel/relatorios', { secao: 'pacientes' });
  return telaDosRelatorios('pacientes', sessao, await searchParams);
}
