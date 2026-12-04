import { expect, test } from '@playwright/test';
import { entrarComo } from './helpers';

const NUTRI = { email: 'nutri-e2e@nutridebby.test', senha: 'Nutri2026segura' };

// Plano 28 (T3, US-571, US-572, RN-594, RN-595): o campo "Buscar" do cabeçalho. IP deste spec: 10.9.28.60.
test('Buscar: Ctrl+K foca o campo, achar uma tela, Esc fecha a lista, e Enter abre a página de resultados', async ({ browser }) => {
  const page = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.28.60', { viewport: { width: 1280, height: 900 } });
  await expect(page).toHaveURL(/\/painel$/);
  const campo = page.getByRole('combobox', { name: 'Buscar' });
  await page.keyboard.press('Control+k');
  await expect(campo).toBeFocused();
  await expect(campo).toHaveAttribute('aria-expanded', 'false');

  await campo.fill('agen');
  const lista = page.getByRole('listbox', { name: 'Buscar' });
  await expect(lista.getByRole('option', { name: /Agenda/ }).first()).toBeVisible();
  await expect(campo).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-busca-status]').filter({ hasText: /resultados?$/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(campo).toHaveAttribute('aria-expanded', 'false');
  await expect(campo).toHaveValue('agen'); // a lista fecha e o texto fica

  await campo.press('Enter'); // sem opção ativa: o formulário GET abre a página
  await expect(page).toHaveURL(/\/painel\/busca\?q=agen$/);
  await expect(page).toHaveTitle(/^Buscar/);
  await expect(page.getByRole('heading', { level: 1, name: 'Resultados para “agen”' })).toBeVisible();

  // termo curto: nada é pesquisado
  await page.goto('/painel/busca?q=a');
  await expect(page.getByText('Digite pelo menos 2 letras.')).toBeVisible();
});

test('Buscar: setas e Enter levam à tela escolhida; termo sem resultado diz "Nada encontrado"', async ({ browser }) => {
  const page = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.28.60', { viewport: { width: 1280, height: 900 } });
  const campo = page.getByRole('combobox', { name: 'Buscar' });
  await campo.fill('tarefas');
  await expect(page.getByRole('option', { name: /Tarefas/ }).first()).toBeVisible();
  await campo.press('ArrowDown');
  await expect(campo).toHaveAttribute('aria-activedescendant', /busca-opcao-0/);
  await campo.press('Enter');
  await expect(page).toHaveURL(/\/painel\/tarefas/);
  await campo.fill('zzzqqq');
  await expect(page.locator('[data-busca-status]').filter({ hasText: 'Nada encontrado para “zzzqqq”.' })).toBeVisible();
});

test('Buscar no celular (< 768 px): o link "Buscar" abre o campo em largura total e Esc devolve o foco ao link', async ({ browser }) => {
  const page = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.28.60', { viewport: { width: 390, height: 800 } });
  const link = page.getByRole('link', { name: 'Buscar' });
  await link.click();
  const campo = page.getByRole('combobox', { name: 'Buscar' });
  await expect(campo).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(link).toBeFocused();
});
