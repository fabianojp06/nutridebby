import { devices, expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';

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

/** E-mail e senha na tela de login, num contexto novo; para aí (o desafio do 2FA, se houver, fica com quem chamou). */
async function pelaSenha(browser: Browser, email: string, senha: string, ip: string, opcoes: BrowserContextOptions = {}): Promise<Page> {
  const ctx = await browser.newContext({ ...opcoes, extraHTTPHeaders: { 'x-forwarded-for': ip } });
  const page = await ctx.newPage();
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
  return page;
}

/**
 * Segurança (16/12/2026): o 2FA é obrigatório para a nutricionista, como para o admin e a recepção. Toda conta `nutri` e
 * `recepcao` da semente tem este segredo fictício (o texto puro que o Better Auth guarda; a chave do HMAC em UTF-8).
 */
const TOTP_DA_SEMENTE = new TOTP({ secret: Secret.fromUTF8('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'), digits: 6, period: 30 });

/** Código atual do 2FA das contas da semente (nutricionistas e recepções). */
export const codigoDaSemente = (): string => TOTP_DA_SEMENTE.generate();

/** Na tela do desafio do 2FA (depois da senha), digita o código das contas da semente. */
export async function passarPeloDesafio(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/entrar\/2fa/);
  await page.getByLabel('Código do app autenticador').fill(codigoDaSemente());
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(page).not.toHaveURL(/\/entrar\/2fa/, { timeout: ESPERA_DO_SERVIDOR });
}

/**
 * `opcoes`: o contexto herda o dispositivo do projeto (celular); o painel da nutricionista pede o desktop. Conta da
 * semente com 2FA (nutricionista, recepção) passa pelo desafio aqui; o admin da execução tem o próprio segredo
 * (entrarComoAdmin, que não passa por aqui) e a senha errada fica na tela de login, com o alerta.
 */
export async function entrarComo(browser: Browser, email: string, senha: string, ip: string, opcoes: BrowserContextOptions = {}): Promise<Page> {
  const page = await pelaSenha(browser, email, senha, ip, opcoes);
  await Promise.race([
    page.waitForURL((u) => u.pathname !== '/entrar', { timeout: ESPERA_DO_SERVIDOR }),
    page.locator('p[role="alert"]').waitFor({ timeout: ESPERA_DO_SERVIDOR }),
  ]).catch(() => {});
  if (new URL(page.url()).pathname === '/entrar/2fa') await passarPeloDesafio(page);
  return page;
}

/** Admin da execução: no primeiro login ativa o 2FA obrigatório (US-003) e guarda o segredo. */
export async function entrarComoAdmin(browser: Browser, cred: { email: string; password: string }, ip: string): Promise<Page> {
  const page = await pelaSenha(browser, cred.email, cred.password, ip);
  const segredo = segredos.get(cred.email);
  if (segredo) {
    await expect(page).toHaveURL(/\/entrar\/2fa/);
    await page.getByLabel('Código do app autenticador').fill(new TOTP({ secret: segredo }).generate());
    await page.getByRole('button', { name: 'Verificar' }).click();
  } else {
    segredos.set(cred.email, await ativar2faPelaTela(page, cred.password));
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Contas' })).toBeVisible();
  return page;
}

/**
 * Na tela de segurança obrigatória (`/conta/seguranca`, o primeiro acesso de conta sem 2FA): ativa o 2FA, confirma com o
 * código e segue por "Continuar". Devolve o segredo (base32) para os próximos logins.
 */
export async function ativar2faPelaTela(page: Page, senha: string): Promise<string> {
  await expect(page).toHaveURL(/\/conta\/seguranca/);
  await page.getByLabel('Confirme sua senha').fill(senha);
  await page.getByRole('button', { name: 'Ativar verificação em duas etapas' }).click();
  const novo = (await page.getByTestId('totp-secret').textContent())!.trim();
  await page.getByLabel('Código de 6 dígitos').fill(new TOTP({ secret: novo }).generate());
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page.getByRole('link', { name: 'Continuar' }).click();
  return novo;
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
