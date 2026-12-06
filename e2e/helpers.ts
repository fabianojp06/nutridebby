import { devices, expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { TOTP } from 'otpauth';

/**
 * SUS-125: prazo dos `expect` que esperam o servidor — a resposta de uma server action, uma gravação, a navegação depois de
 * salvar, o service worker que guarda a página. Sob carga a VPS perde de 20% a 50% da CPU para o hipervisor (SUS-97) e os
 * 5 s padrão do Playwright estouraram nesses pontos no CI. Vale só onde o servidor trabalha: o `expect.timeout` global e o
 * prazo por teste continuam os padrões, para a espera da tela não esconder lentidão.
 */
export const ESPERA_DO_SERVIDOR = 15_000;

const segredos = new Map<string, string>();

/**
 * SUS-117: o painel da nutricionista em tela de computador, no navegador do projeto. Nos specs do portal que rodam também
 * no projeto `webkit` (iPhone), o contexto herdaria o celular; o painel ali é só preparo, e o assunto é o portal. No
 * `chromium`, é o próprio dispositivo do projeto (nada muda).
 */
export function painelNoComputador(browser: Browser): BrowserContextOptions {
  const d = browser.browserType().name() === 'webkit' ? devices['Desktop Safari'] : devices['Desktop Chrome'];
  return { userAgent: d.userAgent, viewport: d.viewport, screen: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch };
}

/** `opcoes`: o contexto herda o dispositivo do projeto (celular); o painel da nutricionista pede o desktop. */
export async function entrarComo(browser: Browser, email: string, senha: string, ip: string, opcoes: BrowserContextOptions = {}): Promise<Page> {
  const ctx = await browser.newContext({ ...opcoes, extraHTTPHeaders: { 'x-forwarded-for': ip } });
  const page = await ctx.newPage();
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
  return page;
}

/** Admin da execução: no primeiro login ativa o 2FA obrigatório (US-003) e guarda o segredo. */
export async function entrarComoAdmin(browser: Browser, cred: { email: string; password: string }, ip: string): Promise<Page> {
  const page = await entrarComo(browser, cred.email, cred.password, ip);
  const segredo = segredos.get(cred.email);
  if (segredo) {
    await expect(page).toHaveURL(/\/entrar\/2fa/);
    await page.getByLabel('Código do app autenticador').fill(new TOTP({ secret: segredo }).generate());
    await page.getByRole('button', { name: 'Verificar' }).click();
  } else {
    await expect(page).toHaveURL(/\/conta\/seguranca/);
    await page.getByLabel('Confirme sua senha').fill(cred.password);
    await page.getByRole('button', { name: 'Ativar verificação em duas etapas' }).click();
    const novo = (await page.getByTestId('totp-secret').textContent())!.trim();
    segredos.set(cred.email, novo);
    await page.getByLabel('Código de 6 dígitos').fill(new TOTP({ secret: novo }).generate());
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await page.getByRole('link', { name: 'Continuar' }).click();
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Contas' })).toBeVisible();
  return page;
}

/** Código atual do 2FA do admin da execução (o segredo guardado no primeiro login de entrarComoAdmin). */
export function codigoDoAdmin(email: string): string {
  const segredo = segredos.get(email);
  if (!segredo) throw new Error('entrarComoAdmin antes de pedir o código');
  return new TOTP({ secret: segredo }).generate();
}

/**
 * P08-10: conta nova criada pelo fluxo do admin (plataforma.spec) vê o tour de boas-vindas no 1º acesso ao painel.
 * Espera o tour abrir (o `showModal` vem num `useLayoutEffect`, depois da hidratação) e fecha com Esc.
 * Não usar `isVisible({ timeout })`: o Playwright ignora o timeout e responde na hora, e o tour abriria depois.
 */
export async function fecharTourDeBoasVindas(page: Page): Promise<void> {
  const tour = page.getByRole('dialog', { name: 'Boas-vindas ao NutriDebby' });
  await expect(tour).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tour).toBeHidden();
}

/**
 * Plano 19: apaga pela tela uma linha da biblioteca que o E2E criou (lista de substituição, minha refeição) — o consultório
 * do E2E tem limite (100 listas, 200 minhas refeições) e cada execução não pode deixar a biblioteca crescer. Abre a página
 * da linha, usa o "Excluir" (com a confirmação do navegador) e espera a volta à lista.
 */
export async function excluirPelaTela(page: Page, caminho: string, volta: RegExp): Promise<void> {
  await page.goto(caminho);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Excluir', exact: true }).click();
  await expect(page).toHaveURL(volta);
}
