import { expect, test, type Page } from '@playwright/test';
import { entrarComo, ESPERA_DO_SERVIDOR } from './helpers';

// Entrega 3 (E3-08, Task 11): o pagamento de ponta a ponta contra o Asaas falso (e2e/asaas-falso.ts, com ASAAS_BASE_TESTE):
// a nutricionista gera o PIX na tela, o falso paga e manda o webhook ao app, e a tela e o painel mudam. Duas contas PRÓPRIAS
// (E2E_PAGAMENTO_* em scripts/e2e-seed.ts): pagar muda o estado, e outras specs dependem dos outros consultórios intactos.
// Em `serial`: os dois testes dividem o Asaas falso. IPs 10.9.41.21 e .22.
const TESTE = { email: 'pagamento-teste-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const SO_EXPORTAR = { email: 'pagamento-so-exportar-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const ASAAS_FALSO = `http://127.0.0.1:${process.env.ASAAS_FALSO_PORTA ?? '4598'}`;
const CPF_DE_TESTE = '52998224725'; // válido pelos dígitos verificadores, não é de ninguém

test.describe.configure({ mode: 'serial' });

/** Gera o PIX do plano padrão na tela de pagamento e espera o QR. */
async function gerarPix(page: Page) {
  await page.getByLabel('Forma de pagamento').selectOption('pix');
  await page.getByLabel('CPF ou CNPJ de quem paga').fill(CPF_DE_TESTE);
  await page.getByRole('button', { name: 'Gerar a cobrança' }).click();
  await expect(page.getByRole('img', { name: 'QR Code do PIX' })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  await expect(page.getByLabel(/copia e cola/i)).toBeVisible();
}

/** O id da cobrança mais recente no Asaas falso (o app a criou ali) e o pagamento dela, que dispara o webhook ao app. */
async function pagarNoAsaasFalso(page: Page) {
  const estado = await (await page.request.get(`${ASAAS_FALSO}/teste/estado`)).json();
  const cobranca = (estado.cobrancas as Array<{ id: string; status: string }>).filter((c) => c.status === 'PENDING').at(-1);
  expect(cobranca, 'o app criou a cobrança PIX no Asaas falso').toBeTruthy();
  const r = await page.request.get(`${ASAAS_FALSO}/teste/pagar/${encodeURIComponent(cobranca!.id)}`);
  expect(r.status()).toBe(200);
}

test('em teste: gera o PIX, o falso paga, a cobrança aparece "Paga" e a faixa do teste some do painel', async ({ browser }) => {
  const page = await entrarComo(browser, TESTE.email, TESTE.senha, '10.9.41.21');
  // No dia 25 do teste a faixa avisa
  await page.goto('/painel');
  await expect(page.getByRole('status').filter({ hasText: /do teste do NutriDeby/ })).toBeVisible();

  await page.goto('/conta/pagamento');
  await expect(page.getByRole('heading', { level: 1, name: 'Plano e cobrança' })).toBeVisible();
  await gerarPix(page);

  await pagarNoAsaasFalso(page);
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole('cell', { name: 'Paga', exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: ESPERA_DO_SERVIDOR });

  await page.goto('/painel');
  await expect(page).toHaveURL(/\/painel/);
  await expect(page.getByRole('status').filter({ hasText: /do teste do NutriDeby/ })).toHaveCount(0);
  await page.context().close();
});

test('em "só exportar": da exportação completa ao pagamento (200), e depois de pagar abre o painel', async ({ browser }) => {
  const page = await entrarComo(browser, SO_EXPORTAR.email, SO_EXPORTAR.senha, '10.9.41.22');
  const exportacao = await page.goto('/conta/exportacao-completa');
  expect(exportacao?.status()).toBe(200);
  await expect(page).toHaveURL(/\/conta\/exportacao-completa$/);

  const r = await page.goto('/conta/pagamento');
  expect(r?.status()).toBe(200);
  expect(r?.request().redirectedFrom()).toBeNull();
  await expect(page).toHaveURL(/\/conta\/pagamento$/);
  await gerarPix(page);

  await pagarNoAsaasFalso(page);
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole('cell', { name: 'Paga', exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: ESPERA_DO_SERVIDOR });

  await page.goto('/painel');
  await expect(page).toHaveURL(/\/painel/);
  await expect(page).not.toHaveURL(/exportacao-completa/);
  await page.context().close();
});
