import { expect, type Page } from '@playwright/test';

/**
 * Plano 27, Tarefa 8 (US-528): a meta pelo caminho real — "Nova meta" (o details da seção Metas da aba Plano alimentar),
 * preenchida à mão (título, categoria; o início já vem com hoje) e "Adicionar meta". Paciente novo por execução (QP-D61):
 * o limite de 8 e o registro de hoje quebrariam uma segunda execução com paciente fixo. Devolve o id da meta.
 */
export async function darMetaPeloPainel(nutri: Page, prontuario: string, titulo: string): Promise<string> {
  await nutri.goto(`${prontuario}/plano-alimentar#nova-meta`);
  await expect(nutri.locator('#nova-meta')).toBeFocused();
  await nutri.getByLabel('Meta', { exact: true }).fill(titulo);
  await nutri.getByLabel('Categoria').selectOption({ label: 'Água' });
  await nutri.getByRole('button', { name: 'Adicionar meta' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Meta adicionada.' })).toBeVisible();
  const href = await nutri.getByRole('link', { name: 'Ver registro' }).first().getAttribute('href');
  const id = /\/plano-alimentar\/metas\/([0-9a-f-]{36})$/.exec(href ?? '');
  expect(id, `link "Ver registro" da meta: ${href}`).not.toBeNull();
  return id![1];
}
