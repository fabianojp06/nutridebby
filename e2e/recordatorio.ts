import { expect, type Page } from '@playwright/test';

/**
 * Plano 27, Tarefa 9b (US-526): o recordatório 24 h pelo caminho real — "Novo recordatório", dois alimentos da TACO pela busca
 * e um "Item sem cadastro", "Salvar recordatório". Paciente novo por execução (QP-D61). Devolve o id do recordatório.
 */
const UUID = '[0-9a-f-]{36}';

/** Escolhe o primeiro resultado da busca "Incluir alimento em {refeição}" para o termo. */
export async function incluirAlimento(page: Page, refeicao: string, termo: string): Promise<void> {
  const busca = page.getByRole('combobox', { name: `Incluir alimento em ${refeicao}` });
  await busca.fill(termo);
  const opcao = page.getByRole('listbox', { name: 'Resultados' }).getByRole('option').first();
  await expect(opcao).toBeVisible();
  await opcao.getByRole('button').click();
}

export async function recordatorioPeloPainel(nutri: Page, prontuario: string): Promise<string> {
  await nutri.goto(`${prontuario}/anamnese/recordatorios/novo`);
  await nutri.waitForLoadState('networkidle'); // hidratado: o editor é controlado
  await incluirAlimento(nutri, 'Café da manhã', 'pão');
  await incluirAlimento(nutri, 'Café da manhã', 'café');
  await nutri.getByRole('button', { name: 'Item sem cadastro' }).click();
  await nutri.getByLabel('Descrição do item').fill('Bolo da vizinha, 1 fatia');
  await nutri.getByRole('button', { name: 'Salvar recordatório' }).click();
  await expect(nutri).toHaveURL(new RegExp(`${prontuario}/anamnese/recordatorios/${UUID}\\?ok=salvo$`));
  await expect(nutri.getByRole('status').filter({ hasText: 'Recordatório salvo.' })).toBeVisible();
  return /\/recordatorios\/([0-9a-f-]{36})/.exec(new URL(nutri.url()).pathname)![1];
}
