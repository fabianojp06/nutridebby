import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page, type Response } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';
import { contraste } from '@/lib/tema/contraste';
import { passarPeloDesafio } from './helpers';

// P12-14 (RNF-06, decisão do dono 07/10/2026): sessão da equipe — aviso 2 min antes do fim por falta de uso, "Continuar
// conectada", saída automática para /entrar?motivo=inatividade. Com os prazos encurtados do servidor do E2E
// (SESSAO_TESTE_MS=60000, playwright.config.ts) e só neste contexto, pelo cookie nd_sessao_teste: inatividade de 60 s,
// aviso aos 30 s, renovação no máximo a cada 10 s. Todos os tempos abaixo saem do que o servidor responde (`Prazos`), não de
// números soltos. Contas PRÓPRIAS (E2E_SESSAO_NUTRI e E2E_SESSAO_RECEPCAO, num consultório só delas, scripts/e2e-seed.ts):
// nenhuma outra spec entra nelas nem as revoga. Um IP por teste: 10.9.16.71 a 10.9.16.77.
const NUTRI = { email: 'sessao-nutri-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const AVISO = 'Sua sessão vai encerrar em 2 minutos por falta de uso.';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PRAZO_MAXIMO_MS = 60_000;
// Sem `serial`: cada teste tem a própria conta-sessão, o próprio contexto e o próprio IP. Com `serial`, uma queda fazia o
// retry refazer o grupo todo e deixava os seguintes "não rodados".
test.describe.configure({ timeout: 180_000 });

type Prazos = { inatividadeMs: number; avisoMs: number; cadenciaMs: number; limiteMs: number };
const esperar = (ms: number) => new Promise<void>((ok) => setTimeout(ok, Math.max(0, ms)));

/** A pergunta da tela ao servidor (GET: quanto falta, sem renovar). `status` 401 = a sessão acabou no servidor. */
async function perguntar(page: Page): Promise<{ status: number; estado: Prazos | null }> {
  return page.evaluate(async () => {
    const r = await fetch('/api/sessao/ativa', { cache: 'no-store' });
    return { status: r.status, estado: r.ok ? ((await r.json()) as Prazos) : null };
  });
}

/**
 * O aviso aparece quando faltam `avisoMs`; uma renovação (prefetch do Next, navegação) antes disso o adia, e no CI
 * carregado a hidratação e as requisições demoram. O teto é "a inatividade inteira mais uma folga": se o aviso não
 * aparece nem assim, a sessão não está acabando no prazo (e quem mostra isso é o anexo `sessao-ativa.txt`).
 */
const tetoDoAviso = (p: Prazos) => p.inatividadeMs + 20_000;

// Diagnóstico das quedas deste spec: cada resposta de /api/sessao/ativa (método, status, quanto falta, quanto demorou),
// cada requisição de dados ou de página que pode renovar a sessão (o prefetch do Next e as navegações contam como uso) e
// cada navegação, com o segundo desde o login, vão como anexo ao relatório do teste que falhar. Mostra se foi o servidor
// que recusou (401), se a renovação do clique não gravou, se uma renovação de fundo adiou o aviso ou se a resposta
// demorou além do prazo (servidor parado: respostas com `ms` de dezenas de segundos).
let registro: string[] = [];
test.beforeEach(() => {
  registro = [];
});
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) await testInfo.attach('sessao-ativa.txt', { body: registro.join('\n') || '(nenhuma resposta)', contentType: 'text/plain' });
});
function registrarSessao(page: Page): void {
  const inicio = Date.now();
  const t = () => `${((Date.now() - inicio) / 1000).toFixed(1)}s`;
  const ms = (r: Response) => {
    const tm = r.request().timing();
    return tm.responseEnd >= 0 ? `${Math.round(tm.responseEnd)}ms` : '?ms';
  };
  page.on('response', async (r) => {
    const url = new URL(r.url());
    if (url.pathname === '/api/sessao/ativa') {
      registro.push(`${t()} ${r.request().method()} ${r.status()} ${ms(r)} ${await r.text().catch(() => '')}`);
      return;
    }
    if (url.pathname.startsWith('/_next/')) return;
    if (['document', 'fetch', 'xhr'].includes(r.request().resourceType())) registro.push(`${t()} ${r.request().method()} ${url.pathname} ${r.status()} ${ms(r)}`);
  });
  page.on('requestfailed', (q) => registro.push(`${t()} FALHOU ${q.method()} ${new URL(q.url()).pathname} ${q.failure()?.errorText ?? ''}`));
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) registro.push(`${t()} navegou ${f.url()}`);
  });
}

/** Entra com os prazos curtos (cookie do teste) e devolve a página e os prazos que o servidor do E2E está usando. */
async function entrarComPrazosCurtos(browser: Browser, ip: string, baseURL: string): Promise<{ page: Page; prazos: Prazos }> {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': ip } });
  await ctx.addCookies([{ name: 'nd_sessao_teste', value: '1', url: baseURL }]);
  const page = await ctx.newPage();
  registrarSessao(page);
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(NUTRI.email);
  await page.getByLabel('Senha').fill(NUTRI.senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await passarPeloDesafio(page);
  await expect(page).toHaveURL(/\/painel$/);
  // o servidor do E2E está com os prazos curtos? (o GET só pergunta: não conta como uso)
  const { estado } = await perguntar(page);
  expect(estado, 'a sessão recém-aberta responde ao relógio da tela').not.toBeNull();
  expect(estado!.inatividadeMs, 'suba o servidor do E2E com SESSAO_TESTE_MS=60000 (playwright.config.ts)').toBeLessThanOrEqual(PRAZO_MAXIMO_MS);
  return { page, prazos: estado! };
}

const avisoDe = (page: Page) => page.getByRole('alertdialog', { name: AVISO });

/**
 * "Continuar na sessão" tem que renovar DE FATO no servidor, não só fechar o aviso: o que falta depois do clique volta a ser
 * quase a inatividade inteira (antes do clique era no máximo `avisoMs`); espera passar do fim que valia antes do clique (medido
 * no servidor, não suposto) e a sessão continua aberta — pela rota do relógio e por uma página nova.
 */
async function continuarERenovar(page: Page, prazos: Prazos): Promise<void> {
  const aviso = avisoDe(page);
  await expect(aviso).toBeVisible({ timeout: tetoDoAviso(prazos) });
  const antes = await perguntar(page);
  expect(antes.status, 'o aviso está na tela e a sessão ainda vale no servidor').toBe(200);
  const fimAntigo = Date.now() + antes.estado!.inatividadeMs;
  expect(antes.estado!.inatividadeMs, 'o aviso só aparece perto do fim').toBeLessThanOrEqual(prazos.avisoMs + 2_000);
  await aviso.getByRole('button', { name: 'Continuar na sessão' }).click();
  await expect(aviso).toBeHidden();
  const depois = await perguntar(page);
  expect(depois.status, 'a renovação do clique gravou (a sessão não acabou)').toBe(200);
  expect(depois.estado!.inatividadeMs, 'o clique renovou a sessão no servidor').toBeGreaterThan(antes.estado!.inatividadeMs + prazos.inatividadeMs / 4);
  await esperar(fimAntigo + 2_000 - Date.now()); // passa do fim que valia antes do clique
  await expect(page).toHaveURL(/\/painel$/);
  expect((await perguntar(page)).status, 'depois do fim antigo a sessão continua valendo').toBe(200);
  await page.reload();
  await expect(page).toHaveURL(/\/painel$/);
}

test('o cookie da equipe é de sessão do navegador: fechar o navegador encerra o login (sem Expires)', async ({ browser, baseURL }) => {
  const { page } = await entrarComPrazosCurtos(browser, '10.9.16.71', baseURL!);
  const sessao = (await page.context().cookies()).find((c) => c.name.endsWith('nd.session_token'));
  expect(sessao?.expires).toBe(-1); // -1 = cookie de sessão (sem Max-Age/Expires)
  await page.context().close();
});

test('sem ação: o aviso aparece (foco no botão, Esc não fecha) e no fim vai a /entrar?motivo=inatividade', async ({ browser, baseURL }) => {
  const { page, prazos } = await entrarComPrazosCurtos(browser, '10.9.16.72', baseURL!);
  const aviso = avisoDe(page);
  await expect(aviso).toBeVisible({ timeout: tetoDoAviso(prazos) });
  const continuar = aviso.getByRole('button', { name: 'Continuar na sessão' });
  await expect(continuar).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(aviso).toBeVisible();
  await expect(page).toHaveURL(/\/entrar\?motivo=inatividade$/, { timeout: prazos.avisoMs + 30_000 });
  await expect(page.getByRole('alert').filter({ hasText: 'Sua sessão foi encerrada por falta de uso. Entre de novo.' })).toBeVisible();
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain('nd.session_token');
  await page.goto('/painel');
  await expect(page).toHaveURL(/\/entrar\?volta=%2Fpainel$/);
  await page.context().close();
});

test('"Continuar na sessão" renova: o prazo antigo passa e a sessão continua', async ({ browser, baseURL }) => {
  const { page, prazos } = await entrarComPrazosCurtos(browser, '10.9.16.73', baseURL!);
  await continuarERenovar(page, prazos);
  await page.context().close();
});

test('duas abas: "Continuar na sessão" numa fecha o aviso na outra (sincronizadas)', async ({ browser, baseURL }) => {
  const { page: primeira, prazos } = await entrarComPrazosCurtos(browser, '10.9.16.74', baseURL!);
  const segunda = await primeira.context().newPage();
  await segunda.goto('/painel');
  await expect(avisoDe(primeira)).toBeVisible({ timeout: tetoDoAviso(prazos) });
  await expect(avisoDe(segunda)).toBeVisible({ timeout: 15_000 });
  await avisoDe(primeira).getByRole('button', { name: 'Continuar na sessão' }).click();
  await expect(avisoDe(primeira)).toBeHidden();
  await expect(avisoDe(segunda)).toBeHidden();
  await primeira.context().close();
});

test('uso real na tela (tecla e rolagem) renova sem o aviso aparecer', async ({ browser, baseURL }) => {
  const { page, prazos } = await entrarComPrazosCurtos(browser, '10.9.16.75', baseURL!);
  const aviso = avisoDe(page);
  const inicio = Date.now();
  // um uso por cadência, até passar da inatividade inteira com folga (o fim que valia sem renovar)
  for (let i = 0; Date.now() - inicio < prazos.inatividadeMs + 10_000; i++) {
    await page.waitForTimeout(prazos.cadenciaMs);
    if (i % 2) await page.mouse.wheel(0, 40);
    else await page.keyboard.press('Shift');
    await expect(aviso).toBeHidden();
  }
  await expect(page).toHaveURL(/\/painel$/); // mais que a inatividade depois do login, só com uso
  expect((await perguntar(page)).status, 'o uso manteve a sessão no servidor').toBe(200);
  await page.context().close();
});

const hex = (cor: string) => {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(cor);
  expect(m, cor).not.toBeNull();
  return `#${m!.slice(1, 4).map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
};

test('axe sem violações no aviso e foco visível no "Continuar na sessão" (≥ 3:1 contra o diálogo), no modo claro e no escuro', async ({ browser, baseURL }) => {
  const { page, prazos } = await entrarComPrazosCurtos(browser, '10.9.16.76', baseURL!);
  for (const esquema of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: esquema }); // a conta do E2E fica em "Igual ao aparelho" (padrão do seed)
    await page.reload();
    const aviso = avisoDe(page);
    await expect(aviso).toBeVisible({ timeout: tetoDoAviso(prazos) });
    // Revisão final do Plano 15: o axe 4.13 empilha, sob cada linha do título, também o que está atrás do diálogo modal
    // (camada do topo); se a página por baixo muda entre as duas linhas (aqui, a borda entre dois cartões do Início, que
    // desceu quando o item das dúvidas — hoje "Mensagens", Plano 25 — levou o menu a uma segunda linha), dá "elmPartiallyObscuring", sem ser problema
    // de contraste: o diálogo é opaco. A página por baixo sai do cálculo; o contraste conferido é o do texto sobre o diálogo.
    await page.locator('main').evaluate((m) => void (m.style.visibility = 'hidden'));
    const r = await new AxeBuilder({ page }).withTags(TAGS).include('dialog[role="alertdialog"]').analyze();
    expect(r.passes.length, 'o axe rodou regras no aviso').toBeGreaterThan(0);
    const contrasteIncerto = r.incomplete.filter((i) => i.id === 'color-contrast').flatMap((i) => i.nodes.map((n) => n.target.join(' ')));
    expect([...r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), ...contrasteIncerto], esquema).toEqual([]);
    // WCAG 2.4.7/1.4.11 (o axe não confere foco): o contorno fica do lado de fora do botão (outline-offset), sobre o
    // cartão do diálogo — o fundo que conta é o do primeiro ancestral pintado
    const continuar = aviso.getByRole('button', { name: 'Continuar na sessão' });
    await page.keyboard.press('Tab'); // modalidade de teclado: o focus() programático acende o :focus-visible
    await continuar.focus();
    const f = await continuar.evaluate((el) => {
      let e = el.parentElement;
      while (e && /rgba\(\d+, \d+, \d+, 0\)|transparent/.test(getComputedStyle(e).backgroundColor)) e = e.parentElement;
      const s = getComputedStyle(el);
      return {
        focoVisivel: el.matches(':focus-visible'),
        estilo: s.outlineStyle,
        largura: parseFloat(s.outlineWidth),
        cor: s.outlineColor,
        fundo: e ? getComputedStyle(e).backgroundColor : 'rgb(255, 255, 255)',
      };
    });
    expect(f.focoVisivel, esquema).toBe(true);
    expect(f.estilo, esquema).toBe('solid');
    expect(f.largura, esquema).toBeGreaterThanOrEqual(2);
    expect(contraste(hex(f.cor), hex(f.fundo)), `${esquema}: ${f.cor} sobre ${f.fundo}`).toBeGreaterThanOrEqual(3);
    await continuar.click();
    await expect(aviso).toBeHidden();
  }
  await page.context().close();
});

// Plano 26 (RN-501, RE-D67): a recepção tem os prazos da equipe — o aviso 2 min antes (aqui, com os prazos curtos) e o
// "Continuar na sessão" renovando pelo /api/sessao/ativa, que passa a aceitá-la. Conta PRÓPRIA da semente (E2E_SESSAO_RECEPCAO,
// 2FA de teste com o segredo da E2E_DOCS: `Secret.fromUTF8`); copiada: importar o seed roda o seed. IP 10.9.16.77.
const RECEPCAO = { email: 'sessao-recepcao-e2e@nutridebby.test', senha: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' };

test('recepção: os prazos da equipe valem, o aviso aparece e "Continuar na sessão" renova (RN-501)', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '10.9.16.77' } });
  await ctx.addCookies([{ name: 'nd_sessao_teste', value: '1', url: baseURL! }]);
  const page = await ctx.newPage();
  registrarSessao(page);
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(RECEPCAO.email);
  await page.getByLabel('Senha').fill(RECEPCAO.senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/entrar\/2fa/);
  await page.getByLabel('Código do app autenticador').fill(new TOTP({ secret: Secret.fromUTF8(RECEPCAO.totp), digits: 6, period: 30 }).generate());
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(page).toHaveURL(/\/painel$/);
  // o relógio da tela pergunta pela rota da sessão, que aceita a recepção com os prazos curtos do servidor do E2E
  const { status, estado } = await perguntar(page);
  expect(status).toBe(200);
  expect(estado!.inatividadeMs, 'suba o servidor do E2E com SESSAO_TESTE_MS=60000 (playwright.config.ts)').toBeLessThanOrEqual(PRAZO_MAXIMO_MS);
  await continuarERenovar(page, estado!);
  await ctx.close();
});
