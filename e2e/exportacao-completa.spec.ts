import { expect, test } from '@playwright/test';
import { entrarComo, ESPERA_DO_SERVIDOR } from './helpers';

// Planos e Cobrança (E2-06): a nutricionista de um consultório em "só exportar" (conta PRÓPRIA, E2E_SO_EXPORTAR em
// scripts/e2e-seed.ts) abre a exportação completa sem redirect e qualquer tela do painel a leva para lá. IP 10.9.41.11.
const NUTRI = { email: 'so-exportar-e2e@nutridebby.test', senha: 'Nutri2026segura' };

test('em "só exportar": /conta/exportacao-completa abre (200, sem redirect) e /painel/pacientes leva a ela', async ({ browser }) => {
  const page = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.41.11');
  const r = await page.goto('/conta/exportacao-completa');
  expect(r?.status()).toBe(200);
  expect(r?.request().redirectedFrom()).toBeNull();
  await expect(page).toHaveURL(/\/conta\/exportacao-completa$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Exportação completa do consultório' })).toBeVisible();
  await expect(page.getByText(/O acesso ao NutriDeby está limitado à exportação dos dados até \d{2}\/\d{2}\/\d{4}\./)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Voltar ao painel' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Gerar a exportação completa' })).toBeVisible();

  await page.goto('/painel/pacientes');
  await expect(page).toHaveURL(/\/conta\/exportacao-completa$/, { timeout: ESPERA_DO_SERVIDOR });
  await page.context().close();
});
