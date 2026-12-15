import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { corDaFaixa } from '@/lib/tema/marca-tema';
import { emitirReceita, entrarComoDocs } from './documentos';
import { entrarComo, ESPERA_DO_SERVIDOR, painelNoComputador } from './helpers';
import { esperarEmail, primeiroLink } from './mailpit';
import { criarPacientePeloFormulario } from './pacientes-form';
import { avaliar, entradasDoPlano, marcarParaPaciente, mostrarPercGordura, pacienteNoPortal, publicarPlanoSimples } from './portal';

const NUTRI = { email: 'nutri-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const MULTI = { email: 'multi-e2e@nutridebby.test', senha: 'Multi2026segura' }; // scripts/e2e-seed.ts: 3 consultórios
test.describe.configure({ mode: 'serial' });
let nutri: Page;

// SUS-125: os testes do plano guardado no aparelho (offline, sessão vencida e acesso que acaba) estouraram os 30 s por teste
// e os 5 s do `expect.poll` na medição do SUS-97 (steal de 37% a 50%). Não é a sessão curta: o SESSAO_TESTE_MS do
// playwright.config.ts só vale para a sessão da equipe com o cookie nd_sessao_teste (src/lib/sessao-prazos.ts, só no
// sessao-equipe.spec); a do paciente e a da nutricionista daqui são as de 30 dias e 30 min, e a "sessão vencida" do teste
// é o clearCookies. O que demora é o servidor: cadastrar e publicar o plano antes, e o service worker buscar e guardar a
// página. Por isso: prazo de 90 s só nesses três testes e a espera pelo cache com ESPERA_DO_SERVIDOR (a condição, por
// polling, nunca um tempo fixo).
const PRAZO_DO_PLANO_GUARDADO = 90_000;
const noCache = { timeout: ESPERA_DO_SERVIDOR };

test.beforeAll(async ({ browser }) => {
  test.setTimeout(90_000); // login sob steal da VPS no WebKit estourou os 30 s do hook (PR #111)
  // O limite de login é por IP: cada spec usa o seu bloco (R6: portal.spec = 10.9.10.x — nutri em 10.9.10.1 e cada
  // pacienteNoPortal com um IP só seu, de 10.9.10.2 a 10.9.10.20)
  nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.10.1', painelNoComputador(browser));
  await expect(nutri).toHaveURL(/\/painel$/, { timeout: ESPERA_DO_SERVIDOR });
});
test.afterAll(async () => {
  await nutri?.context().close();
});

test('portal: o paciente entra no consultório, vê a navegação; arquivado perde o acesso e desarquivado volta (RN-08)', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.2');
  await expect(p.page.getByText('Acompanhamento com Consultório E2E')).toBeVisible();
  await expect(p.page.getByRole('navigation', { name: 'Seções' }).getByRole('link', { name: 'Hoje' })).toHaveAttribute('aria-current', 'page');
  await nutri.goto(`${p.prontuario}/privacidade`);
  nutri.once('dialog', (d) => d.accept()); // ConfirmarBotao usa window.confirm
  await nutri.getByRole('button', { name: 'Arquivar paciente' }).click();
  await expect(nutri.getByRole('button', { name: 'Desarquivar paciente' })).toBeVisible();
  await p.page.goto('/p/inicio');
  await expect(p.page).toHaveURL(/\/p\/sem-acesso$/);
  await expect(p.page.getByRole('status')).toHaveText('Seu acesso ao portal não está ativo. Fale com sua nutricionista.');
  await nutri.getByRole('button', { name: 'Desarquivar paciente' }).click();
  await expect(nutri.getByRole('button', { name: 'Arquivar paciente', exact: true })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  await p.page.goto('/p/inicio');
  await expect(p.page.getByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)(, |$)/ })).toBeVisible();
  await p.page.context().close();
});

test('aparelho com outro papel: a tela diz qual conta está conectada e oferece "Sair" — portal, admin e painel (P09-03)', async ({ browser }) => {
  const aviso = (page: Page) => page.getByRole('status').filter({ hasText: 'Este aparelho está conectado como' });
  await nutri.goto('/p/inicio');
  await expect(nutri).toHaveURL(/\/conta\/outro-papel\?esperado=paciente$/);
  await expect(aviso(nutri)).toHaveText('Este aparelho está conectado como nutricionista. Saia e entre com a conta de paciente.');
  await expect(nutri.getByRole('button', { name: 'Sair' })).toBeVisible();
  await expect(nutri.getByRole('link', { name: 'Ir para o painel' })).toHaveAttribute('href', '/painel');
  expect((await new AxeBuilder({ page: nutri }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.map((v) => v.id)).toEqual([]);
  await nutri.goto('/admin');
  await expect(aviso(nutri)).toHaveText('Este aparelho está conectado como nutricionista. Saia e entre com a conta de administrador.');
  // IP 10.9.17.1 (bloco do Plano 09)
  const p = await pacienteNoPortal(browser, nutri, '10.9.17.1');
  await p.page.goto('/painel/pacientes');
  await expect(p.page).toHaveURL(/\/conta\/outro-papel\?esperado=nutri$/);
  await expect(aviso(p.page)).toHaveText('Este aparelho está conectado como paciente. Saia e entre com a conta de nutricionista.');
  await expect(p.page.getByText(p.email)).toHaveCount(0); // Review Focus 4: nada da conta na tela
  await expect(p.page.getByText(p.nome)).toHaveCount(0);
  await p.page.context().close();
});

test('Meu plano: sem plano → "Sua nutricionista ainda está preparando seu plano"; publicado → refeições e PDF (US-041)', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.3');
  await p.page.goto('/p/plano');
  await expect(p.page.getByRole('status').filter({ hasText: 'Sua nutricionista' })).toHaveText('Sua nutricionista ainda está preparando seu plano');
  await publicarPlanoSimples(nutri, p.prontuario); // e2e/portal.ts
  await p.page.reload();
  await expect(p.page.getByRole('heading', { name: /Almoço · 12:00/ })).toBeVisible();
  // Plano 16: o item em colunas (nome à esquerda, quantidade à direita), dentro da sanfona; o Almoço é a única refeição com
  // horário, logo sempre a "próxima" e já aberta (clicar no título fecharia a sanfona)
  await expect(p.page.getByText('Chuchu, cozido', { exact: true })).toBeVisible();
  await expect(p.page.getByText('100 g', { exact: true })).toBeVisible();
  await expect(p.page.getByRole('link', { name: 'Baixar PDF' })).toBeVisible();
  await p.page.context().close();
});

/**
 * Abre /p/plano e espera o fim da navegação. No WebKit, logo depois de um registro do "Comi assim" (ou do service worker
 * assumindo a página), o `goto` pode ser "interrupted by another navigation to the same URL" (noturna de 09/12, na repetição
 * do teste de "Comi assim"): é corrida entre a navegação do teste e a da página, não falha do app. Repete a navegação até
 * a página ficar no plano; a asserção do teste vem depois e continua a mesma.
 */
async function abrirPlano(page: Page) {
  await expect(async () => {
    await page.goto('/p/plano');
    await expect(page).toHaveURL(/\/p\/plano$/, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

// Revisão da T11 do Plano 16: no Chrome o botão ganha o foco no pointerdown, e o "Desfazer" pegava o foco (e pausava o prazo)
// em todo toque — o registro não saía. IP 10.9.26.40 (bloco do Plano 16, livre depois dos da T16).
test('"Comi assim" (US-192, RN-198, WCAG 2.2.1): no toque o prazo de 10 s corre sozinho; pelo teclado o foco vai ao "Desfazer" e pausa; a página escondida envia', async ({ browser }) => {
  test.setTimeout(120_000);
  const p = await pacienteNoPortal(browser, nutri, '10.9.26.40', undefined, { hasTouch: true, isMobile: true, viewport: { width: 412, height: 839 } });
  await publicarPlanoSimples(nutri, p.prontuario);
  const posts: number[] = [];
  p.page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/p/diario') posts.push(Date.now());
  });
  const comiAssim = p.page.getByRole('button', { name: 'Comi assim' });
  const desfazer = p.page.getByRole('button', { name: 'Desfazer' });
  const registrado = p.page.getByRole('status').filter({ hasText: 'Registrado no diário.' });

  // 1. Toque: o foco não vai ao "Desfazer" e o POST sai em cerca de 10 s, sem outra interação
  await abrirPlano(p.page);
  const tocouEm = Date.now();
  await comiAssim.tap();
  await expect(registrado).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  await expect(desfazer).toBeVisible();
  await expect(desfazer).not.toBeFocused();
  await expect.poll(() => posts.length, { timeout: 25_000 }).toBe(1);
  expect(posts[0] - tocouEm).toBeGreaterThanOrEqual(9_000);
  await expect(desfazer).toHaveCount(0);
  await expect(registrado).toBeVisible();

  // 2. Teclado (Enter): o foco vai ao "Desfazer", o prazo pausa (nada sai em 12 s) e "Desfazer" devolve o foco ao botão
  await abrirPlano(p.page);
  await comiAssim.focus();
  await p.page.keyboard.press('Enter');
  await expect(desfazer).toBeFocused();
  await p.page.waitForTimeout(12_000); // passa dos 10 s do prazo: com o foco no "Desfazer", o prazo está pausado
  expect(posts).toHaveLength(1);
  await p.page.keyboard.press('Enter');
  await expect(p.page.getByRole('status').filter({ hasText: 'Registro desfeito.' })).toBeVisible();
  await expect(comiAssim).toBeFocused();
  expect(posts).toHaveLength(1);

  // 3. A página escondida (tela inicial, outro app: só visibilitychange, sem pagehide) envia na hora o que está pendente
  await abrirPlano(p.page);
  await comiAssim.tap();
  await expect(desfazer).toBeVisible();
  const escondeuEm = Date.now();
  await p.page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => posts.length, { timeout: 15_000 }).toBe(2);
  expect(posts[1] - escondeuEm).toBeLessThan(5_000); // antes do fim do prazo de 10 s
  await p.page.context().close();
});

test('offline: "Plano" aberto pelo menu fica guardado; sem rede aparece com o selo; outra página do portal cai no plano; "Sair" apaga o cache (US-040, D6)', async ({ browser, browserName }) => {
  // SUS-117: limite do WebKit do Playwright, não do app
  test.skip(browserName === 'webkit',
    'no WebKit do Playwright, navegar com setOffline(true) dá "WebKit encountered an internal error" mesmo com o service worker servindo a cópia: a volta sem rede vale só no Chromium; o Safari do iPhone real fica no runbook (docs/operacao/go-live.md)');
  test.setTimeout(PRAZO_DO_PLANO_GUARDADO);
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.4');
  await publicarPlanoSimples(nutri, p.prontuario);
  await p.page.goto('/p/inicio');
  await p.page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // Uso normal: o menu é next/link (fetch RSC do roteador, não navegação 'navigate') — a página pede ao service worker
  await p.page.getByRole('navigation', { name: 'Seções' }).getByRole('link', { name: 'Plano' }).click();
  await expect(p.page).toHaveURL(/\/p\/plano$/);
  await expect(p.page.getByRole('heading', { name: /Almoço · 12:00/ })).toBeVisible();
  await expect.poll(() => entradasDoPlano(p.page), noCache).toBe(1);
  await p.page.context().setOffline(true);
  await p.page.goto('/p/plano');
  await expect(p.page.getByRole('heading', { name: /Almoço · 12:00/ })).toBeVisible();
  await expect(p.page.getByRole('status').filter({ hasText: 'Offline — exibindo última versão' })).toBeVisible();
  await p.page.goto('/p/inicio');
  await expect(p.page.getByRole('heading', { name: /Almoço · 12:00/ })).toBeVisible();
  // P09-04: a cópia de "Meu plano" servida offline em /p/inicio navega sozinha para /p/plano quando a rede volta e
  // atropelava o goto (run 37304638500). Sair dela antes de religar a rede.
  await p.page.goto('about:blank');
  await p.page.context().setOffline(false);
  await p.page.goto('/p/inicio');
  await p.page.goto('/p/perfil'); // Plano 16 (RN-211): o "Sair" do portal fica no fim de "Eu"
  await p.page.getByRole('button', { name: 'Sair', exact: true }).click();
  await expect(p.page).toHaveURL(/\/entrar$/);
  expect(await p.page.evaluate(() => caches.keys())).not.toContain('nd-plano-v1');
  expect((await p.page.context().cookies()).map((c) => c.name)).not.toContain('nd_vinculo');
  await p.page.context().close();
});

test('selo offline com "lie-fi" (rede que não responde): o ping estoura em 5 s e o selo aparece na região viva que já estava na página (US-040, RNF-10)', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.19');
  await p.page.goto('/p/inicio');
  const selo = p.page.getByRole('status').filter({ hasText: 'Offline — exibindo última versão' });
  await expect(selo).toHaveCount(0);
  expect(await p.page.locator('[role="status"]:empty').count()).toBeGreaterThan(0); // montada, sem texto
  await p.page.context().route('**/api/p/ping', () => undefined); // nunca responde
  await p.page.evaluate(() => window.dispatchEvent(new Event('online'))); // o selo confere de novo
  await expect(selo).toBeVisible({ timeout: 10_000 });
  await p.page.context().close();
});

test('plano guardado é da conta: sessão vencida (sem "Sair") leva ao /entrar, que apaga a cópia antes de outra pessoa entrar (Review Focus 4)', async ({ browser }) => {
  test.setTimeout(PRAZO_DO_PLANO_GUARDADO);
  const a = await pacienteNoPortal(browser, nutri, '10.9.10.5');
  await publicarPlanoSimples(nutri, a.prontuario);
  await a.page.goto('/p/plano');
  await expect.poll(() => entradasDoPlano(a.page), noCache).toBe(1);
  await a.page.context().clearCookies(); // a sessão de A "vence" no aparelho
  await a.page.goto('/p/inicio');
  await expect(a.page).toHaveURL(/\/entrar/);
  await expect.poll(() => entradasDoPlano(a.page), noCache).toBe(0);
  await a.page.context().close();
});

test('acesso acaba com a sessão ainda válida (arquivado → /p/sem-acesso): o plano guardado sai do aparelho (RN-08, LGPD)', async ({ browser }) => {
  test.setTimeout(PRAZO_DO_PLANO_GUARDADO);
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.10');
  await publicarPlanoSimples(nutri, p.prontuario);
  await p.page.goto('/p/plano');
  await expect.poll(() => entradasDoPlano(p.page), noCache).toBe(1);
  await nutri.goto(`${p.prontuario}/privacidade`);
  nutri.once('dialog', (d) => d.accept());
  await nutri.getByRole('button', { name: 'Arquivar paciente' }).click();
  await expect(nutri.getByRole('button', { name: 'Desarquivar paciente' })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  await p.page.goto('/p/plano');
  await expect(p.page).toHaveURL(/\/p\/sem-acesso$/);
  await expect.poll(() => entradasDoPlano(p.page), noCache).toBe(0);
  await p.page.context().close();
});

test('acesso do dia: abrir o portal registra o dia e renova o cookie de sessão (CS-02, P06-11)', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.6');
  const renovou = p.page.waitForResponse((r) => r.url().endsWith('/api/p/acesso') && r.status() === 204);
  await p.page.goto('/p/inicio');
  const r = await renovou;
  // R8: o headers() do Playwright não traz o Set-Cookie; headerValue traz
  expect(await r.headerValue('set-cookie')).toMatch(/session_token=.*Max-Age=2592000/);
  await p.page.context().close();
});

test('sem as chaves do VAPID no app, "Ativar notificações" não aparece e Eu explica', async ({ browser, browserName }) => {
  test.skip(!!process.env.VAPID_PUBLIC_KEY, 'o E2E com push de verdade precisa de um serviço de push real');
  // SUS-117: no iPhone, fora da tela de início, o portal pede para instalar antes de falar de notificações (estado
  // "instale", src/app/p/notificacoes.tsx); a falta da chave só aparece no app instalado, que o Playwright não emula
  test.skip(
    browserName === 'webkit',
    'o Playwright não emula o app instalado (display-mode: standalone) no WebKit: https://playwright.dev/docs/api/class-page#page-emulate-media',
  );
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.7');
  // Plano 16 (RN-201): Hoje só mostra o cartão quando dá para ativar; a explicação fica em Eu › Notificações
  await p.page.goto('/p/perfil');
  await expect(p.page.getByRole('status').filter({ hasText: 'Notificações no app ainda não estão disponíveis.' })).toBeVisible();
  await expect(p.page.getByRole('button', { name: 'Ativar notificações' })).toHaveCount(0);
  await p.page.context().close();
});

test('diário: registro com texto e foto aparece na hora; o worker converte a foto; arquivo grande é recusado (US-042)', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.9');
  await p.page.goto('/p/diario');
  await p.page.getByLabel('Refeição', { exact: true }).selectOption('Almoço');
  await p.page.getByLabel('O que você comeu?').fill('arroz, feijão, frango');
  await p.page.getByLabel('Foto (opcional)').setInputFiles('e2e/fixtures/prato.jpg');
  await expect(p.page.getByAltText('Miniatura da foto escolhida')).toBeVisible();
  await p.page.getByRole('button', { name: 'Registrar' }).click();
  await expect(p.page.getByRole('status').filter({ hasText: 'Registro salvo.' })).toBeVisible();
  await expect(p.page.getByText('arroz, feijão, frango')).toBeVisible();
  await expect(p.page.getByRole('listitem').getByRole('status')).toHaveCount(0); // "Foto sendo preparada…" não é região viva
  await expect
    .poll(
      async () => {
        await p.page.reload();
        return p.page.getByAltText('Foto do registro de Almoço').count();
      },
      { timeout: 30_000 },
    )
    .toBe(1);
  await p.page.getByLabel('Refeição', { exact: true }).selectOption('Jantar');
  await p.page.getByLabel('O que você comeu?').fill('sopa de legumes');
  await p.page.getByRole('button', { name: 'Registrar' }).click();
  await expect(p.page.getByRole('status').filter({ hasText: 'Registro salvo.' })).toBeVisible();
  await p.page.getByLabel('Refeição', { exact: true }).selectOption('Jantar');
  await p.page.getByLabel('Foto (opcional)').setInputFiles({ name: 'grande.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(11 * 1024 * 1024, 0xff) });
  await p.page.getByRole('button', { name: 'Registrar' }).click();
  await expect(p.page.locator('#foto-erro')).toHaveText('Envie uma foto JPEG, PNG ou HEIC de até 10 MB');
  await expect(p.page.getByText('Registro salvo.')).toHaveCount(0); // a recusa local tira a mensagem do envio anterior
  await p.page.context().close();
});

test('diário com a sessão vencida: a tela diz "Sessão expirada. Entre de novo.", oferece o login e não apaga o que foi escrito', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.8');
  // P09-04: o POST /api/p/acesso da abertura devolve Set-Cookie com a sessão renovada (P06-11). Se a resposta chegasse
  // depois do clearCookies, a sessão "voltava" e o registro era salvo (run 37304638500): esperar por ela antes. O atraso
  // de 1,5 s fica de propósito: rede lenta não pode mudar o resultado.
  await p.page.route('**/api/p/acesso', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue().catch(() => undefined);
  });
  const acesso = p.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/p/acesso');
  await p.page.goto('/p/diario');
  await acesso;
  await p.page.getByLabel('Refeição', { exact: true }).selectOption('Almoço');
  await p.page.getByLabel('O que você comeu?').fill('iogurte com granola');
  await p.page.context().clearCookies(); // a sessão "vence" com a página aberta
  await p.page.getByRole('button', { name: 'Registrar' }).click(); // o clique espera o botão habilitar (hidratação)
  const alerta = p.page.getByRole('alert').filter({ hasText: 'Sessão expirada. Entre de novo.' });
  await expect(alerta).toBeVisible();
  await expect(alerta.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/entrar?volta=%2Fp%2Fdiario');
  await expect(p.page.getByLabel('O que você comeu?')).toHaveValue('iogurte com granola');
  await p.page.context().close();
});

test('link com o consultório (?v=, e-mail e push): com 2+ vínculos abre o consultório do link e o menu continua nele; ?v= forjado é ignorado', async ({ browser }) => {
  const page = await entrarComo(browser, MULTI.email, MULTI.senha, '10.9.10.11');
  await expect(page).toHaveURL(/\/p\/escolher/);
  const vinculo = async () => (await page.context().cookies()).find((c) => c.name === 'nd_vinculo')?.value;
  await page.getByRole('button', { name: 'Consultório E2E', exact: true }).click();
  await expect(page).toHaveURL(/\/p\/inicio$/);
  const consultorio1 = await vinculo();
  expect(consultorio1).toMatch(/^[0-9a-f-]{36}$/);
  await page.goto('/p/escolher');
  await page.getByRole('button', { name: 'Consultório E2E 2', exact: true }).click();
  await expect(page.getByText('Acompanhamento com Consultório E2E 2', { exact: true })).toBeVisible();
  // o link do e-mail/push do consultório 1, com o cookie no 2
  await page.goto(`/p/perfil?v=${consultorio1}`);
  await expect(page).toHaveURL(/\/p\/perfil$/); // o nd_vinculo foi regravado e o ?v= saiu
  await expect(page.getByText('Acompanhamento com Consultório E2E', { exact: true })).toBeVisible();
  expect(await vinculo()).toBe(consultorio1);
  await page.getByRole('navigation', { name: 'Seções' }).getByRole('link', { name: 'Hoje' }).click();
  await expect(page).toHaveURL(/\/p\/inicio$/);
  await expect(page.getByText('Acompanhamento com Consultório E2E', { exact: true })).toBeVisible();
  // forjado (não é vínculo da conta): ignorado, fica o consultório do cookie
  await page.goto('/p/inicio?v=00000000-0000-4000-8000-000000000000');
  await expect(page.getByText('Acompanhamento com Consultório E2E', { exact: true })).toBeVisible();
  expect(await vinculo()).toBe(consultorio1);
  await page.context().close();
});

test('Perfil > Privacidade: baixar meus dados chega por e-mail e abre no portal; pedir exclusão aparece no painel (US-046)', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.16');
  await p.page.goto('/p/perfil');
  await expect(p.page.getByRole('navigation', { name: 'Seções' }).getByRole('link', { name: 'Eu' })).toHaveAttribute('aria-current', 'page');
  // RNF-10 (achado 2 do /code-review): a região viva já existe, vazia, antes do clique — e é ela que recebe o texto
  const privacidade = p.page.getByRole('region', { name: 'Privacidade' });
  // a região do "Baixar meus dados" (logo depois do botão): o bloco de IA do Plano 14A, antes dele, tem a sua própria
  const regiao = privacidade.locator('form:has(button:text-is("Baixar meus dados")) + [role="status"]');
  await expect(regiao).toBeEmpty();
  await regiao.evaluate((el) => el.setAttribute('data-e2e-montada', ''));
  await p.page.getByRole('button', { name: 'Baixar meus dados' }).click();
  await expect(privacidade.locator('[role="status"][data-e2e-montada]')).toHaveText('Pedimos seus dados. O link chega por e-mail e vale por 24 horas.');
  const email = await esperarEmail(p.email, { assunto: 'Exportação de dados pronta' });
  expect(email.texto).toContain('pede que você entre no portal');
  await p.page.goto(primeiroLink(email.texto, '/p/meus-dados/exportacoes/'));
  await expect(p.page.getByRole('heading', { name: 'Seus dados' })).toBeVisible();
  await expect(p.page.getByRole('link', { name: 'Baixar arquivo' })).toBeVisible();
  await p.page.goto('/p/perfil');
  await p.page.getByRole('button', { name: 'Baixar meus dados' }).click();
  await expect(p.page.getByRole('status').filter({ hasText: 'Você já pediu seus dados nas últimas 24 horas.' })).toBeVisible();
  p.page.once('dialog', (d) => d.accept());
  await p.page.getByRole('button', { name: 'Pedir exclusão dos meus dados' }).click();
  await expect(p.page.getByRole('status').filter({ hasText: 'Pedido de exclusão registrado.' })).toBeVisible();
  await esperarEmail(p.email, { assunto: 'Seu pedido foi registrado' });
  await nutri.goto('/painel');
  await expect(nutri.getByRole('link', { name: `Pedido de exclusão de ${p.nome}` })).toBeVisible();
  await p.page.context().close();
});

test('Perfil > Notificações: sem telefone, ligar o WhatsApp explica o que fazer (US-011)', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.17');
  await p.page.goto('/p/perfil');
  await p.page.getByLabel('Receber lembretes por WhatsApp').check();
  await p.page.getByRole('button', { name: 'Salvar' }).click();
  await expect(p.page.getByRole('alert').filter({ hasText: 'Para receber por WhatsApp' })).toHaveText('Para receber por WhatsApp, peça à sua nutricionista para cadastrar seu telefone.');
  await expect(p.page.getByLabel('Receber lembretes por WhatsApp')).not.toBeChecked(); // T-6: volta ao salvo
  // RNF-10 (achado 2 do /code-review): a região de "Preferência salva." fica montada (vazia) e só o texto muda
  const form = p.page.locator('form').filter({ has: p.page.getByLabel('Receber lembretes por WhatsApp') });
  const regiao = form.getByRole('status');
  await expect(regiao).toBeEmpty();
  await regiao.evaluate((el) => el.setAttribute('data-e2e-montada', ''));
  await p.page.getByRole('button', { name: 'Salvar' }).click(); // desmarcada: opt-out, que não pede telefone
  await expect(form.locator('[role="status"][data-e2e-montada]')).toHaveText('Preferência salva.');
  await p.page.context().close();
});

test('Diários: a nutricionista vê o registro novo, abre, comenta; o paciente vê o comentário (US-043)', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.12');
  await p.page.goto('/p/diario');
  await p.page.getByLabel('Refeição', { exact: true }).selectOption('Almoço');
  await p.page.getByLabel('O que você comeu?').fill(`frango grelhado ${p.nome}`);
  await p.page.getByRole('button', { name: 'Registrar' }).click();
  await expect(p.page.getByRole('status').filter({ hasText: 'Registro salvo.' })).toBeVisible();
  await nutri.goto('/painel/diarios');
  const item = nutri.getByRole('listitem').filter({ hasText: p.nome });
  await expect(item.getByText('Novo')).toBeVisible();
  await item.getByRole('link').click();
  await nutri.getByLabel('Comentar').fill('Ótima escolha de proteína!');
  await nutri.getByRole('button', { name: 'Salvar comentário' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Comentário salvo.' })).toBeVisible();
  await nutri.goto('/painel/diarios');
  await expect(nutri.getByRole('listitem').filter({ hasText: p.nome }).getByText('Visto')).toBeVisible();
  await p.page.reload();
  await expect(p.page.getByText('Ótima escolha de proteína!')).toBeVisible();
  await p.page.context().close();
});

test('Todas as medidas: peso sem % de gordura; com a opção ligada, o % aparece (US-044, US-194)', async ({ browser }) => {
  // cadastra o paciente, espera o convite, salva 2 avaliações e liga/desliga a opção: ~25 passos de servidor, estourou os 30 s no WebKit (noturna de 09/12)
  test.setTimeout(90_000);
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.14');
  await avaliar(nutri, p.prontuario, '2026-08-01', '80');
  await avaliar(nutri, p.prontuario, '2026-09-01', '77');
  await p.page.goto('/p/evolucao');
  await expect(p.page.getByRole('heading', { level: 1, name: 'Todas as medidas' })).toBeVisible();
  const tabela = p.page.getByRole('table', { name: 'Medidas por avaliação' });
  await expect(tabela.getByRole('row', { name: /^Peso \(kg\)/ })).toContainText('80,0');
  await expect(p.page.getByRole('heading', { level: 2, name: 'Peso (kg)' })).toBeVisible(); // título visível do gráfico
  await expect(tabela.getByRole('row', { name: /^% de gordura/ })).toHaveCount(0);
  try {
    await mostrarPercGordura(nutri, true);
    await p.page.reload();
    await expect(tabela.getByRole('row', { name: /^% de gordura/ })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  } finally {
    await mostrarPercGordura(nutri, false);
  }
  await p.page.context().close();
});

test('lista de compras: 7 dias do chuchu de 100 g = 700 g em "Verduras…"; "comprado" continua marcado ao reabrir (US-045)', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.15');
  await p.page.goto('/p/compras');
  await expect(p.page.getByRole('status').filter({ hasText: 'Sem plano publicado, não há lista de compras.' })).toBeVisible();
  await publicarPlanoSimples(nutri, p.prontuario);
  await p.page.goto('/p/compras?dias=7');
  const grupo = p.page.getByRole('group', { name: 'Verduras, hortaliças e derivados' });
  await grupo.getByLabel('Chuchu, cozido — 700 g').check();
  await p.page.reload();
  await expect(p.page.getByRole('group', { name: 'Verduras, hortaliças e derivados' }).getByLabel('Chuchu, cozido — 700 g')).toBeChecked();
  await p.page.goto('/p/compras?dias=15');
  // R10: o anunciador de rota do Next também tem role="alert"
  await expect(p.page.getByRole('alert').filter({ hasText: 'Escolha de 1 a 14 dias.' })).toBeVisible();
  await p.page.context().close();
});

test('agenda no PWA: a consulta marcada pela nutricionista aparece; confirmar presença; a página de agendar abre (P06-09)', async ({ browser }) => {
  const p = await pacienteNoPortal(browser, nutri, '10.9.10.18');
  await marcarParaPaciente(nutri, p.nome, p.email, 0);
  await p.page.goto('/p/agenda');
  const proxima = p.page.getByRole('region', { name: 'Próximas' }).getByRole('link').first();
  await expect(proxima).toContainText('Agendada');
  await proxima.click();
  await p.page.getByRole('button', { name: 'Confirmar presença' }).click();
  await expect(p.page.getByRole('status').filter({ hasText: 'Presença confirmada. Até lá!' })).toBeVisible();
  // rodada 1 da revisão: a remarcação leva à consulta nova com ?ok=remarcada (actions.test.ts) e a página mostra a confirmação
  await p.page.goto(`${new URL(p.page.url()).pathname}?ok=remarcada`);
  await expect(p.page.getByRole('status').filter({ hasText: /^Consulta remarcada para .+\.$/ })).toBeVisible();
  await p.page.goto('/p/agenda/nova');
  await expect(p.page.getByRole('heading', { name: 'Agendar consulta' })).toBeVisible();
  await p.page.goto('/p/agenda/00000000-0000-4000-8000-000000000000');
  await expect(p.page.getByText('404')).toBeVisible();
  await p.page.context().close();
});

// Plano 08, T18 (D18), Plano 16 e Plano 26 (RN-207): a cor do consultório fica no cartão de progresso de Hoje (a cor original com 15% de
// preto, nos dois modos); as seções e os detalhes têm cabeçalho claro (`bg-fundo`), e a seção atual na barra de baixo usa o token de link.
// IP deste teste: 10.9.13.86.
test('cor do consultório no portal: o cartão de Hoje leva a cor; seções e detalhes têm o cabeçalho claro, no claro e com o aparelho escuro (D18, RN-207)', async ({ browser }) => {
  const COR = '#2E7D32';
  const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  await nutri.goto('/painel/configuracoes/perfil');
  const campo = nutri.getByLabel('Cor principal');
  const original = await campo.inputValue();
  const salvar = async (cor: string) => {
    await nutri.goto('/painel/configuracoes/perfil');
    await nutri.getByLabel('Cor principal').fill(cor);
    await nutri.getByRole('button', { name: 'Salvar perfil' }).click();
    await expect(nutri.getByRole('status')).toHaveText('Perfil salvo.');
  };
  await salvar(COR);
  try {
    const p = await pacienteNoPortal(browser, nutri, '10.9.13.86');
    try {
      // Proposta B: Hoje não tem mais a faixa colorida — o cartão de progresso leva a cor original do consultório nos dois modos
      const progresso = p.page.getByRole('region', { name: 'Progresso do dia' });
      for (const colorScheme of ['light', 'dark'] as const) {
        await p.page.emulateMedia({ colorScheme });
        // a cor do consultório com 15% de preto (o âmbar do marco precisa de contraste); o Chrome devolve color(srgb r g b)
        const [r, g, b] = (await progresso.evaluate((el) => getComputedStyle(el).backgroundColor)).match(/[\d.]+/g)!.slice(-3).map(Number);
        const esperado = [1, 3, 5].map((i) => parseInt(COR.slice(i, i + 2), 16) * 0.85);
        const recebido = /^color\(/.test(await progresso.evaluate((el) => getComputedStyle(el).backgroundColor)) ? [r, g, b].map((v) => v * 255) : [r, g, b];
        recebido.forEach((v, i) => expect(Math.abs(v - esperado[i]), `Hoje: ${colorScheme}, canal ${i}`).toBeLessThan(1.5));
      }
      // PR 3 da Proposta B: as outras seções também perderam a faixa e a pílula branca; a seção atual é marcada na barra de baixo com o
      // token de link (--nd-link, contraste fixo), não com a cor do consultório. Plano 26: os detalhes também têm o cabeçalho claro.
      // a sonda entra DENTRO do cabeçalho: o tema escuro vive num ancestral do conteúdo (não no body), e só assim o --nd-fundo resolve como o do cabeçalho
      const fundoDaPagina = () => p.page.getByRole('banner').evaluate((el) => { const sonda = document.createElement('div'); sonda.style.backgroundColor = 'var(--nd-fundo)'; el.append(sonda); const cor = getComputedStyle(sonda).backgroundColor; sonda.remove(); return cor; });
      await p.page.goto('/p/jornada');
      const item = p.page.getByRole('navigation', { name: 'Seções' }).getByRole('link', { name: 'Jornada' });
      await expect(item).toHaveAttribute('aria-current', 'page');
      const fundoDoTopo = () => p.page.getByRole('banner').evaluate((el) => getComputedStyle(el).backgroundColor);
      for (const colorScheme of ['light', 'dark'] as const) {
        await p.page.emulateMedia({ colorScheme });
        expect(await fundoDoTopo(), `seção ${colorScheme}`).not.toBe(rgb(corDaFaixa(COR)));
      }
      await p.page.goto('/p/agenda');
      for (const colorScheme of ['light', 'dark'] as const) {
        await p.page.emulateMedia({ colorScheme });
        const fundo = await fundoDoTopo();
        expect(fundo, `detalhe ${colorScheme}`).not.toBe(rgb(corDaFaixa(COR)));
        expect(fundo, `detalhe ${colorScheme}: o fundo da página`).toBe(await fundoDaPagina());
      }
    } finally {
      await p.page.context().close();
    }
  } finally {
    await salvar(original);
  }
});

// Plano 22 (T11, US-380, RN-396): "Compartilhar" o PDF assinado em dois passos. O Chromium do Playwright no Linux não
// compartilha arquivo (e o `canShare` é tirado no começo da página, para valer também no Windows e no macOS): o caminho é o
// download, com a mensagem da spec. Assinar exige o 2FA (a conta E2E_DOCS). IPs (faixa do Plano 22, EP-D58): nutricionista
// 10.9.22.50, paciente 10.9.22.51.
test('"Compartilhar" o PDF assinado (US-380): Preparar → foco no Compartilhar → sem compartilhar de arquivo, baixa o PDF e explica', async ({ browser }) => {
  test.setTimeout(300_000);
  const docs = await entrarComoDocs(browser, '10.9.22.50');
  const p = await pacienteNoPortal(browser, docs, '10.9.22.51');
  try {
    await emitirReceita(docs, p.prontuario);
    const page = p.page;
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: undefined }));
    await page.goto('/p/documentos');
    await expect(page.getByText('Envie à farmácia que você escolher. O PDF tem dados da sua saúde. Envie só a quem você quiser que veja.')).toBeVisible();
    await page.getByRole('button', { name: /^Preparar para compartilhar a receita de \d{2}\/\d{2}\/\d{4}$/ }).click();
    const compartilhar = page.getByRole('button', { name: /^Compartilhar a receita de \d{2}\/\d{2}\/\d{4}$/ });
    await expect(compartilhar).toBeFocused();
    await expect(page.getByRole('status').filter({ hasText: 'PDF pronto. Toque em Compartilhar.' })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), compartilhar.click()]);
    expect(download.suggestedFilename()).toMatch(/^receita-\d{2}-\d{2}-\d{4}\.pdf$/);
    expect(readFileSync(await download.path()).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    await expect(
      page.getByRole('status').filter({ hasText: 'Este aparelho não consegue compartilhar o arquivo. O PDF foi baixado; envie pelo aplicativo que preferir.' }),
    ).toBeVisible();
    await expect(page.getByText('Não foi possível preparar o PDF. Tente de novo.')).toHaveCount(0);
    await expect(compartilhar).toBeVisible(); // o PDF segue em memória: baixar de novo não lê a rota outra vez
  } finally {
    await p.page.context().close();
    await docs.context().close();
  }
});

// Revisão da P22-11 (US-380, cenário "Página do link com o acesso vencido"): a sessão de 15 min do link vence com a página
// aberta (o cookie sai). "Preparar para compartilhar" mostra a mensagem da spec com a ação "Digitar o código" ao lado (a
// página aberta não tem campo de código); a ação recarrega a página do link, que pede o código. IPs: nutricionista
// 10.9.22.52, visitante do link 10.9.22.53.
test('página do link com o acesso vencido (US-380): "O acesso venceu. Digite o código de novo." com "Digitar o código", que volta ao pedido do código', async ({ browser }) => {
  test.setTimeout(300_000);
  const docs = await entrarComoDocs(browser, '10.9.22.52');
  const visitante = await (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '10.9.22.53' } })).newPage();
  try {
    // paciente sem o app: a receita assinada chega por um link no e-mail (RN-158)
    const email = `link-vencido-${Date.now().toString(36)}@nutridebby.test`;
    await emitirReceita(docs, await criarPacientePeloFormulario(docs, { nome: 'Lia Link Vencido', email, nascimento: '1990-05-20' }));
    const aviso = await esperarEmail(email, { assunto: 'Você tem um novo documento' });
    const token = /\/documento\/([\w-]{92})/.exec(aviso.html)?.[1];
    expect(token, 'link do documento no e-mail').toBeTruthy();

    await visitante.goto(`/documento/${token}`);
    // Turnstile com a site key de teste da Cloudflare (sempre passa): espera o token chegar
    const enviarCodigo = visitante.getByRole('button', { name: 'Enviar código' });
    await expect(enviarCodigo).toBeEnabled({ timeout: 20_000 });
    const antes = new Date();
    await enviarCodigo.click();
    await expect(visitante.getByText('Código enviado. Confira seu e-mail.')).toBeVisible();
    const m = await esperarEmail(email, { assuntoComeca: 'Código para abrir seu documento:', depoisDe: antes });
    const codigo = /\b(\d{6})\b/.exec(m.assunto)![1]!;
    await visitante.getByLabel('Código').fill(codigo);
    await visitante.getByRole('button', { name: 'Abrir' }).click();
    await expect(visitante.getByRole('heading', { name: /^Receita · / })).toBeVisible();

    await visitante.context().clearCookies(); // a sessão de 15 min do link "vence" com a página aberta
    await visitante.getByRole('button', { name: /^Preparar para compartilhar a receita de \d{2}\/\d{2}\/\d{4}$/ }).click();
    const alerta = visitante.getByRole('alert').filter({ hasText: 'O acesso venceu. Digite o código de novo.' });
    await expect(alerta).toBeVisible();
    await expect(visitante.getByRole('button', { name: /^Compartilhar a receita/ })).toHaveCount(0); // nada é compartilhado
    const digitar = alerta.getByRole('link', { name: 'Digitar o código' });
    await expect(digitar).toHaveAttribute('href', `/documento/${token}`);
    expect((await digitar.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await digitar.click();
    await expect(visitante.getByRole('heading', { name: /^Receita · / })).toHaveCount(0);
    await expect(visitante.getByLabel('Código')).toBeVisible();
    await expect(visitante.getByRole('button', { name: 'Enviar código' })).toBeVisible();
  } finally {
    await visitante.context().close();
    await docs.context().close();
  }
});
