'use server';

import { redirect } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { EXPORTACAO_COMPLETA_PATH } from '@/modules/assinatura/acesso';
import { ExportacaoIndisponivelError, pedirExportacaoCompleta } from '@/modules/assinatura/exportacao-completa';

/**
 * E2-06: "Gerar a exportação completa". Tudo conferido de novo no servidor: a sessão `nutri` (com o DPA pendente, como a
 * página) e o acesso do consultório (`pedirExportacaoCompleta` recusa o fechado). Depois, a própria página, com o pendente.
 */
export async function gerarExportacaoCompletaAction(): Promise<void> {
  const { ctx } = await requireNutri(EXPORTACAO_COMPLETA_PATH, { permitirDpaPendente: true });
  try {
    await pedirExportacaoCompleta(ctx);
  } catch (err) {
    if (err instanceof ExportacaoIndisponivelError) redirect(`${EXPORTACAO_COMPLETA_PATH}?erro=indisponivel`);
    throw err;
  }
  redirect(EXPORTACAO_COMPLETA_PATH);
}
