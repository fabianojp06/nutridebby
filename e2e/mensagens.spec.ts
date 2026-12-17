import AxeBuilder from '@axe-core/playwright';
import sharp from 'sharp';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { entrarComo, ESPERA_DO_SERVIDOR } from './helpers';
import { entradasDoPlano, pacienteNoPortal, publicarPlanoSimples } from './portal';
import { leiturasDaMensagem } from './mensagens-banco';
import { escolherTema } from './painel';

// Plano 25 (PD-90): Mensagens no painel, no consultório próprio do E2E do chat (scripts/e2e-seed.ts, CH-D67: novo a cada
// `pnpm e2e:seed`, com a conversa liberada e a mensagem do paciente com sinal de risco). T6a: o menu "Mensagens", a caixa
// (o selo "Sinal de risco" no topo), a "Nova conversa" (busca e abrir a conversa), o axe da caixa com o selo de alerta nos
// três modos (o laço de acessibilidade-painel.spec.ts vê a caixa vazia do consultório principal) e o menu que quebra linha
// sem cobrir o conteúdo. Bloco de IP deste spec (o limite de login é por IP; bloco do Plano 25, CH-D50): 10.9.25.1 a
// 10.9.25.5 na T6a — nutricionista .1; T6b: .6 a .15 — a segunda paciente do chat .6, o painel sem JS .7, a segunda
// paciente na rodada da T6b .8; /code-review do PR 2: a segunda paciente sem conversa nem recado .9 e a segunda
// nutricionista .10. A T6c usa .16
// em diante (T6c: .16 a .19 — a primeira paciente do chat no app .16). Credenciais copiadas (importar o seed roda o seed).
const CHAT_NUTRI = { email: 'chat-nutri-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const CHAT_PACIENTE = { nome: 'Paciente Chat E2E', email: 'chat-paciente-e2e@nutridebby.test', senha: 'Nutri2026segura' };
// /code-review do PR 2 (I1): a segunda nutricionista do consultório do chat (scripts/e2e-seed.ts)
const CHAT_NUTRI_2 = { email: 'chat-nutri-2-e2e@nutridebby.test', senha: 'Nutri2026segura' };
// T6b: a segunda paciente do chat, com conta e sem a conversa liberada (scripts/e2e-seed.ts)
const CHAT_PACIENTE_2 = { email: 'chat-paciente-2-e2e@nutridebby.test', senha: 'Nutri2026segura', nome: 'Paciente Chat Dois E2E' };
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const UUID = '[0-9a-f-]{36}';
// 120 s por teste (o padrão de 30 s estourava no axe de 3 modos, T10 e outros: cada modo troca o tema na conta, abre 2 a 4 telas
// e roda o axe em cada uma, com o servidor dividido com o outro worker); quem precisa de mais declara `test.setTimeout`
test.describe.configure({ mode: 'serial', timeout: 120_000 });
let nutri: Page;

test.beforeAll(async ({ browser }) => {
  nutri = await entrarComo(browser, CHAT_NUTRI.email, CHAT_NUTRI.senha, '10.9.25.1', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/, { timeout: ESPERA_DO_SERVIDOR });
});
test.afterAll(async () => {
  if (nutri) await escolherTema(nutri, 'Igual ao aparelho'); // o seed e as outras specs esperam o padrão
  await nutri?.context().close();
});

async function violacoes(page: Page): Promise<string[]> {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(r.passes.length, 'o axe rodou regras na página').toBeGreaterThan(0);
  // fundos com transparência caem em "incomplete" no color-contrast: não podem passar calados (como no acessibilidade-painel)
  const contrasteIncerto = r.incomplete.filter((i) => i.id === 'color-contrast').flatMap((i) => i.nodes.map((n) => `incompleto color-contrast: ${n.target.join(' ')}`));
  return [...r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), ...contrasteIncerto];
}

// antes de abrir a conversa: abrir tira o selo "Sinal de risco" da caixa (RN-449)
test('T6a: axe da caixa com o selo "Sinal de risco" e da nova conversa, nos três modos', async () => {
  const falhas: string[] = [];
  for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
    await escolherTema(nutri, tema);
    await nutri.emulateMedia({ colorScheme: aparelho });
    await nutri.goto('/painel/mensagens');
    await expect(nutri.getByText('Sinal de risco', { exact: true }).first()).toBeVisible();
    for (const v of await violacoes(nutri)) falhas.push(`${tema} /painel/mensagens — ${v}`);
    await nutri.goto('/painel/mensagens/nova');
    await expect(nutri.getByRole('heading', { level: 1, name: 'Nova conversa' })).toBeVisible();
    for (const v of await violacoes(nutri)) falhas.push(`${tema} /painel/mensagens/nova — ${v}`);
  }
  await nutri.emulateMedia({ colorScheme: 'light' });
  expect(falhas).toEqual([]);
});

test('T6a: menu "Mensagens" → caixa (risco no topo, sem o texto) → "Nova conversa" → busca → abre a conversa', async () => {
  const menu = nutri.getByRole('navigation', { name: 'Menu do painel' });
  // com número, o nome acessível é "Mensagens, {n} não lidas" (RN-459): a semente deixa a mensagem de risco não lida
  await menu.getByRole('link', { name: /^Mensagens, \d+ não lidas?$/ }).click();
  await expect(nutri).toHaveURL(/\/painel\/mensagens$/);
  await expect(nutri).toHaveTitle('Mensagens');
  await expect(nutri.getByRole('heading', { level: 1, name: 'Mensagens' })).toBeVisible();
  await expect(menu.getByRole('link', { name: /^Mensagens/ })).toHaveAttribute('aria-current', 'page');
  await expect(menu.getByRole('link', { name: /Dúvidas dos pacientes/ })).toHaveCount(0);
  // as abas e o filtro, cada <nav> com o seu nome
  const abas = nutri.getByRole('navigation', { name: 'Seções de Mensagens' });
  await expect(abas.getByRole('link', { name: /^Conversas \(\d+\)$/ })).toHaveAttribute('aria-current', 'page');
  const filtro = nutri.getByRole('navigation', { name: 'Filtro das conversas' });
  await expect(filtro.getByRole('link', { name: 'Todas', exact: true })).toHaveAttribute('aria-current', 'page');
  // a conversa do paciente no topo, com "Sinal de risco" e "1 não lida", sem o texto da mensagem
  const conversa = nutri.getByRole('listitem').filter({ hasText: CHAT_PACIENTE.nome }).first();
  await expect(conversa).toContainText('Sinal de risco');
  await expect(conversa).toContainText(/\d+ não lidas?/);
  // a última da conversa da semente é a cópia do recado (CH-D68): o tipo "Recado"
  await expect(conversa).toContainText('Recado');
  await expect(nutri.locator('main')).not.toContainText('A partir de hoje você pode falar comigo por aqui');
  await filtro.getByRole('link', { name: 'Não lidas', exact: true }).click();
  await expect(nutri).toHaveURL(/\/painel\/mensagens\?filtro=nao-lidas$/);
  await expect(filtro.getByRole('link', { name: 'Não lidas', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nutri.getByRole('link', { name: new RegExp(`^${CHAT_PACIENTE.nome}`) })).toBeVisible();

  await nutri.getByRole('link', { name: 'Nova conversa', exact: true }).click();
  await expect(nutri).toHaveURL(/\/painel\/mensagens\/nova$/);
  await expect(nutri.getByRole('heading', { level: 1, name: 'Nova conversa' })).toBeVisible();
  await expect(menu.getByRole('link', { name: /^Mensagens/ })).toHaveAttribute('aria-current', 'page');
  // a busca é um formulário GET (funciona sem JS); o paciente do chat tem conta (sem "Sem acesso ao app")
  await nutri.getByLabel('Buscar paciente').fill('Chat E2E');
  await nutri.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(nutri).toHaveURL(/\/painel\/mensagens\/nova\?busca=Chat\+E2E$/);
  const linha = nutri.getByRole('link', { name: new RegExp(`^${CHAT_PACIENTE.nome}`) });
  await expect(linha).toHaveCount(1);
  await expect(linha).not.toContainText('Sem acesso ao app');
  await nutri.getByLabel('Buscar paciente').fill('zzz-ninguem');
  await nutri.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(nutri.getByText('Nenhum paciente encontrado.')).toBeVisible();
  await nutri.goBack();
  await nutri.getByRole('link', { name: new RegExp(`^${CHAT_PACIENTE.nome}`) }).click();
  await expect(nutri).toHaveURL(new RegExp(`/painel/mensagens/${UUID}$`)); // a conversa (T6b)
});

test('T6a: o menu com "Mensagens" quebra linha sem cobrir o conteúdo (1280 px e 360 px), sem rolagem lateral', async () => {
  for (const width of [1280, 360]) {
    await nutri.setViewportSize({ width, height: 800 });
    await nutri.goto('/painel/mensagens');
    const cabecalho = await nutri.locator('header').first().boundingBox();
    const conteudo = await nutri.locator('main').first().boundingBox();
    expect(cabecalho, `${width}px: cabeçalho`).not.toBeNull();
    expect(conteudo, `${width}px: conteúdo`).not.toBeNull();
    expect(cabecalho!.y + cabecalho!.height, `${width}px: o menu não cobre o conteúdo`).toBeLessThanOrEqual(conteudo!.y + 0.5);
    expect(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px: sem rolagem lateral`).toBe(true);
  }
  await nutri.setViewportSize({ width: 1280, height: 900 });
});

// ——— T6b: a conversa no painel ———

/** Abre a conversa pela "Nova conversa" (busca pelo nome) e devolve a URL dela. */
async function abrirConversa(page: Page, nome: string): Promise<string> {
  await page.goto(`/painel/mensagens/nova?busca=${encodeURIComponent(nome)}`);
  await page.getByRole('link', { name: new RegExp(`^${nome}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/painel/mensagens/${UUID}$`));
  await expect(page.getByRole('heading', { level: 1, name: nome })).toBeVisible();
  return new URL(page.url()).pathname;
}
// E2E do PR 3: a conversa tem também a região do envio com anexo (campo.tsx, revisão da T8b I8, sem tabindex); a região viva da
// situação é a que recebe o foco (tabindex=-1)
const regiaoViva = (page: Page) => page.locator('main p[role="status"][tabindex="-1"]');
const listaDeMensagens = (page: Page) => page.getByRole('list', { name: 'Mensagens' });

async function pacienteNoApp(browser: Browser, ip: string): Promise<Page> {
  const p = await entrarComo(browser, CHAT_PACIENTE_2.email, CHAT_PACIENTE_2.senha, ip);
  await expect(p).toHaveURL(/\/p\//, { timeout: ESPERA_DO_SERVIDOR }); // login + redirecionamentos (/entrar → /inicio → /p/inicio) no servidor ocupado
  return p;
}

test('T6b: axe da conversa com o "Sinal de risco" e a cópia do recado (o rótulo e o carimbo), nos três modos', async () => {
  const url = await abrirConversa(nutri, CHAT_PACIENTE.nome);
  const falhas: string[] = [];
  for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
    await escolherTema(nutri, tema);
    await nutri.emulateMedia({ colorScheme: aparelho });
    await nutri.goto(url);
    const lista = listaDeMensagens(nutri);
    await expect(lista.getByText('Sinal de risco')).toBeVisible();
    await expect(lista.locator('li[data-recado]').getByText('Recado', { exact: true })).toBeVisible();
    // o carimbo da linha, com o CRN da semente sem "CRN" repetido (RN-471 v0.4)
    await expect(lista.getByText('Nutri Chat E2E da Silva · Nutricionista · CRN-3 25025').first()).toBeVisible();
    await expect(lista).not.toContainText('CRN CRN');
    await nutri.waitForLoadState('networkidle');
    for (const v of await violacoes(nutri)) falhas.push(`${tema} conversa — ${v}`);
  }
  await nutri.emulateMedia({ colorScheme: 'light' });
  await escolherTema(nutri, 'Igual ao aparelho');
  expect(falhas).toEqual([]);
});

// antes do "Liberar": a segunda paciente ainda não tem conversa liberada nem recado
test('/code-review do PR 2 (nit 3): sem conversa liberada e sem recado, /p/mensagens volta para Hoje (a faixa também não tem o link)', async ({ browser }) => {
  const paciente = await pacienteNoApp(browser, '10.9.25.9');
  await paciente.goto('/p/mensagens');
  await expect(paciente).toHaveURL(/\/p\/inicio$/);
  await expect(paciente.getByText('Por enquanto, sua nutricionista só envia recados por aqui', { exact: false })).toHaveCount(0);
  await expect(paciente.getByRole('link', { name: /^Mensagens/ })).toHaveCount(0);
  await paciente.context().close();
});

test('T6b: liberar (erro junto ao campo, depois a forma e a confirmação) → enviar → a paciente abre o app → no painel, "Lida"', async ({ browser }) => {
  test.setTimeout(120_000);
  const url = await abrirConversa(nutri, CHAT_PACIENTE_2.nome);
  await expect(nutri.getByText(`A conversa com ${CHAT_PACIENTE_2.nome} ainda não foi liberada.`)).toBeVisible();
  await expect(nutri.getByLabel('Mensagem')).toHaveCount(0);
  await nutri.waitForLoadState('networkidle'); // o botão é do cliente: o clique antes da hidratação se perde
  const liberar = nutri.getByRole('button', { name: 'Liberar conversa' });
  await liberar.click();
  const dialogo = nutri.getByRole('dialog', { name: `Liberar a conversa com ${CHAT_PACIENTE_2.nome}?` });
  await expect(dialogo).toBeVisible();
  // Esc fecha e o foco volta ao botão
  await nutri.keyboard.press('Escape');
  await expect(dialogo).toBeHidden();
  await expect(liberar).toBeFocused();
  await liberar.click();
  await expect(dialogo.getByText('Antes do primeiro atendimento online, faça o cadastro no e-Nutricionista')).toBeVisible();
  // "Liberar" habilitado: sem a forma e a confirmação, o erro junto aos campos, com o diálogo aberto
  await dialogo.getByRole('button', { name: 'Liberar', exact: true }).click();
  await expect(dialogo.getByRole('alert')).toHaveText('Escolha como o paciente concordou e marque a confirmação.');
  await expect(dialogo.getByLabel('Como o paciente (ou o responsável legal) concordou?')).toHaveAttribute('aria-invalid', 'true');
  await dialogo.getByLabel('Como o paciente (ou o responsável legal) concordou?').selectOption({ label: 'Aceite por escrito (mensagem ou e-mail)' });
  await dialogo.getByLabel(/deu ciência e concordou com o TCLE de telenutrição/).check();
  await dialogo.getByRole('button', { name: 'Liberar', exact: true }).click();
  await expect(nutri).toHaveURL(new RegExp(`${url}\\?ok=liberada&r=[0-9a-f]{8}$`));
  await expect(regiaoViva(nutri)).toHaveText('Conversa liberada.');
  await expect(regiaoViva(nutri)).toBeFocused();
  await expect(nutri.getByText(/^Liberada em \d{2}\/\d{2}\/\d{4} \(aceite por escrito\)$/)).toBeVisible();

  // enviar: a mensagem entra na lista com "Enviada", o campo fica vazio e com o foco
  const texto = `Olá! Pode me escrever por aqui. ${Date.now()}`;
  await nutri.getByLabel('Mensagem').fill(texto);
  await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
  const minha = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
  await expect(minha).toBeVisible();
  await expect(minha).toContainText('Enviada');
  await expect(nutri.getByLabel('Mensagem')).toHaveValue('');
  await expect(nutri.getByLabel('Mensagem')).toBeFocused();

  // a paciente abre o app (/p/mensagens, T7) e lê
  const paciente = await pacienteNoApp(browser, '10.9.25.6');
  await paciente.goto('/p/mensagens');
  await expect(paciente.getByText(texto)).toBeVisible();
  await paciente.context().close();
  await nutri.goto(url);
  await expect(listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto })).toContainText('Lida');
});

test('T6b: mensagem nova com a tela aberta — em 15 s a região viva anuncia; "Mostrar novas mensagens" leva o foco à primeira nova', async ({ browser }) => {
  test.setTimeout(120_000);
  await nutri.clock.install();
  const url = await abrirConversa(nutri, CHAT_PACIENTE_2.nome);
  await nutri.waitForLoadState('networkidle');
  await expect(regiaoViva(nutri)).toHaveText('');
  const paciente = await pacienteNoApp(browser, '10.9.25.6');
  await paciente.goto('/p/mensagens');
  const texto = `Obrigada! Tenho uma dúvida. ${Date.now()}`;
  await paciente.getByLabel('Escreva sua mensagem').fill(texto);
  await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(paciente.getByText(texto)).toBeVisible();
  await paciente.context().close();
  // nada do texto chega ao painel antes do toque
  await nutri.clock.runFor(15_000);
  await expect(regiaoViva(nutri)).toHaveText('Nova mensagem de Paciente.');
  await expect(nutri.getByText(texto)).toHaveCount(0);
  await expect(nutri).toHaveURL(new RegExp(`${url}$`));
  await nutri.getByRole('button', { name: 'Mostrar novas mensagens' }).click();
  const nova = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
  await expect(nova).toBeVisible();
  await expect(nova).toBeFocused();
});

test('T6b: sem JavaScript, a conversa abre, mostra as mensagens e envia texto (RNF-443)', async ({ browser }) => {
  const url = await abrirConversa(nutri, CHAT_PACIENTE_2.nome);
  const semJs = await browser.newContext({
    storageState: await nutri.context().storageState(),
    javaScriptEnabled: false,
    viewport: { width: 1280, height: 900 },
    extraHTTPHeaders: { 'x-forwarded-for': '10.9.25.7' },
  });
  const page = await semJs.newPage();
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: CHAT_PACIENTE_2.nome })).toBeVisible();
  await expect(listaDeMensagens(page).locator('li[data-mensagem]').first()).toBeVisible();
  const texto = `Enviada sem JavaScript ${Date.now()}`;
  await page.getByLabel('Mensagem').fill(texto);
  await page.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${url}$`));
  await expect(listaDeMensagens(page).getByText(texto)).toBeVisible();
  await semJs.close();
});

// ——— Rodada da T6b (revisão de interface: C1, I1, I4) ———

test('rodada T6b (C1): o rascunho fica no campo quando chega mensagem nova e a tela refaz; o foco vai à primeira nova e, depois de enviar, volta ao campo', async ({ browser }) => {
  test.setTimeout(120_000);
  await nutri.clock.install().catch(() => undefined); // já instalado pelo teste da mensagem nova com a tela aberta
  await abrirConversa(nutri, CHAT_PACIENTE_2.nome);
  await nutri.waitForLoadState('networkidle');
  const campo = nutri.getByLabel('Mensagem');
  const rascunho = `Rascunho que não pode sumir ${Date.now()}`;
  await campo.fill(rascunho);
  const paciente = await pacienteNoApp(browser, '10.9.25.8');
  await paciente.goto('/p/mensagens');
  const texto = `Mais uma dúvida ${Date.now()}`;
  await paciente.getByLabel('Escreva sua mensagem').fill(texto);
  await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(paciente.getByText(texto)).toBeVisible();
  await paciente.context().close();
  await nutri.clock.runFor(15_000);
  await expect(regiaoViva(nutri)).toHaveText('Nova mensagem de Paciente.');
  await nutri.getByRole('button', { name: 'Mostrar novas mensagens' }).click();
  const nova = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
  await expect(nova).toBeFocused();
  // a primeira nova não fica sob o rodapé sticky (WCAG 2.4.11)
  const caixaNova = (await nova.boundingBox())!;
  const rodape = (await nutri.locator('#rodape-da-conversa').boundingBox())!;
  expect(caixaNova.y + caixaNova.height).toBeLessThanOrEqual(rodape.y + 1);
  await expect(campo).toHaveValue(rascunho); // a tela refez e o rascunho ficou
  await expect(regiaoViva(nutri)).toHaveText('');
  // enviar: o campo esvazia e recebe o foco de volta
  await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(listaDeMensagens(nutri).getByText(rascunho)).toBeVisible();
  await expect(campo).toHaveValue('');
  await expect(campo).toBeFocused();
});

test('rodada T6c (minor 4 da T6b): a 400 px, a última mensagem fica acima do rodapé sticky ao abrir a conversa', async () => {
  await nutri.setViewportSize({ width: 400, height: 800 });
  try {
    await abrirConversa(nutri, CHAT_PACIENTE.nome);
    await nutri.waitForLoadState('networkidle');
    const ultima = (await listaDeMensagens(nutri).locator('li[data-mensagem]').last().boundingBox())!;
    const rodape = (await nutri.locator('#rodape-da-conversa').boundingBox())!;
    expect(ultima.y + ultima.height, 'a última mensagem não fica sob o rodapé').toBeLessThanOrEqual(rodape.y + 1);
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 900 });
  }
});

test('onda final do PR 3 (revisor-interface I2): a 400×640, com o rodapé crescido pela prévia do anexo, a primeira nova focada termina acima do rodapé', async ({ browser }) => {
  test.setTimeout(120_000);
  await nutri.setViewportSize({ width: 400, height: 640 });
  try {
    await nutri.clock.install().catch(() => undefined); // já instalado pelos testes da mensagem nova
    await abrirConversa(nutri, CHAT_PACIENTE_2.nome);
    await nutri.waitForLoadState('networkidle');
    await nutri.getByLabel('Mensagem').fill('Rascunho com anexo escolhido');
    await nutri.getByLabel('Anexar arquivo').setInputFiles({ name: 'cardapio.png', mimeType: 'image/png', buffer: PNG_E2E() });
    await expect(nutri.getByRole('button', { name: 'Remover anexo' })).toBeVisible();
    // a variável acompanha a altura real do rodapé (com a prévia), não a reserva fixa
    const rodapeAntes = (await nutri.locator('#rodape-da-conversa').boundingBox())!;
    const variavel = await nutri.locator('main').evaluate((m) => parseFloat(getComputedStyle(m).getPropertyValue('--rodape')));
    expect(variavel).toBeGreaterThanOrEqual(rodapeAntes.height);
    expect(variavel).toBeLessThan(rodapeAntes.height + 20);
    const paciente = await pacienteNoApp(browser, '10.9.25.71');
    await paciente.goto('/p/mensagens');
    const texto = `Mensagem com o rodapé alto ${Date.now()}`;
    await paciente.getByLabel('Escreva sua mensagem').fill(texto);
    await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(paciente.getByText(texto)).toBeVisible();
    await paciente.context().close();
    await nutri.clock.runFor(15_000);
    await nutri.getByRole('button', { name: 'Mostrar novas mensagens' }).click();
    const nova = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
    await expect(nova).toBeFocused();
    const caixa = (await nova.boundingBox())!;
    const rodape = (await nutri.locator('#rodape-da-conversa').boundingBox())!;
    expect(caixa.y + caixa.height, 'o item focado não fica sob o rodapé crescido (WCAG 2.4.11)').toBeLessThanOrEqual(rodape.y + 1);
  } finally {
    await nutri.getByRole('button', { name: 'Remover anexo' }).click().catch(() => undefined);
    await nutri.setViewportSize({ width: 1280, height: 900 });
  }
});

test('rodada T6b (I4): rede caída no envio — "Não foi possível enviar. Tente de novo." junto ao campo e o rascunho continua', async () => {
  await abrirConversa(nutri, CHAT_PACIENTE_2.nome);
  await nutri.waitForLoadState('networkidle');
  const campo = nutri.getByLabel('Mensagem');
  const rascunho = `Escrito sem rede ${Date.now()}`;
  await campo.fill(rascunho);
  await nutri.context().setOffline(true);
  try {
    await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(nutri.locator('#erro-mensagem')).toHaveText('Não foi possível enviar. Tente de novo.');
    await expect(campo).toHaveValue(rascunho);
    await expect(nutri.getByRole('heading', { level: 1, name: CHAT_PACIENTE_2.nome })).toBeVisible(); // nada de error boundary
  } finally {
    await nutri.context().setOffline(false);
  }
  await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(listaDeMensagens(nutri).getByText(rascunho)).toBeVisible();
  await expect(campo).toHaveValue('');
  await expect(nutri.locator('textarea#texto-mensagem')).toHaveCount(1); // o textarea velho não fica no formulário
});

test('rodada T6b (I1): pausar → retomar — cada retorno é anunciado na região viva, que recebe o foco sem rolar a tela', async () => {
  const url = await abrirConversa(nutri, CHAT_PACIENTE_2.nome);
  await nutri.waitForLoadState('networkidle');
  await nutri.getByRole('button', { name: 'Pausar conversa' }).click();
  const pausar = nutri.getByRole('dialog', { name: 'Pausar conversa' });
  await expect(pausar).toContainText('Combine com o paciente como o acompanhamento continua.');
  await expect(pausar.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await pausar.getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect(nutri).toHaveURL(new RegExp(`${url}\\?ok=pausada&r=[0-9a-f]{8}$`));
  await expect(regiaoViva(nutri)).toHaveText('Conversa pausada.');
  await expect(regiaoViva(nutri)).toBeFocused();
  await expect(nutri.getByText('Conversa pausada', { exact: true })).toBeVisible();
  await expect(nutri.getByLabel('Mensagem')).toHaveCount(0);
  const rolagemAntes = await nutri.evaluate(() => window.scrollY);
  await nutri.getByRole('button', { name: 'Retomar conversa' }).click();
  await expect(nutri).toHaveURL(new RegExp(`${url}\\?ok=retomada&r=[0-9a-f]{8}$`));
  await expect(regiaoViva(nutri)).toHaveText('Conversa retomada.');
  await expect(regiaoViva(nutri)).toBeFocused();
  expect(Math.abs((await nutri.evaluate(() => window.scrollY)) - rolagemAntes)).toBeLessThan(400);
  await expect(nutri.getByLabel('Mensagem')).toBeVisible();
});

// ——— T6c: configuração e ficha ———

test('T6c: "Atendimento por mensagens" pelo hub — erro de sobreposição junto à faixa, salvar e ver o resumo no app (T7)', async ({ browser }) => {
  test.setTimeout(120_000);
  await nutri.goto('/painel/configuracoes');
  await nutri.getByRole('link', { name: /^Atendimento por mensagens/ }).click();
  await expect(nutri).toHaveURL(/\/painel\/configuracoes\/mensagens$/);
  await expect(nutri.getByRole('heading', { level: 1, name: 'Atendimento por mensagens' })).toBeVisible();
  await nutri.waitForLoadState('networkidle'); // "Acrescentar faixa" é do cliente
  await nutri.getByLabel('Mostrar horário de atendimento aos pacientes').check();
  const segunda = nutri.getByRole('group', { name: 'Segunda' });
  // o próprio estado: tira as faixas da segunda que outra execução deixou; num banco limpo, cria uma antes, para a
  // remoção (e o foco no "Acrescentar faixa" que ela deixa) acontecer sempre
  if ((await segunda.getByRole('button', { name: /^Remover faixa 1 de Segunda$/ }).count()) === 0) await segunda.getByRole('button', { name: 'Acrescentar faixa' }).click();
  while ((await segunda.getByRole('button', { name: /^Remover faixa 1 de Segunda$/ }).count()) > 0) await segunda.getByRole('button', { name: 'Remover faixa 1 de Segunda' }).click();
  await expect(segunda.getByRole('button', { name: 'Acrescentar faixa' })).toBeFocused(); // rodada da T6c (I2): sem faixa, o foco no botão
  await segunda.getByRole('button', { name: 'Acrescentar faixa' }).click();
  await expect(segunda.getByLabel('Segunda, faixa 1, das')).toBeFocused(); // I2: o "Das" da faixa nova
  await segunda.getByLabel('Segunda, faixa 1, das').selectOption({ label: '09:00' });
  await segunda.getByLabel('Segunda, faixa 1, às').selectOption({ label: '18:00' });
  await segunda.getByRole('button', { name: 'Acrescentar faixa' }).click();
  await segunda.getByLabel('Segunda, faixa 2, das').selectOption({ label: '17:00' });
  await segunda.getByLabel('Segunda, faixa 2, às').selectOption({ label: '24:00' });
  await nutri.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(segunda.getByRole('alert')).toHaveText('As faixas do mesmo dia não podem se sobrepor.');
  // rodada da T6c (I1): o foco vai à faixa com erro, rolada para a tela
  await expect(segunda.getByLabel('Segunda, faixa 2, das')).toBeFocused();
  await expect(segunda.getByLabel('Segunda, faixa 2, das')).toBeInViewport();
  await expect(segunda.getByLabel('Segunda, faixa 2, das')).toHaveAttribute('aria-invalid', 'true');
  // o que foi escolhido continua na tela; remove a faixa que sobrepõe e salva
  await expect(segunda.getByLabel('Segunda, faixa 1, das')).toHaveValue('540');
  await segunda.getByRole('button', { name: 'Remover faixa 2 de Segunda' }).click();
  await expect(segunda.getByLabel('Segunda, faixa 1, das')).toBeFocused(); // I2: a vizinha
  await nutri.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(nutri).toHaveURL(/\?ok=salva&r=[0-9a-f]{8}$/);
  await expect(nutri.locator('main p[role="status"]')).toHaveText('Configuração salva.');
  await expect(nutri.locator('main p[role="status"]')).toBeInViewport(); // re-revisão da T7: o aviso à vista
  await expect(nutri.locator('main p[role="status"]')).toBeFocused(); // I3: a região sempre montada recebe o foco
  await expect(nutri.getByLabel('Segunda, faixa 1, às')).toHaveValue('1080');
  // a paciente vê o resumo no app (/p/mensagens, T7)
  const paciente = await entrarComo(browser, CHAT_PACIENTE.email, CHAT_PACIENTE.senha, '10.9.25.16');
  await expect(paciente).toHaveURL(/\/p\//, { timeout: ESPERA_DO_SERVIDOR }); // o login termina antes do goto (sem isso o goto cai em /entrar)
  await paciente.goto('/p/mensagens');
  await expect(paciente.getByText(/^Horário de atendimento por mensagens: .*9h às 18h\.$/)).toBeVisible();
  await paciente.context().close();
});

test('rodada T6c (I4): rede caída ao salvar — "Não foi possível salvar. Tente de novo." e as faixas escolhidas continuam na tela', async () => {
  await nutri.goto('/painel/configuracoes/mensagens');
  await nutri.waitForLoadState('networkidle');
  const sabado = nutri.getByRole('group', { name: 'Sábado' });
  await sabado.getByRole('button', { name: 'Acrescentar faixa' }).click();
  const n = await sabado.locator('select[name="inicio-6"]').count();
  await sabado.getByLabel(`Sábado, faixa ${n}, das`).selectOption({ label: '07:15' });
  await nutri.context().setOffline(true);
  try {
    await nutri.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(nutri.getByRole('alert').filter({ hasText: 'Não foi possível salvar. Tente de novo.' })).toBeVisible();
    await expect(sabado.getByLabel(`Sábado, faixa ${n}, das`)).toHaveValue('435');
  } finally {
    await nutri.context().setOffline(false);
  }
});

test('T6c: axe de "Atendimento por mensagens" com faixas e o erro na tela, nos três modos', async () => {
  const falhas: string[] = [];
  for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
    await escolherTema(nutri, tema);
    await nutri.emulateMedia({ colorScheme: aparelho });
    await nutri.goto('/painel/configuracoes/mensagens');
    await nutri.waitForLoadState('networkidle');
    // rodada da T6c (minor 3): o Domingo, que nenhum outro teste usa — uma faixa com o fim antes do início, sem salvar nada
    const domingo = nutri.getByRole('group', { name: 'Domingo' });
    await domingo.getByRole('button', { name: 'Acrescentar faixa' }).click();
    const n = await domingo.locator('select[name="inicio-0"]').count();
    await domingo.getByLabel(`Domingo, faixa ${n}, das`).selectOption({ label: '10:00' });
    await domingo.getByLabel(`Domingo, faixa ${n}, às`).selectOption({ label: '09:00' });
    await nutri.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(domingo.getByRole('alert')).toBeVisible();
    for (const v of await violacoes(nutri)) falhas.push(`${tema} /painel/configuracoes/mensagens — ${v}`);
  }
  await nutri.emulateMedia({ colorScheme: 'light' });
  await escolherTema(nutri, 'Igual ao aparelho');
  expect(falhas).toEqual([]);
});

test('T6c: a seção "Mensagens" no Início da ficha — "{n} não lidas", os itens sem o texto, "Ver todos" e "Enviar mensagem" em Outros', async () => {
  await nutri.goto(`/painel/pacientes?busca=${encodeURIComponent(CHAT_PACIENTE_2.nome)}`);
  await nutri.getByRole('link', { name: CHAT_PACIENTE_2.nome, exact: true }).click();
  await expect(nutri).toHaveURL(new RegExp(`/painel/pacientes/${UUID}$`));
  const id = /\/painel\/pacientes\/([0-9a-f-]{36})$/.exec(new URL(nutri.url()).pathname)![1];
  const secao = nutri.locator('details').filter({ has: nutri.getByRole('heading', { name: /^Mensagens \(\d+ não lidas?\)$/ }) });
  await expect(secao).toBeVisible();
  await expect(secao.getByRole('link', { name: /^Mensagem (do paciente|enviada)/ }).first()).toBeVisible();
  await expect(secao).not.toContainText('Pode me escrever por aqui');
  await expect(secao.getByRole('link', { name: 'Ver todos: Mensagens' })).toHaveAttribute('href', `/painel/mensagens/${id}`);
  await nutri.getByRole('button', { name: 'Adicionar ao prontuário' }).click();
  const dialogo = nutri.getByRole('dialog', { name: 'Adicionar ao prontuário' });
  await expect(dialogo.getByRole('heading', { name: 'Outros' })).toBeVisible();
  await expect(dialogo.getByRole('link', { name: 'Enviar mensagem' })).toHaveAttribute('href', `/painel/mensagens/${id}`);
  await nutri.keyboard.press('Escape');
});

// ——— T7: a conversa no app (/p/mensagens). Bloco de IP: 10.9.25.20 a 10.9.25.39 — a primeira paciente do chat .20 (a
// faixa, o envio e o "Lida"), .21 (sinal de risco), .22 (400 px e axe), .23 (sem rede), .24 (sem JavaScript), .25 (mensagem
// nova com a tela aberta); rodada da T7: .26 (a nutricionista do consultório principal) e .27 (a paciente com plano
// guardado); re-revisão: .28 (recusa com risco a 400×600) e .29 (?antes= no app); .30 (a rede volta sem recarregar);
// /code-review do PR 2: .31 (o "Lida" e o envio na página ?antes=) e .32 (duas nutricionistas) ———

const NO_APP = { campo: 'Escreva sua mensagem', urgencia: 'Este canal não é para urgências. Em caso de urgência, ligue para o SAMU no 192 ou vá ao pronto-socorro mais próximo.' };
const listaDoApp = (page: Page) => page.getByRole('list', { name: 'Mensagens' });
const regiaoDoApp = (page: Page) => page.locator('#regiao-da-conversa');

async function primeiraPacienteNoApp(browser: Browser, ip: string, opcoes: Parameters<Browser['newContext']>[0] = {}): Promise<Page> {
  const p = await entrarComo(browser, CHAT_PACIENTE.email, CHAT_PACIENTE.senha, ip, opcoes);
  await expect(p).toHaveURL(/\/p\//, { timeout: ESPERA_DO_SERVIDOR });
  return p;
}
/** A nutricionista do chat escreve à primeira paciente pela conversa do painel (a T6b já cobre a tela). */
async function nutriEscreve(texto: string): Promise<string> {
  const url = await abrirConversa(nutri, CHAT_PACIENTE.nome);
  await nutri.waitForLoadState('networkidle');
  await nutri.getByLabel('Mensagem').fill(texto);
  await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
  const enviada = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
  await expect(enviada).toBeVisible();
  await expect(enviada).toBeInViewport(); // rodada da T7 (I3): depois de enviar, a tela rola até a nova (painel)
  return url;
}

test('T7: a paciente abre pelo atalho de Hoje (contador "1"), vê o cabeçalho e o aviso, envia ("Você", "Enviada"); a faixa volta a "Mensagens"; no painel, aberta → no app, "Lida"', async ({ browser }) => {
  test.setTimeout(120_000);
  // rodada da T7 (I4): sem depender da ordem — a paciente lê tudo antes, e só a mensagem deste teste fica não lida
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.20');
  await paciente.goto('/p/mensagens');
  await expect(paciente.getByRole('heading', { level: 1, name: 'Mensagens' })).toBeVisible();
  const daNutri = `Bom dia! Como foi a semana? ${Date.now()}`;
  const url = await nutriEscreve(daNutri);
  await paciente.goto('/p/inicio');
  const link = paciente.getByRole('link', { name: 'Mensagens, 1 não lida' });
  await expect(link).toHaveText('1'); // Proposta B: o ícone com o contador (o nome acessível é o de antes)
  await link.click();
  await expect(paciente).toHaveURL(/\/p\/mensagens$/);
  await expect(paciente.getByRole('heading', { level: 1, name: 'Mensagens' })).toBeVisible();
  await expect(paciente.getByText('Conversa com Nutri Chat E2E da Silva, nutricionista, CRN-3 25025', { exact: true })).toBeVisible();
  await expect(paciente.getByText(NO_APP.urgencia)).toBeVisible();
  await expect(paciente.getByRole('link', { name: 'Voltar para Hoje' })).toHaveAttribute('href', '/p/inicio');
  const dela = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: daNutri });
  await expect(dela).toContainText('Nutri Chat E2E da Silva · Nutricionista · CRN-3 25025');
  await expect(listaDoApp(paciente).locator('li[data-mensagem]').last()).toBeInViewport(); // abre no fim (I3)
  await expect(listaDoApp(paciente)).not.toContainText('CRN CRN');
  // o recado da semente, com o rótulo do consultório
  await expect(listaDoApp(paciente).locator('li[data-recado]').first()).toContainText('Recado do consultório · Nutri Chat E2E da Silva · Nutricionista · CRN-3 25025');
  // enviar: "Você" e "Enviada"; o campo esvazia e fica com o foco
  await paciente.waitForLoadState('networkidle');
  const texto = `Foi boa, obrigada! ${Date.now()}`;
  const campo = paciente.getByLabel(NO_APP.campo);
  await campo.fill(texto);
  await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
  const minha = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: texto });
  await expect(minha).toContainText('Enviada');
  await expect(minha).toContainText('Você');
  await expect(minha).toBeInViewport(); // depois de enviar, a nova à vista acima do rodapé (I3)
  await expect(campo).toHaveValue('');
  await expect(campo).toBeFocused();
  // de volta a Hoje: o link sem número (a conversa já foi lida)
  await paciente.getByRole('link', { name: 'Voltar para Hoje' }).click();
  await expect(paciente.getByRole('link', { name: 'Mensagens', exact: true })).toBeVisible();
  // a nutricionista abre a conversa; no app, "Lida"
  await nutri.goto(url);
  await expect(listaDeMensagens(nutri).getByText(texto)).toBeVisible();
  await expect(listaDeMensagens(nutri).locator('li[data-mensagem]').last()).toBeInViewport(); // o painel abre no fim (I3)
  await paciente.goto('/p/mensagens');
  await expect(listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: texto })).toContainText('Lida');
  await paciente.context().close();
});

test('T7: sinal de risco — o socorro de sintoma agudo logo abaixo da mensagem (com o foco), o de emergência com o CVV; a mensagem chega ao painel com o selo', async ({ browser }) => {
  test.setTimeout(120_000);
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.21');
  await paciente.goto('/p/mensagens');
  await paciente.waitForLoadState('networkidle');
  const sufixo = Date.now();
  await paciente.getByLabel(NO_APP.campo).fill(`estou com dor no peito e falta de ar ${sufixo}`);
  await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
  const agudo = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: `falta de ar ${sufixo}` });
  const socorro = agudo.locator('[data-socorro]');
  await expect(socorro).toContainText('Esses sinais precisam de atendimento médico agora.');
  await expect(socorro).not.toContainText('CVV');
  await expect(socorro).toBeFocused();
  await expect(socorro.getByRole('link', { name: '192' })).toHaveAttribute('href', 'tel:192');
  await paciente.getByLabel(NO_APP.campo).fill(`não aguento mais, quero sumir ${sufixo}`);
  await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
  const emergencia = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: `quero sumir ${sufixo}` }).locator('[data-socorro]');
  await expect(emergencia).toContainText('ligue para o CVV no 188');
  await paciente.context().close();
  await abrirConversa(nutri, CHAT_PACIENTE.nome);
  await expect(listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: `falta de ar ${sufixo}` })).toContainText('Sinal de risco');
});

test('T7: 400 px sem rolagem lateral, alvos de 44 px no rodapé; axe de /p/mensagens (risco, socorro e recado na tela) no claro e no escuro', async ({ browser }) => {
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.22', { viewport: { width: 400, height: 800 } });
  const falhas: string[] = [];
  for (const esquema of ['light', 'dark'] as const) {
    await paciente.emulateMedia({ colorScheme: esquema });
    await paciente.goto('/p/mensagens');
    await expect(listaDoApp(paciente).locator('[data-socorro]').first()).toBeVisible();
    await expect(listaDoApp(paciente).locator('li[data-recado]').first()).toBeVisible();
    await paciente.waitForLoadState('networkidle');
    expect(await paciente.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), esquema).toBe(true);
    for (const v of await violacoes(paciente)) falhas.push(`${esquema} /p/mensagens — ${v}`);
  }
  const enviar = (await paciente.getByRole('button', { name: 'Enviar', exact: true }).boundingBox())!;
  expect(enviar.height).toBeGreaterThanOrEqual(44);
  const voltar = (await paciente.getByRole('link', { name: 'Voltar para Hoje' }).boundingBox())!;
  expect(voltar.height).toBeGreaterThanOrEqual(44);
  await paciente.goto('/p/inicio');
  const link = (await paciente.getByRole('link', { name: /^Mensagens/ }).boundingBox())!;
  expect(link.height).toBeGreaterThanOrEqual(44);
  expect(await paciente.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await paciente.context().close();
  expect(falhas).toEqual([]);
});

// Layout B (conversa do paciente, PR 2 de 2): os estados novos da conversa — "Visto" (a nutricionista abriu a conversa),
// os balões agrupados com o avatar, o recado em destaque, o socorro, o campo com "+", câmera e o botão redondo, e a prévia
// da foto escolhida — no laço de acessibilidade do portal: claro e escuro, 1280 e 360 px; sem rolagem lateral e alvos de 44 px.
// Bloco de IP: .33.
test('layout B: estados da conversa (visto, grupos, recado, socorro, campo e prévia da foto) — axe, 44 px e sem rolagem lateral, claro e escuro, 1280 e 360 px', async ({ browser }) => {
  test.setTimeout(180_000);
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.33');
  await abrirConversa(nutri, CHAT_PACIENTE.nome); // a nutricionista abre a conversa: o marcador dela vira o "Visto"
  const falhas: string[] = [];
  for (const largura of [1280, 360] as const) {
    await paciente.setViewportSize({ width: largura, height: largura === 360 ? 740 : 900 });
    for (const esquema of ['light', 'dark'] as const) {
      const quando = `${largura}px ${esquema}`;
      await paciente.emulateMedia({ colorScheme: esquema });
      await paciente.goto('/p/mensagens');
      await paciente.waitForLoadState('networkidle');
      await expect(listaDoApp(paciente).locator('li[data-recado]').first()).toBeVisible();
      await expect(listaDoApp(paciente).locator('[data-socorro]').first()).toBeVisible();
      await expect(listaDoApp(paciente).getByText('Visto', { exact: true }).first()).toBeVisible();
      expect(await paciente.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${quando}: sem rolagem lateral`).toBe(true);
      for (const v of await violacoes(paciente)) falhas.push(`${quando} /p/mensagens — ${v}`);
      // alvos de toque: voltar, "+", câmera e enviar
      for (const alvo of [paciente.getByRole('link', { name: 'Voltar para Hoje' }), paciente.getByRole('button', { name: 'Enviar', exact: true }), paciente.locator('label:has(input#foto-mensagem)'), paciente.locator('label:has-text("Tirar foto")')]) {
        const caixa = (await alvo.boundingBox())!;
        expect(caixa.height, `${quando}: alvo de 44 px`).toBeGreaterThanOrEqual(44);
        expect(caixa.width, `${quando}: alvo de 44 px`).toBeGreaterThanOrEqual(44);
      }
      // a foto escolhida: a prévia ("Remover foto") no lugar do "+" e da câmera
      await paciente.getByLabel('Enviar foto').setInputFiles({ name: 'prato.png', mimeType: 'image/png', buffer: PNG_E2E() });
      await expect(paciente.getByRole('button', { name: 'Remover foto' })).toBeVisible();
      expect(await paciente.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${quando}: com a prévia, sem rolagem lateral`).toBe(true);
      for (const v of await violacoes(paciente)) falhas.push(`${quando} /p/mensagens com a prévia — ${v}`);
      await paciente.getByRole('button', { name: 'Remover foto' }).click();
    }
  }
  await paciente.context().close();
  expect(falhas).toEqual([]);
});

test('T7: sem rede — "Sem conexão. Escreva quando voltar." na região, campo e botão desabilitados com o texto preservado; recarregar sem rede mostra o aviso, nunca o plano', async ({ browser }) => {
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.23');
  await paciente.goto('/p/mensagens');
  await paciente.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await paciente.waitForLoadState('networkidle');
  const campo = paciente.getByLabel(NO_APP.campo);
  const rascunho = `Escrevendo no metrô ${Date.now()}`;
  await campo.fill(rascunho);
  await expect(regiaoDoApp(paciente)).toHaveText('');
  await paciente.context().setOffline(true);
  try {
    await expect(regiaoDoApp(paciente)).toHaveText('Sem conexão. Escreva quando voltar.');
    await expect(campo).toBeDisabled();
    await expect(campo).toHaveValue(rascunho);
    await expect(paciente.getByRole('button', { name: 'Enviar', exact: true })).toBeDisabled();
    // a navegação sem rede: o service worker responde a página do aviso (nada guardado, nunca o plano)
    await paciente.goto('/p/mensagens');
    await expect(paciente.getByRole('status').filter({ hasText: 'Sem conexão. Escreva quando voltar.' })).toBeVisible();
    await expect(paciente.getByText('Offline — exibindo última versão')).toHaveCount(0);
    await expect(paciente.getByRole('heading', { name: 'Plano de hoje' })).toHaveCount(0);
    expect(await paciente.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat().filter((u) => u.includes('/p/mensagens')))).toEqual([]);
  } finally {
    await paciente.goto('about:blank');
    await paciente.context().setOffline(false);
  }
  // a rede voltou: a conversa abre de novo
  await paciente.goto('/p/mensagens');
  await expect(paciente.getByLabel(NO_APP.campo)).toBeEnabled();
  await paciente.context().close();
});

test('T7: sem JavaScript, a conversa abre, mostra as mensagens e envia texto (RNF-443)', async ({ browser }) => {
  const comJs = await primeiraPacienteNoApp(browser, '10.9.25.24');
  await comJs.goto('/p/mensagens');
  const semJs = await browser.newContext({ storageState: await comJs.context().storageState(), javaScriptEnabled: false, extraHTTPHeaders: { 'x-forwarded-for': '10.9.25.24' } });
  await comJs.context().close();
  const page = await semJs.newPage();
  await page.goto('/p/mensagens');
  await expect(page.getByRole('heading', { level: 1, name: 'Mensagens' })).toBeVisible();
  await expect(listaDoApp(page).locator('li[data-mensagem]').first()).toBeVisible();
  const texto = `Enviada do app sem JavaScript ${Date.now()}`;
  await page.getByLabel(NO_APP.campo).fill(texto);
  await page.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(page).toHaveURL(/\/p\/mensagens$/);
  await expect(listaDoApp(page).getByText(texto)).toBeVisible();
  await semJs.close();
});

test('T7: mensagem nova com a tela aberta — em 15 s "Nova mensagem da sua nutricionista." sem o texto; "Mostrar novas mensagens" leva o foco à nova e o rascunho fica', async ({ browser }) => {
  test.setTimeout(120_000);
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.25');
  await paciente.clock.install();
  await paciente.goto('/p/mensagens');
  await paciente.waitForLoadState('networkidle');
  const rascunho = `Rascunho do app ${Date.now()}`;
  await paciente.getByLabel(NO_APP.campo).fill(rascunho);
  const daNutri = `Lembrete: traga os exames ${Date.now()}`;
  await nutriEscreve(daNutri);
  await paciente.clock.runFor(15_000);
  await expect(regiaoDoApp(paciente)).toHaveText('Nova mensagem da sua nutricionista.');
  await expect(paciente.getByText(daNutri)).toHaveCount(0);
  await paciente.getByRole('button', { name: 'Mostrar novas mensagens' }).click();
  const nova = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: daNutri });
  await expect(nova).toBeFocused();
  await expect(paciente.getByLabel(NO_APP.campo)).toHaveValue(rascunho);
  await expect(regiaoDoApp(paciente)).toHaveText('');
  await paciente.context().close();
});

test('rodada T7 (I4): paciente com o plano guardado no aparelho — sem rede, /p/mensagens mostra o aviso e nunca o plano', async ({ browser }) => {
  test.setTimeout(180_000);
  // o consultório principal do E2E: a paciente nova tem plano publicado e a cópia guardada (o chat não importa aqui)
  const principal = await entrarComo(browser, 'nutri-e2e@nutridebby.test', 'Nutri2026segura', '10.9.25.26');
  await expect(principal).toHaveURL(/\/painel$/);
  const p = await pacienteNoPortal(browser, principal, '10.9.25.27');
  await publicarPlanoSimples(principal, p.prontuario);
  await principal.context().close();
  await p.page.goto('/p/inicio');
  await p.page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await p.page.getByRole('navigation', { name: 'Seções' }).getByRole('link', { name: 'Plano' }).click();
  await expect(p.page.getByRole('heading', { name: /Almoço · 12:00/ })).toBeVisible();
  await expect.poll(() => entradasDoPlano(p.page)).toBe(1);
  await p.page.context().setOffline(true);
  try {
    // a cópia existe: outra rota do portal cai nela…
    await p.page.goto('/p/inicio');
    await expect(p.page.getByRole('heading', { name: /Almoço · 12:00/ })).toBeVisible();
    // …mas a conversa nunca: o aviso, sem o plano e sem o selo da cópia
    await p.page.goto('/p/mensagens');
    await expect(p.page.getByRole('status').filter({ hasText: 'Sem conexão. Escreva quando voltar.' })).toBeVisible();
    await expect(p.page.getByText('Este canal não é para urgências.', { exact: false })).toBeVisible();
    await expect(p.page.getByRole('heading', { name: /Almoço · 12:00/ })).toHaveCount(0);
    await expect(p.page.getByText('Offline — exibindo última versão')).toHaveCount(0);
  } finally {
    await p.page.goto('about:blank');
    await p.page.context().setOffline(false);
  }
  await p.page.context().close();
});

test('re-revisão T7 (2): "Ver mensagens anteriores" (?antes=) fica no topo — nem o painel nem o app rolam até o fim', async ({ browser }) => {
  test.setTimeout(240_000);
  // mensagens suficientes para haver anteriores (50 por página)
  const url = await abrirConversa(nutri, CHAT_PACIENTE.nome);
  await nutri.waitForLoadState('networkidle');
  for (let i = 0; i < 55; i++) {
    await nutri.getByLabel('Mensagem').fill(`Anterior ${i} ${Date.now()}`);
    await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(nutri.getByLabel('Mensagem')).toHaveValue('');
  }
  await nutri.goto(url);
  await nutri.getByRole('link', { name: 'Ver mensagens anteriores' }).click();
  await expect(nutri).toHaveURL(new RegExp(`${url}\\?antes=${UUID}$`));
  await nutri.waitForLoadState('networkidle');
  expect(await nutri.evaluate(() => window.scrollY)).toBe(0);
  await expect(listaDeMensagens(nutri).locator('li[data-mensagem]').first()).toBeInViewport();
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.29');
  await paciente.goto('/p/mensagens');
  await paciente.getByRole('link', { name: 'Ver mensagens anteriores' }).click();
  await expect(paciente).toHaveURL(new RegExp(`/p/mensagens\\?antes=${UUID}$`));
  await paciente.waitForLoadState('networkidle');
  expect(await paciente.evaluate(() => window.scrollY)).toBe(0);
  await expect(listaDoApp(paciente).locator('li[data-mensagem]').first()).toBeInViewport();
  await paciente.context().close();
});

test('re-revisão T7: recusa com sinal de risco a 400×600 — o erro e o socorro à vista com o rodapé crescido', async ({ browser }) => {
  test.setTimeout(120_000);
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.28', { viewport: { width: 400, height: 600 } });
  await paciente.goto('/p/mensagens');
  await paciente.waitForLoadState('networkidle');
  // a nutricionista pausa com a tela do app aberta: o envio seguinte é recusado
  await abrirConversa(nutri, CHAT_PACIENTE.nome);
  await nutri.waitForLoadState('networkidle');
  await nutri.getByRole('button', { name: 'Pausar conversa' }).click();
  await nutri.getByRole('dialog', { name: 'Pausar conversa' }).getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect(nutri).toHaveURL(/\?ok=pausada/);
  try {
    await paciente.getByLabel(NO_APP.campo).fill('estou com dor no peito e falta de ar');
    await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
    const alerta = paciente.locator('form [role="alert"]'); // (o anúncio de rota do Next também é role="alert")
    await expect(alerta).toContainText('A conversa por mensagens está pausada. Use os canais de sempre.');
    await expect(alerta).toContainText('Esses sinais precisam de atendimento médico agora.');
    await expect(alerta).not.toContainText('enviada');
    await expect(paciente.locator('#erro-mensagem')).toBeInViewport();
    await expect(alerta.locator('[data-socorro]')).toBeInViewport();
    await expect(paciente.getByLabel(NO_APP.campo)).toHaveValue('estou com dor no peito e falta de ar');
    expect(await paciente.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  } finally {
    await nutri.getByRole('button', { name: 'Retomar conversa' }).click(); // volta ao estado das outras specs
    await expect(nutri).toHaveURL(/\?ok=retomada/);
    await paciente.context().close();
  }
});

test('correção (I4 no app): a rede cai e volta com a conversa aberta — a página não recarrega, o rascunho fica; enviar limpa o campo', async ({ browser }) => {
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.30');
  await paciente.goto('/p/mensagens');
  await paciente.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await paciente.waitForLoadState('networkidle');
  const campo = paciente.getByLabel(NO_APP.campo);
  const rascunho = `Rascunho que atravessa a queda de rede ${Date.now()}`;
  await campo.fill(rascunho);
  await paciente.evaluate(() => {
    (window as unknown as { mesmoDocumento: boolean }).mesmoDocumento = true;
  });
  await paciente.context().setOffline(true);
  await expect(campo).toBeDisabled();
  await paciente.context().setOffline(false);
  await expect(campo).toBeEnabled();
  await expect(campo).toHaveValue(rascunho);
  expect(await paciente.evaluate(() => (window as unknown as { mesmoDocumento?: boolean }).mesmoDocumento)).toBe(true); // sem recarregar
  await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(listaDoApp(paciente).getByText(rascunho)).toBeVisible();
  await expect(campo).toHaveValue('');
  await expect(paciente.locator('textarea')).toHaveCount(1);
  await paciente.context().close();
});

// ——— /code-review do PR 2 (I1, I2): o "Lida" pela ordem e o envio a partir da página ?antes= ———

test('/code-review do PR 2 (I1 b, I2): na página ?antes=, a própria lida mostra "Lida"; enviar dali leva à conversa sem ?antes=, com a nova à vista e o foco no campo (painel e app)', async ({ browser }) => {
  test.setTimeout(120_000);
  // a paciente lê tudo (o marcador dela passa de todas as mensagens da nutricionista; a re-revisão da T7 deixou mais de 50)
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.31');
  await paciente.goto('/p/mensagens');
  await expect(listaDoApp(paciente).locator('li[data-mensagem]').last()).toBeVisible();
  const url = await abrirConversa(nutri, CHAT_PACIENTE.nome);
  await nutri.getByRole('link', { name: 'Ver mensagens anteriores' }).click();
  await expect(nutri).toHaveURL(new RegExp(`${url}\\?antes=${UUID}$`));
  const lista = listaDeMensagens(nutri);
  // a última lida é mais nova que tudo na tela: as próprias desta página são lidas (antes: "Enviada" em todas)
  await expect(lista.getByText('Lida', { exact: true })).toHaveCount(1);
  await expect(lista.getByText('Enviada', { exact: true })).toHaveCount(0);
  // enviar daqui: a conversa sem ?antes=, com a mensagem (uma só) à vista, o campo vazio e com o foco
  await nutri.waitForLoadState('networkidle');
  const texto = `Enviada da página das anteriores ${Date.now()}`;
  await nutri.getByLabel('Mensagem').fill(texto);
  await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(nutri).toHaveURL(new RegExp(`${url}$`));
  const nova = lista.locator('li[data-mensagem]').filter({ hasText: texto });
  await expect(nova).toHaveCount(1);
  await expect(nova).toContainText('Enviada');
  await expect(nova).toBeInViewport();
  await expect(nutri.getByLabel('Mensagem')).toHaveValue('');
  await expect(nutri.getByLabel('Mensagem')).toBeFocused();

  // no app: a página das anteriores e o envio dali
  await paciente.goto('/p/mensagens');
  await paciente.getByRole('link', { name: 'Ver mensagens anteriores' }).click();
  await expect(paciente).toHaveURL(new RegExp(`/p/mensagens\\?antes=${UUID}$`));
  await expect(listaDoApp(paciente).getByText('Enviada', { exact: true })).toHaveCount(0);
  await paciente.waitForLoadState('networkidle');
  const doApp = `Respondendo da página das anteriores ${Date.now()}`;
  const campo = paciente.getByLabel(NO_APP.campo);
  await campo.fill(doApp);
  await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(paciente).toHaveURL(/\/p\/mensagens$/);
  const minha = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: doApp });
  await expect(minha).toHaveCount(1);
  await expect(minha).toContainText('Enviada');
  await expect(minha).toBeInViewport();
  await expect(campo).toHaveValue('');
  await expect(campo).toBeFocused();
  await paciente.context().close();
});

test('/code-review do PR 2 (I1 a): com duas nutricionistas, cada uma vê "Lida" na própria mensagem que a paciente leu', async ({ browser }) => {
  test.setTimeout(120_000);
  const segunda = await entrarComo(browser, CHAT_NUTRI_2.email, CHAT_NUTRI_2.senha, '10.9.25.10', { viewport: { width: 1280, height: 900 } });
  await expect(segunda).toHaveURL(/\/painel$/);
  try {
    const url = await abrirConversa(nutri, CHAT_PACIENTE.nome);
    await nutri.waitForLoadState('networkidle');
    const daPrimeira = `Da primeira nutricionista ${Date.now()}`;
    await nutri.getByLabel('Mensagem').fill(daPrimeira);
    await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(listaDeMensagens(nutri).getByText(daPrimeira)).toBeVisible();
    await abrirConversa(segunda, CHAT_PACIENTE.nome);
    await segunda.waitForLoadState('networkidle');
    const daSegunda = `Da segunda nutricionista ${Date.now()}`;
    await segunda.getByLabel('Mensagem').fill(daSegunda);
    await segunda.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(listaDeMensagens(segunda).getByText(daSegunda)).toBeVisible();
    // a paciente lê as duas
    const paciente = await primeiraPacienteNoApp(browser, '10.9.25.32');
    await paciente.goto('/p/mensagens');
    await expect(listaDoApp(paciente).getByText(daSegunda)).toBeVisible();
    await paciente.context().close();
    // cada uma: "Lida" na própria (antes: "Enviada" na da primeira, porque a última lida era a da segunda)
    await nutri.goto(url);
    await expect(listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: daPrimeira })).toContainText('Lida');
    await expect(listaDeMensagens(nutri).getByText('Enviada', { exact: true })).toHaveCount(0);
    await segunda.goto(url);
    await expect(listaDeMensagens(segunda).locator('li[data-mensagem]').filter({ hasText: daSegunda })).toContainText('Lida');
    await expect(listaDeMensagens(segunda).getByText('Enviada', { exact: true })).toHaveCount(0);
  } finally {
    await segunda.context().close();
  }
});

// ——— T8a (P25-08a): anexos da nutricionista (RN-454; §6.2 v0.3; CH-D78). Bloco de IP .40 a .44 (CH-D50): a paciente que
// abre o PDF .40, a que vê a imagem .41, o painel sem JS .42 (e .43, .44: /code-review do PR 3, CR-3). O teste da imagem convertida precisa do `pnpm worker` da sessão
// rodando (fila `chat-anexo`); os outros, não. ———

/** PDF mínimo (o tipo é conferido pelo conteúdo: `%PDF-`). */
const PDF_E2E = () => Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'), Buffer.alloc(900, 32)]);
/** PNG 1×1 (válido para o sharp do worker). */
const PNG_E2E = () => Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SVG_E2E = () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

/** Anexa e envia pelo painel (com JS). Devolve o item da lista com o texto. */
async function nutriAnexa(arquivo: { name: string; mimeType: string; buffer: Buffer }, texto: string) {
  const url = await abrirConversa(nutri, CHAT_PACIENTE.nome);
  await nutri.waitForLoadState('networkidle');
  await nutri.getByLabel('Mensagem').fill(texto);
  await nutri.getByLabel('Anexar arquivo').setInputFiles(arquivo);
  // a prévia: nome e tamanho, com "Remover anexo"
  await expect(nutri.getByText(new RegExp(`^${arquivo.name} · `))).toBeVisible();
  await expect(nutri.getByRole('button', { name: 'Remover anexo' })).toBeVisible();
  await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
  const item = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
  await expect(item).toBeVisible();
  // rodada da T8a (I3): a conversa refaz antes do foco e da rolagem — a nova fica à vista acima do rodapé
  await expect(item).toBeInViewport();
  // enviou: o campo esvazia, a prévia sai e o seletor volta
  await expect(nutri.getByLabel('Mensagem')).toHaveValue('');
  await expect(nutri.getByRole('button', { name: 'Remover anexo' })).toHaveCount(0);
  await expect(nutri.getByLabel('Anexar arquivo')).toBeVisible();
  return { url, item };
}

/** "Abrir" sem seguir o PDF no navegador: a rota responde 303 para a URL assinada, que serve o arquivo. */
async function abrirAnexo(page: Page, href: string) {
  const r = await page.request.get(href, { maxRedirects: 0 });
  expect(r.status()).toBe(303);
  const destino = r.headers()['location'];
  expect(destino).toMatch(/^\/api\/arquivos\?/);
  return page.request.get(destino);
}

test('T8a: a nutricionista envia um PDF com texto — "Arquivo PDF · {nome} · {tamanho}" e "Abrir"; a paciente abre o PDF no app', async ({ browser }) => {
  test.setTimeout(120_000);
  const texto = `Segue o laudo ${Date.now()}`;
  const { item } = await nutriAnexa({ name: 'laudo-e2e.pdf', mimeType: 'application/pdf', buffer: PDF_E2E() }, texto);
  await expect(item).toContainText('Arquivo PDF · laudo-e2e.pdf · 1 KB');
  // rodada da T8a (I1): abre em nova aba (o rascunho fica), com o aviso no nome acessível
  const abrir = item.getByRole('link', { name: 'Abrir (abre em nova aba)' });
  await expect(abrir).toHaveAttribute('target', '_blank');
  const href = await abrir.getAttribute('href');
  expect(href).toMatch(new RegExp(`^/api/painel/mensagens/${UUID}/anexos/${UUID}$`));
  const doPainel = await abrirAnexo(nutri, href!);
  expect([doPainel.status(), doPainel.headers()['content-type']]).toEqual([200, 'application/pdf']);
  // no app
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.40');
  await paciente.goto('/p/mensagens');
  const doApp = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: texto });
  await expect(doApp).toContainText('Arquivo PDF · laudo-e2e.pdf · 1 KB');
  const hrefApp = await doApp.getByRole('link', { name: 'Abrir' }).getAttribute('href');
  expect(hrefApp).toMatch(new RegExp(`^/api/p/mensagens/anexos/${UUID}$`));
  const pdf = await abrirAnexo(paciente, hrefApp!);
  expect([pdf.status(), pdf.headers()['content-type']]).toEqual([200, 'application/pdf']);
  // a URL assinada nunca está no HTML
  expect(await paciente.content()).not.toContain('/api/arquivos?');
  await paciente.context().close();
});

// ——— CH-D85: a foto no balão e o visualizador. Bloco de IP .80 a .89 (CH-D50, spec 25 v0.5): a paciente que vê a imagem da
// nutricionista .80, a paciente que envia a foto .81, o axe do visualizador no app .82, a pinça (só Chromium) .83. ———

/** O `<img>` da miniatura de uma mensagem: dentro do botão que abre o visualizador. */
const miniatura = (item: Locator) => item.locator('button[aria-haspopup="dialog"] img');
/** A escala do `transform` da foto aberta (translate3d(...) scale(n)). */
const escalaAberta = async (page: Page) => Number(/scale\(([\d.]+)\)/.exec((await page.locator('dialog[open] img').getAttribute('style')) ?? '')?.[1] ?? NaN);
let fotoDaNutri: { texto: string; url: string } | null = null;

/** Garante uma imagem da nutricionista já convertida (precisa do `pnpm worker`) e devolve o texto que a identifica. */
async function fotoDaNutriPronta(): Promise<{ texto: string; url: string }> {
  if (fotoDaNutri) return fotoDaNutri;
  const texto = `Foto do cardápio ${Date.now()}`;
  const { url, item } = await nutriAnexa({ name: 'cardapio.png', mimeType: 'image/png', buffer: PNG_E2E() }, texto);
  await expect(item).toContainText('Imagem em processamento…');
  await expect(miniatura(item)).toHaveCount(0); // processando: sem <img>
  // o worker converte: recarregar até a imagem ficar pronta (a conversa não se atualiza sozinha com a mensagem própria)
  await expect
    .poll(
      async () => {
        await nutri.goto(url);
        return miniatura(listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto })).count();
      },
      { timeout: 120_000, intervals: [2_000] },
    )
    .toBe(1);
  fotoDaNutri = { texto, url };
  return fotoDaNutri;
}

/** A miniatura carregou (`naturalWidth > 0`), a rota responde 303 e depois 200 `image/jpeg`, e a URL assinada não está no HTML. */
async function conferirFoto(page: Page, item: Locator, rotaEsperada: RegExp) {
  const img = miniatura(item);
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
  const src = (await img.getAttribute('src'))!;
  expect(src).toMatch(rotaEsperada);
  const r = await page.request.get(src, { maxRedirects: 0 });
  expect(r.status()).toBe(303);
  expect(r.headers()['cache-control']).toContain('no-store');
  const destino = r.headers()['location'];
  expect(destino).toMatch(/^\/api\/arquivos\?/);
  const arquivo = await page.request.get(destino);
  expect([arquivo.status(), arquivo.headers()['content-type']]).toEqual([200, 'image/jpeg']);
  expect(await page.content()).not.toContain('/api/arquivos?');
  expect(await page.content()).not.toMatch(/[?&;](s|e)=/);
  await expect(item.getByRole('link', { name: 'Abrir' })).toHaveCount(0); // imagem: sem "Abrir"
}

test('T8a (com `pnpm worker`): a nutricionista envia uma imagem — "Imagem em processamento…" e depois a miniatura no balão (JPEG pela rota /foto); a paciente vê a imagem', async ({ browser }) => {
  test.setTimeout(180_000);
  const { texto } = await fotoDaNutriPronta();
  const pronto = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
  await expect(pronto).not.toContainText('Imagem em processamento…');
  await conferirFoto(nutri, pronto, new RegExp(`^/api/painel/mensagens/${UUID}/anexos/${UUID}/foto$`));
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.80');
  try {
    await paciente.goto('/p/mensagens');
    const doApp = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: texto });
    await expect(miniatura(doApp)).toHaveAccessibleName(/^Ver foto enviada por .+ em \d{2}\/\d{2} às \d{2}:\d{2}$/);
    await conferirFoto(paciente, doApp, new RegExp(`^/api/p/mensagens/anexos/${UUID}/foto$`));
  } finally {
    await paciente.context().close();
  }
});

test('CH-D85: o visualizador abre com mouse e com Enter; foco em Fechar, Tab preso, +, - e 0, região viva, clique duplo; Esc fecha e o foco volta; a última mensagem fica acima do rodapé', async () => {
  test.setTimeout(180_000);
  const { texto, url } = await fotoDaNutriPronta();
  await nutri.goto(url);
  const item = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
  const botao = item.locator('button[aria-haspopup="dialog"]');
  const dialogo = nutri.locator('dialog[open]');
  // mouse
  await botao.click();
  await expect(dialogo).toBeVisible();
  await expect(dialogo).toHaveAccessibleName(/^Foto enviada por .+ em \d{2}\/\d{2} às \d{2}:\d{2}$/);
  await expect(dialogo.getByRole('button', { name: 'Fechar' })).toBeFocused();
  // Tab preso: no Chromium o Tab pode passar pelo <body> (o fundo está inerte) e volta ao diálogo; o foco nunca chega a um
  // elemento da conversa por trás
  for (let i = 0; i < 8; i++) {
    await nutri.keyboard.press('Tab');
    expect(await nutri.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('dialog[open]'))).toBe(true);
  }
  await dialogo.getByRole('button', { name: 'Fechar' }).focus();
  // alvos de pelo menos 44 px
  for (const b of await dialogo.getByRole('button').all()) {
    const c = (await b.boundingBox())!;
    expect(c.width, await b.innerText()).toBeGreaterThanOrEqual(44);
    expect(c.height, await b.innerText()).toBeGreaterThanOrEqual(44);
  }
  // movimento reduzido: sem transição na foto
  await nutri.emulateMedia({ reducedMotion: 'reduce' });
  // o globals.css força 0.01ms (computado como 1e-05s) em prefers-reduced-motion: na prática, sem transição
  const duracaoReduzida = await dialogo.locator('img').evaluate((e) => getComputedStyle(e).transitionDuration);
  expect(Number.parseFloat(duracaoReduzida)).toBeLessThanOrEqual(0.001);
  await nutri.emulateMedia({ reducedMotion: 'no-preference' });
  // +, - e 0 mudam o transform; a região viva anuncia
  const viva = dialogo.getByRole('status');
  await expect(viva).toHaveText('Zoom 100%');
  await nutri.keyboard.press('+');
  await expect.poll(() => escalaAberta(nutri)).toBe(1.5);
  await expect(viva).toHaveText('Zoom 150%');
  await nutri.keyboard.press('+');
  await expect.poll(() => escalaAberta(nutri)).toBe(2);
  await nutri.keyboard.press('-');
  await expect.poll(() => escalaAberta(nutri)).toBe(1.5);
  await nutri.keyboard.press('0');
  await expect.poll(() => escalaAberta(nutri)).toBe(1);
  await expect(viva).toHaveText('Zoom 100%');
  // clique duplo amplia (2,5x) e outro volta
  await dialogo.locator('img').dblclick();
  await expect.poll(() => escalaAberta(nutri)).toBe(2.5);
  await expect(viva).toHaveText('Zoom 250%');
  // Esc fecha e o foco volta à miniatura
  await nutri.keyboard.press('Escape');
  await expect(nutri.locator('dialog[open]')).toHaveCount(0);
  await expect(botao).toBeFocused();
  // Enter abre (teclado); o botão "Fechar" também fecha
  await botao.focus();
  await nutri.keyboard.press('Enter');
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByRole('button', { name: 'Fechar' })).toBeFocused();
  await dialogo.getByRole('button', { name: 'Fechar' }).click();
  await expect(nutri.locator('dialog[open]')).toHaveCount(0);
  await expect(botao).toBeFocused();
  // sem baixar nem compartilhar
  await botao.click();
  await expect(dialogo.getByRole('button', { name: /baixar|salvar|compartilhar/i })).toHaveCount(0);
  await expect(dialogo.locator('a')).toHaveCount(0);
  await nutri.keyboard.press('Escape');
  // a última mensagem continua acima do rodapé depois da carga das fotos
  const ultima = listaDeMensagens(nutri).locator('li[data-mensagem]').last();
  await ultima.scrollIntoViewIfNeeded();
  const rodape = (await nutri.locator('#rodape-da-conversa').boundingBox())!;
  const caixa = (await ultima.boundingBox())!;
  expect(caixa.y + caixa.height).toBeLessThanOrEqual(rodape.y + 1);
});

test('CH-D85: abrir a conversa duas vezes e abrir o visualizador grava 1 linha de leitura da foto (janela de 30 min)', async () => {
  test.setTimeout(180_000);
  const { texto, url } = await fotoDaNutriPronta();
  await nutri.goto(url);
  const item = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
  const id = (await item.getAttribute('data-mensagem'))!;
  await expect.poll(() => miniatura(item).evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
  await nutri.goto(url); // a segunda abertura da conversa
  await expect.poll(() => miniatura(item).evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
  await item.locator('button[aria-haspopup="dialog"]').click();
  await expect(nutri.locator('dialog[open] img')).toBeVisible();
  await expect.poll(() => nutri.locator('dialog[open] img').evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeGreaterThan(0);
  await nutri.keyboard.press('Escape');
  expect(await leiturasDaMensagem(CHAT_NUTRI.email, id)).toBe(1);
});

test('CH-D85 (com `pnpm worker`): a paciente envia uma foto — "Enviando foto…", depois a miniatura no balão (sem "Abrir"); a nutricionista vê a foto da paciente no painel', async ({ browser }) => {
  test.setTimeout(180_000);
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.81');
  try {
    await paciente.goto('/p/mensagens');
    await paciente.waitForLoadState('networkidle');
    const texto = `Meu prato de hoje ${Date.now()}`;
    await paciente.getByLabel(NO_APP.campo).fill(texto);
    await paciente.getByLabel('Enviar foto').setInputFiles({ name: 'prato.png', mimeType: 'image/png', buffer: PNG_E2E() });
    await expect(paciente.getByRole('button', { name: 'Remover foto' })).toBeVisible();
    await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
    const minha = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: texto });
    await expect(minha).toContainText('Enviando foto…');
    await expect(miniatura(minha)).toHaveCount(0);
    // enviou: o campo esvazia e a prévia sai
    await expect(paciente.getByLabel(NO_APP.campo)).toHaveValue('');
    await expect(paciente.getByRole('button', { name: 'Remover foto' })).toHaveCount(0);
    await expect
      .poll(
        async () => {
          await paciente.goto('/p/mensagens');
          return miniatura(listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: texto })).count();
        },
        { timeout: 120_000, intervals: [2_000] },
      )
      .toBe(1);
    const doApp = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: texto });
    await expect(miniatura(doApp)).toHaveAccessibleName(/^Ver foto enviada por você em \d{2}\/\d{2} às \d{2}:\d{2}$/);
    await conferirFoto(paciente, doApp, new RegExp(`^/api/p/mensagens/anexos/${UUID}/foto$`));
    // o visualizador da própria foto
    await miniatura(doApp).click();
    await expect(paciente.locator('dialog[open]').getByRole('button', { name: 'Fechar' })).toBeFocused();
    await paciente.keyboard.press('Escape');
    // no painel: a foto da paciente na miniatura
    await abrirConversa(nutri, CHAT_PACIENTE.nome);
    const noPainel = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
    await conferirFoto(nutri, noPainel, new RegExp(`^/api/painel/mensagens/${UUID}/anexos/${UUID}/foto$`));
  } finally {
    await paciente.context().close();
  }
});

test('CH-D85: axe com o visualizador aberto, nos temas claro e escuro, a 360 px e a 1280 px — no app e no painel', async ({ browser }) => {
  test.setTimeout(240_000);
  const { texto, url } = await fotoDaNutriPronta();
  const falhas: string[] = [];
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.82');
  try {
    for (const [tema, largura] of [['light', 1280], ['dark', 1280], ['light', 360], ['dark', 360]] as const) {
      await paciente.setViewportSize({ width: largura, height: 800 });
      await paciente.emulateMedia({ colorScheme: tema });
      await paciente.goto('/p/mensagens');
      const item = listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: texto });
      await miniatura(item).click();
      await expect(paciente.locator('dialog[open]').getByRole('button', { name: 'Fechar' })).toBeFocused();
      await expect.poll(() => paciente.locator('dialog[open] img').evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeGreaterThan(0);
      expect(await paciente.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      for (const v of await violacoes(paciente)) falhas.push(`app ${tema} ${largura}px — ${v}`);
      await paciente.keyboard.press('Escape');
    }
  } finally {
    await paciente.context().close();
  }
  try {
    for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light']] as const) {
      for (const largura of [1280, 360]) {
        await escolherTema(nutri, tema);
        await nutri.emulateMedia({ colorScheme: aparelho });
        await nutri.setViewportSize({ width: largura, height: 800 });
        await nutri.goto(url);
        const item = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: texto });
        await miniatura(item).click();
        await expect(nutri.locator('dialog[open]').getByRole('button', { name: 'Fechar' })).toBeFocused();
        await expect.poll(() => nutri.locator('dialog[open] img').evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeGreaterThan(0);
        for (const v of await violacoes(nutri)) falhas.push(`painel ${tema} ${largura}px — ${v}`);
        await nutri.keyboard.press('Escape');
      }
    }
  } finally {
    await escolherTema(nutri, 'Igual ao aparelho');
  }
  await nutri.setViewportSize({ width: 1280, height: 900 });
  await nutri.emulateMedia({ colorScheme: 'light' });
  expect(falhas).toEqual([]);
});

test('CH-D85: a pinça com dois dedos amplia a foto (CDP, só Chromium)', async ({ browser }) => {
  test.skip(browser.browserType().name() !== 'chromium', 'a pinça vem do Input.dispatchTouchEvent do CDP');
  test.setTimeout(180_000);
  const { texto } = await fotoDaNutriPronta();
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.83', { hasTouch: true, viewport: { width: 400, height: 800 } });
  try {
    await paciente.goto('/p/mensagens');
    await miniatura(listaDoApp(paciente).locator('li[data-mensagem]').filter({ hasText: texto })).click();
    const img = paciente.locator('dialog[open] img');
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeGreaterThan(0);
    expect(await escalaAberta(paciente)).toBe(1);
    const cdp = await paciente.context().newCDPSession(paciente);
    const meio = { x: 200, y: 400 };
    const toque = async (tipo: 'touchStart' | 'touchMove' | 'touchEnd', abertura: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type: tipo,
        touchPoints: tipo === 'touchEnd' ? [] : [{ x: meio.x - abertura, y: meio.y, id: 1 }, { x: meio.x + abertura, y: meio.y, id: 2 }],
      });
    await toque('touchStart', 40);
    for (const a of [60, 80, 100, 120]) await toque('touchMove', a);
    await toque('touchEnd', 0);
    await expect.poll(() => escalaAberta(paciente)).toBeGreaterThan(1.5);
  } finally {
    await paciente.context().close();
  }
});

test('T8a: formato recusado pelo conteúdo (SVG com nome .pdf) — o erro junto ao campo, o texto e o anexo escolhido continuam; "Remover anexo" devolve o foco ao seletor', async () => {
  await abrirConversa(nutri, CHAT_PACIENTE.nome);
  await nutri.waitForLoadState('networkidle');
  const texto = `Rascunho com anexo errado ${Date.now()}`;
  await nutri.getByLabel('Mensagem').fill(texto);
  await nutri.getByLabel('Anexar arquivo').setInputFiles({ name: 'laudo.pdf', mimeType: 'application/pdf', buffer: SVG_E2E() });
  await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
  // E2E do PR 3: no <main>, porque o anunciador de rota do Next (#__next-route-announcer__, role=alert) também tem texto
  await expect(nutri.locator('main').getByRole('alert')).toHaveText('Formato de arquivo não permitido.');
  await expect(nutri.getByLabel('Mensagem')).toHaveValue(texto);
  await expect(nutri.getByText(/^laudo\.pdf · /)).toBeVisible();
  await expect(listaDeMensagens(nutri)).not.toContainText(texto);
  await nutri.getByRole('button', { name: 'Remover anexo' }).click();
  await expect(nutri.getByLabel('Anexar arquivo')).toBeFocused();
  await expect(nutri.getByLabel('Mensagem')).toHaveValue(texto);
  // axe com o erro e o seletor na tela
  expect(await violacoes(nutri)).toEqual([]);
});

test('T8a: sem JavaScript, o "Enviar" manda texto e anexo à rota do anexo — PDF volta à conversa com o anexo; SVG volta com o erro junto ao campo (RNF-443, CH-D78)', async ({ browser }) => {
  const url = await abrirConversa(nutri, CHAT_PACIENTE.nome);
  const semJs = await browser.newContext({
    storageState: await nutri.context().storageState(),
    javaScriptEnabled: false,
    viewport: { width: 1280, height: 900 },
    extraHTTPHeaders: { 'x-forwarded-for': '10.9.25.42' },
  });
  const page = await semJs.newPage();
  try {
    await page.goto(url);
    const texto = `PDF sem JavaScript ${Date.now()}`;
    await page.getByLabel('Mensagem').fill(texto);
    await page.getByLabel('Anexar arquivo').setInputFiles({ name: 'sem-js.pdf', mimeType: 'application/pdf', buffer: PDF_E2E() });
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(listaDeMensagens(page).locator('li[data-mensagem]').filter({ hasText: texto })).toContainText('Arquivo PDF · sem-js.pdf');
    await page.getByLabel('Anexar arquivo').setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: SVG_E2E() });
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${url}\\?erro=formato$`));
    await expect(page.getByRole('alert')).toHaveText('Formato de arquivo não permitido.');
  } finally {
    await semJs.close();
  }
});

test('/code-review do PR 3 (CR-3, CH-D78): sem JavaScript e sem anexo, o "Enviar" do painel vai à Server Action — no erro, o texto fica no campo e a URL não ganha `?erro=`; com o anexo escolhido, o "Enviar" da rota', async ({ browser }) => {
  const url = await abrirConversa(nutri, CHAT_PACIENTE.nome);
  const semJs = await browser.newContext({ storageState: await nutri.context().storageState(), javaScriptEnabled: false, extraHTTPHeaders: { 'x-forwarded-for': '10.9.25.44' } });
  const page = await semJs.newPage();
  try {
    await page.goto(url);
    // só espaços: "vazio" pela Server Action, que devolve o que foi escrito (a rota do anexo voltaria com `?erro=vazio` e o
    // campo vazio). Os outros erros do envio só de texto (conversa pausada, sem carimbo) tiram o campo da tela
    const enviar = page.getByRole('button', { name: 'Enviar', exact: true });
    await expect(enviar).toHaveCount(1); // o da rota fica escondido sem anexo
    await page.getByLabel('Mensagem').fill('   ');
    await enviar.click();
    await expect(page.locator('#erro-mensagem')).toHaveText('Escreva a mensagem ou anexe um arquivo.');
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(page.getByLabel('Mensagem')).toHaveValue('   ');
    // o texto sozinho é gravado pela Server Action e volta à conversa
    const texto = `Só texto sem JavaScript ${Date.now()}`;
    await page.getByLabel('Mensagem').fill(texto);
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(listaDeMensagens(page).locator('li[data-mensagem]').filter({ hasText: texto })).toBeVisible();
    // com o anexo escolhido, o CSS troca o botão: o "Enviar" visível é o da rota do anexo
    await page.getByLabel('Anexar arquivo').setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: SVG_E2E() });
    await expect(page.getByRole('button', { name: 'Enviar', exact: true })).toHaveAttribute('formaction', new RegExp('/anexo$'));
  } finally {
    await semJs.close();
  }
});

// ——— T8b (P25-08b): fotos do paciente (RN-455; §6.2 v0.3; CH-D80). Bloco de IP .45 a .49 (CH-D50): a paciente que envia a
// foto .45, a paciente sem JS .46, a paciente do formato recusado .47. O teste da foto convertida precisa do `pnpm worker` da
// sessão rodando (fila `chat-anexo`); os outros, não. ———

// (a foto da paciente convertida e vista nos dois lados: o teste 'CH-D85 (com `pnpm worker`): a paciente envia uma foto', acima)

test('T8b: sem JavaScript, "Enviar foto" manda texto e foto à rota da foto — volta à conversa com a foto; PDF com nome .jpg volta com o erro junto ao campo (RNF-443, CH-D80)', async ({ browser }) => {
  const comJs = await primeiraPacienteNoApp(browser, '10.9.25.46');
  const semJs = await browser.newContext({ storageState: await comJs.context().storageState(), javaScriptEnabled: false, extraHTTPHeaders: { 'x-forwarded-for': '10.9.25.46' } });
  await comJs.context().close();
  const page = await semJs.newPage();
  try {
    await page.goto('/p/mensagens');
    const texto = `Foto sem JavaScript ${Date.now()}`;
    await page.getByLabel(NO_APP.campo).fill(texto);
    await page.getByLabel('Foto', { exact: true }).setInputFiles({ name: 'sem-js.png', mimeType: 'image/png', buffer: PNG_E2E() });
    await page.getByRole('button', { name: 'Enviar foto' }).click();
    await expect(page).toHaveURL(/\/p\/mensagens$/);
    await expect(listaDoApp(page).locator('li[data-mensagem]').filter({ hasText: texto })).toBeVisible();
    await page.getByLabel('Foto', { exact: true }).setInputFiles({ name: 'exame.jpg', mimeType: 'image/jpeg', buffer: PDF_E2E() });
    await page.getByRole('button', { name: 'Enviar foto' }).click();
    await expect(page).toHaveURL(/\/p\/mensagens\?erro=formato$/);
    await expect(page.locator('#erro-mensagem')).toHaveText('Formato de arquivo não permitido.');
  } finally {
    await semJs.close();
  }
});

test('T8b: PDF com nome .jpg recusado pelo conteúdo — o erro junto ao campo, o texto e a foto escolhida continuam; "Remover foto" devolve o foco ao seletor; axe', async ({ browser }) => {
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.47');
  try {
    await paciente.goto('/p/mensagens');
    await paciente.waitForLoadState('networkidle');
    const texto = `Rascunho com foto errada ${Date.now()}`;
    await paciente.getByLabel(NO_APP.campo).fill(texto);
    await paciente.getByLabel('Enviar foto').setInputFiles({ name: 'exame.jpg', mimeType: 'image/jpeg', buffer: PDF_E2E() });
    await paciente.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(paciente.locator('#erro-mensagem')).toHaveText('Formato de arquivo não permitido.');
    await expect(paciente.getByLabel(NO_APP.campo)).toHaveValue(texto);
    await expect(paciente.getByText(/^exame\.jpg · /)).toBeVisible();
    await expect(listaDoApp(paciente)).not.toContainText(texto);
    expect(await violacoes(paciente)).toEqual([]);
    await paciente.getByRole('button', { name: 'Remover foto' }).click();
    await expect(paciente.getByLabel('Enviar foto')).toBeFocused();
    await expect(paciente.getByLabel(NO_APP.campo)).toHaveValue(texto);
  } finally {
    await paciente.context().close();
  }
});

// ——— Rodada da T8a (revisão de interface: I2, I6, I7, M6). IPs do bloco da T8a (.43, .44) e da T8b (.48) ———

test('rodada T8a (I2): arquivo de 11 MB — "O arquivo passa de 10 MB." junto ao seletor, sem subir nada; o texto e o anexo ficam', async () => {
  await abrirConversa(nutri, CHAT_PACIENTE.nome);
  await nutri.waitForLoadState('networkidle');
  const texto = `Rascunho com anexo grande ${Date.now()}`;
  await nutri.getByLabel('Mensagem').fill(texto);
  const subiu: string[] = [];
  nutri.on('request', (r) => {
    if (r.url().includes('/anexo')) subiu.push(r.url());
  });
  await nutri.getByLabel('Anexar arquivo').setInputFiles({ name: 'grande.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([PDF_E2E(), Buffer.alloc(11 * 1024 * 1024)]) });
  // I6: escolheu → o foco vai a "Remover anexo", e a prévia é um grupo com nome
  await expect(nutri.getByRole('button', { name: 'Remover anexo' })).toBeFocused();
  await expect(nutri.getByRole('group', { name: 'Anexar arquivo' })).toBeVisible();
  await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(nutri.locator('#erro-mensagem')).toHaveText('O arquivo passa de 10 MB.');
  expect(subiu).toEqual([]);
  await expect(nutri.getByLabel('Mensagem')).toHaveValue(texto);
  await expect(nutri.getByRole('group', { name: 'Anexar arquivo' })).toHaveAttribute('aria-describedby', /erro-mensagem/);
  await nutri.getByRole('button', { name: 'Remover anexo' }).click();
});

test('rodada T8a (M6): axe da conversa com o erro do anexo e a prévia na tela, nos três modos', async () => {
  const url = await abrirConversa(nutri, CHAT_PACIENTE.nome);
  const falhas: string[] = [];
  for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
    await escolherTema(nutri, tema);
    await nutri.emulateMedia({ colorScheme: aparelho });
    await nutri.goto(url);
    await nutri.waitForLoadState('networkidle');
    await nutri.getByLabel('Anexar arquivo').setInputFiles({ name: 'laudo.pdf', mimeType: 'application/pdf', buffer: SVG_E2E() });
    await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(nutri.locator('#erro-mensagem')).toHaveText('Formato de arquivo não permitido.');
    await expect(nutri.getByRole('group', { name: 'Anexar arquivo' })).toBeVisible();
    for (const v of await violacoes(nutri)) falhas.push(`${tema} — ${v}`);
  }
  await nutri.emulateMedia({ colorScheme: 'light' });
  await escolherTema(nutri, 'Igual ao aparelho');
  expect(falhas).toEqual([]);
});

test('rodada T8a (CH-D78): sem JavaScript, um arquivo de 2 MB e "Enviar" no painel voltam à conversa pela rota do anexo, nunca pela página de erro', async ({ browser }) => {
  const url = await abrirConversa(nutri, CHAT_PACIENTE.nome);
  const semJs = await browser.newContext({ storageState: await nutri.context().storageState(), javaScriptEnabled: false, extraHTTPHeaders: { 'x-forwarded-for': '10.9.25.43' } });
  const page = await semJs.newPage();
  try {
    await page.goto(url);
    const texto = `PDF de 2 MB sem JavaScript ${Date.now()}`;
    await page.getByLabel('Mensagem').fill(texto);
    await page.getByLabel('Anexar arquivo').setInputFiles({ name: 'dois-mb.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([PDF_E2E(), Buffer.alloc(2 * 1024 * 1024)]) });
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(listaDeMensagens(page).locator('li[data-mensagem]').filter({ hasText: texto })).toContainText('Arquivo PDF · dois-mb.pdf');
  } finally {
    await semJs.close();
  }
});

test('rodada T8a/T8b (I7, CH-D80): sem JavaScript, com uma foto de 2 MB escolhida o "Enviar" some e o "Enviar foto" leva texto e foto à rota — nunca a página de erro', async ({ browser }) => {
  const comJs = await primeiraPacienteNoApp(browser, '10.9.25.48');
  const semJs = await browser.newContext({ storageState: await comJs.context().storageState(), javaScriptEnabled: false, extraHTTPHeaders: { 'x-forwarded-for': '10.9.25.48' } });
  await comJs.context().close();
  const page = await semJs.newPage();
  try {
    await page.goto('/p/mensagens');
    // sem foto: só o "Enviar" (o texto vai pela Server Action, com o socorro da recusa)
    await expect(page.getByRole('button', { name: 'Enviar', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar foto' })).toBeHidden();
    const texto = `Foto de 2 MB sem JavaScript ${Date.now()}`;
    await page.getByLabel(NO_APP.campo).fill(texto);
    const grande = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).png().toBuffer();
    expect(grande.length).toBeGreaterThan(2 * 1024 * 1024);
    await page.getByLabel('Foto', { exact: true }).setInputFiles({ name: 'grande.png', mimeType: 'image/png', buffer: grande });
    await expect(page.getByRole('button', { name: 'Enviar', exact: true })).toBeHidden();
    await page.getByRole('button', { name: 'Enviar foto' }).click();
    await expect(page).toHaveURL(/\/p\/mensagens$/);
    await expect(listaDoApp(page).locator('li[data-mensagem]').filter({ hasText: texto })).toBeVisible();
  } finally {
    await semJs.close();
  }
});

// ——— Revisão da T8b (M4, M5, I8): o app com a foto. IP .49 ———

test('revisão T8b (M4, M5): axe de /p/mensagens com o `?erro=` e com a prévia da foto, no claro e no escuro; a 400 px, a última mensagem acima do rodapé e os botões sem rolagem lateral', async ({ browser }) => {
  const paciente = await primeiraPacienteNoApp(browser, '10.9.25.49', { viewport: { width: 400, height: 800 } });
  try {
    const falhas: string[] = [];
    // o app segue o tema do aparelho (claro e escuro)
    for (const aparelho of ['light', 'dark'] as const) {
      await paciente.emulateMedia({ colorScheme: aparelho });
      await paciente.goto('/p/mensagens?erro=formato');
      await expect(paciente.locator('#erro-mensagem')).toHaveText('Formato de arquivo não permitido.');
      await paciente.waitForLoadState('networkidle');
      await paciente.getByLabel('Enviar foto').setInputFiles({ name: 'previa.png', mimeType: 'image/png', buffer: PNG_E2E() });
      await expect(paciente.getByRole('group', { name: 'Foto' })).toBeVisible();
      await expect(paciente.getByRole('button', { name: 'Remover foto' })).toBeFocused(); // I6
      for (const v of await violacoes(paciente)) falhas.push(`${aparelho} — ${v}`);
    }
    expect(falhas).toEqual([]);
    await paciente.goto('/p/mensagens');
    await expect(listaDoApp(paciente).locator('li[data-mensagem]').last()).toBeInViewport();
    expect(await paciente.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await paciente.context().close();
  }
});

// ——— T9: a dúvida da IA Nutri respondida pela conversa (US-447; RN-460, RN-461). Bloco de IP: 10.9.25.50 a 10.9.25.59 — a
// paciente da dúvida no app .50, o painel sem JavaScript .51. A semente cria, a cada execução, no consultório novo do chat, a
// paciente da dúvida com a IA Nutri ativada, a conversa liberada e duas dúvidas abertas (RLS Minor 10) e, desde a rodada da
// T9, uma terceira com o selo "Sinal de risco" (CH-D82; a fila a mostra no topo) ———
const CHAT_DUVIDA = { email: 'chat-duvida-e2e@nutridebby.test', senha: 'Nutri2026segura', nome: 'Paciente Dúvida E2E' };
const D9 = {
  responder: 'Responder na conversa',
  dica: 'Para o prontuário, retome na resposta, entre aspas, o que o paciente perguntou.',
  enviada: 'Resposta enviada. A dúvida saiu da fila.',
  noApp: 'Sua nutricionista respondeu em Mensagens.',
  rotulo: /Resposta à dúvida de \d{2}\/\d{2}\/\d{4}, encaminhada pela IA Nutri/,
  // rodada da T9 (CH-D82; textos provisórios)
  risco: 'Sinal de risco: siga o protocolo. A resposta por mensagem não substitui o contato.',
  enviadaComRisco: 'Resposta enviada. Com o sinal de risco, a dúvida continua na fila até você tocar em "Marcar como vista".',
  tratada: 'Esta dúvida já foi tratada.',
};
/** A dúvida com o selo "Sinal de risco" da semente (scripts/e2e-seed.ts, rodada da T9). */
const DUVIDA_COM_RISCO = 'Tenho vomitado depois de comer.';
const regiaoDaConversa = (page: Page) => page.locator('#rodape-da-conversa p[role="status"][tabindex="-1"]');

/** Abre a primeira dúvida aberta da paciente da dúvida (a mais antiga; com `risco`, a do selo "Sinal de risco") e devolve o id. */
async function abrirDuvidaDaPaciente(page: Page, o: { risco?: boolean } = {}): Promise<string> {
  await page.goto('/painel/duvidas');
  const linhas = page.locator('tbody tr').filter({ hasText: CHAT_DUVIDA.nome });
  const linha = o.risco ? linhas.filter({ hasText: 'Sinal de risco' }) : linhas.filter({ hasNotText: 'Sinal de risco' });
  await linha.first().getByRole('link', { name: `Abrir dúvida de ${CHAT_DUVIDA.nome}` }).click();
  await expect(page).toHaveURL(new RegExp(`/painel/duvidas/${UUID}$`));
  return new URL(page.url()).pathname.split('/').at(-1)!;
}

test('T9: "Responder na conversa" → a faixa com "Ver a pergunta" em nova aba; "Cancelar resposta" guarda o rascunho; enviar resolve a dúvida (sai da fila) e, no app, "Sua nutricionista respondeu em Mensagens." → "Abrir Mensagens"', async ({ browser }) => {
  test.setTimeout(120_000);
  const id = await abrirDuvidaDaPaciente(nutri);
  await expect(nutri.getByRole('button', { name: 'Marcar como vista' })).toBeVisible();
  await nutri.getByRole('link', { name: D9.responder }).click();
  await expect(nutri).toHaveURL(new RegExp(`/painel/mensagens/${UUID}\\?duvida=${id}$`));
  const comDuvida = new URL(nutri.url()).pathname + new URL(nutri.url()).search;
  const faixa = nutri.locator('[data-guia="conversa-duvida"]');
  await expect(faixa).toContainText(/Respondendo à dúvida de \d{2}\/\d{2}\/\d{4}/);
  await expect(faixa).toContainText(D9.dica);
  const ver = faixa.getByRole('link', { name: /Ver a pergunta/ });
  await expect(ver).toHaveAttribute('href', `/painel/duvidas/${id}`);
  await expect(ver).toHaveAttribute('target', '_blank');
  await expect(ver).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(ver).toContainText('abre em nova aba');
  await expect(nutri.getByLabel('Anexar arquivo')).toHaveCount(0);
  // rodada da T9 (M4): a dica descreve o campo
  await expect(nutri.getByLabel('Mensagem')).toHaveAccessibleDescription(D9.dica);
  // rodada da T9 (M3): axe com a faixa nos três modos
  const falhas: string[] = [];
  for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
    await escolherTema(nutri, tema);
    await nutri.emulateMedia({ colorScheme: aparelho });
    await nutri.goto(comDuvida);
    await expect(faixa).toBeVisible();
    for (const v of await violacoes(nutri)) falhas.push(`${tema} ?duvida= — ${v}`);
  }
  await nutri.emulateMedia({ colorScheme: 'light' });
  expect(falhas).toEqual([]);

  // "Cancelar resposta": a conversa sem a dúvida, com o rascunho no campo — e o foco nele (rodada da T9, I1)
  await nutri.waitForLoadState('networkidle');
  await nutri.getByLabel('Mensagem').fill('Rascunho que não se perde');
  await faixa.getByRole('link', { name: 'Cancelar resposta' }).click();
  await expect(nutri).toHaveURL(new RegExp(`/painel/mensagens/${UUID}$`));
  await expect(faixa).toHaveCount(0);
  await expect(nutri.getByLabel('Mensagem')).toHaveValue('Rascunho que não se perde');
  await expect(nutri.getByLabel('Mensagem')).toBeFocused();

  await nutri.goto(comDuvida);
  await nutri.waitForLoadState('networkidle');
  const resposta = `Pode, sim: 150 g de batata-doce no lugar do arroz. ${Date.now()}`;
  await nutri.getByLabel('Mensagem').fill(resposta);
  // rodada da T9 (I2): "Esta dúvida já foi tratada." nunca aparece durante o envio (a página `?duvida=` não é refeita)
  await nutri.evaluate((texto) => {
    const w = window as unknown as { viuTratada?: boolean };
    w.viuTratada = false;
    new MutationObserver(() => {
      if (document.body.innerText.includes(texto)) w.viuTratada = true;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, D9.tratada);
  await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(nutri).toHaveURL(/\?ok=respondida&r=[0-9a-f]{8}$/);
  await expect(regiaoDaConversa(nutri)).toHaveText(D9.enviada);
  await expect(regiaoDaConversa(nutri)).toBeFocused();
  expect(await nutri.evaluate(() => (window as unknown as { viuTratada?: boolean }).viuTratada)).toBe(false);
  await expect(nutri.getByLabel('Mensagem')).toHaveValue('');
  await expect(nutri.locator('[data-guia="conversa-duvida"]')).toHaveCount(0);
  const item = listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: resposta });
  await expect(item).toContainText(D9.rotulo);
  // rodada da T9 (M2): a resposta enviada à vista
  await expect(item).toBeInViewport();
  await expect(item.locator(`a[href="/painel/duvidas/${id}"]`)).toHaveCount(0);

  // saiu da fila
  await nutri.goto('/painel/duvidas');
  await expect(nutri.locator(`a[href="/painel/duvidas/${id}"]`)).toHaveCount(0);

  // no app: a situação da dúvida e o link para Mensagens, com a resposta lá
  const paciente = await entrarComo(browser, CHAT_DUVIDA.email, CHAT_DUVIDA.senha, '10.9.25.50');
  try {
    await expect(paciente).toHaveURL(/\/p\//, { timeout: ESPERA_DO_SERVIDOR });
    await paciente.goto('/p/plano/ia?ler=1');
    await expect(paciente.getByText(D9.noApp)).toBeVisible();
    // rodada da T9 (M3): axe com "Sua nutricionista respondeu em Mensagens." no claro e no escuro
    const doApp: string[] = [];
    for (const esquema of ['light', 'dark'] as const) {
      await paciente.emulateMedia({ colorScheme: esquema });
      await paciente.goto('/p/plano/ia?ler=1');
      await expect(paciente.getByText(D9.noApp)).toBeVisible();
      await paciente.waitForLoadState('networkidle');
      for (const v of await violacoes(paciente)) doApp.push(`${esquema} /p/plano/ia — ${v}`);
    }
    expect(doApp).toEqual([]);
    await paciente.getByRole('link', { name: 'Abrir Mensagens' }).click();
    await expect(paciente).toHaveURL(/\/p\/mensagens$/);
    await expect(listaDoApp(paciente)).toContainText(resposta);
  } finally {
    await paciente.context().close();
  }
});

test('T9: sem JavaScript, "Responder na conversa" e "Enviar" resolvem a dúvida pela Server Action e voltam a ?ok=respondida — nunca a página de erro', async ({ browser }) => {
  const semJs = await browser.newContext({ storageState: await nutri.context().storageState(), javaScriptEnabled: false, extraHTTPHeaders: { 'x-forwarded-for': '10.9.25.51' } });
  const page = await semJs.newPage();
  try {
    const id = await abrirDuvidaDaPaciente(page);
    await page.getByRole('link', { name: D9.responder }).click();
    await expect(page).toHaveURL(new RegExp(`\\?duvida=${id}$`));
    const resposta = `Café depois do jantar, só descafeinado. ${Date.now()}`;
    await page.getByLabel('Mensagem').fill(resposta);
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page).toHaveURL(/\?ok=respondida&r=[0-9a-f]{8}$/);
    await expect(page.getByRole('heading', { level: 1, name: CHAT_DUVIDA.nome })).toBeVisible();
    await expect(regiaoDaConversa(page)).toHaveText(D9.enviada);
    await expect(listaDeMensagens(page).locator('li[data-mensagem]').filter({ hasText: resposta })).toContainText(D9.rotulo);
    const conversaPath = new URL(page.url()).pathname;
    await page.goto('/painel/duvidas');
    await expect(page.locator(`a[href="/painel/duvidas/${id}"]`)).toHaveCount(0);
    // rodada da T9 (M1): a dúvida já tratada — o aviso uma vez só, na região viva (sem JS também)
    await page.goto(`${conversaPath}?duvida=${id}`);
    await expect(regiaoDaConversa(page)).toHaveText(D9.tratada);
    await expect(page.getByText(D9.tratada)).toHaveCount(1);
  } finally {
    await semJs.close();
  }
});

test('rodada da T9 (CH-D82): dúvida com "Sinal de risco" — "Responder na conversa" depois de "Marcar como vista"; a faixa com o protocolo; a resposta não tira a dúvida da fila e o app não diz "respondeu"; "Marcar como vista" fecha', async ({ browser }) => {
  test.setTimeout(120_000);
  await escolherTema(nutri, 'Igual ao aparelho');
  const id = await abrirDuvidaDaPaciente(nutri, { risco: true });
  const vista = nutri.getByRole('button', { name: 'Marcar como vista' });
  const responder = nutri.getByRole('link', { name: D9.responder });
  await expect(vista).toBeVisible();
  // "Responder na conversa" vem depois de "Marcar como vista" (ação secundária)
  expect(await vista.evaluate((b, r) => !!(b.compareDocumentPosition(r as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await responder.elementHandle())).toBe(true);
  await responder.click();
  await expect(nutri).toHaveURL(new RegExp(`\\?duvida=${id}$`));
  const faixa = nutri.locator('[data-guia="conversa-duvida"]');
  await expect(faixa).toContainText(D9.risco);
  await expect(nutri.getByLabel('Mensagem')).toHaveAccessibleDescription(`${D9.risco} ${D9.dica}`);
  // re-revisão de interface da rodada da T9: axe nos três modos com a faixa de risco
  const comRisco = new URL(nutri.url()).pathname + new URL(nutri.url()).search;
  const falhas: string[] = [];
  const tresModos = async (url: string, rotulo: string, pronto: () => Promise<void>) => {
    for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
      await escolherTema(nutri, tema);
      await nutri.emulateMedia({ colorScheme: aparelho });
      await nutri.goto(url);
      await pronto();
      for (const v of await violacoes(nutri)) falhas.push(`${tema} ${rotulo} — ${v}`);
    }
    await nutri.emulateMedia({ colorScheme: 'light' });
  };
  await tresModos(comRisco, 'faixa com risco', () => expect(faixa).toContainText(D9.risco));
  await nutri.waitForLoadState('networkidle');
  const resposta = `Vou te ligar agora, atenda por favor. ${Date.now()}`;
  await nutri.getByLabel('Mensagem').fill(resposta);
  await nutri.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(nutri).toHaveURL(/\?ok=respondida_risco&r=[0-9a-f]{8}$/);
  await expect(regiaoDaConversa(nutri)).toHaveText(D9.enviadaComRisco);
  await expect(regiaoDaConversa(nutri)).toBeFocused();
  await expect(listaDeMensagens(nutri).locator('li[data-mensagem]').filter({ hasText: resposta })).toContainText(D9.rotulo);
  // axe nos três modos com o retorno `?ok=respondida_risco`
  const retornoComRisco = new URL(nutri.url()).pathname + new URL(nutri.url()).search;
  await tresModos(retornoComRisco, '?ok=respondida_risco', () => expect(regiaoDaConversa(nutri)).toHaveText(D9.enviadaComRisco));
  expect(falhas).toEqual([]);
  // continua na fila
  await nutri.goto('/painel/duvidas');
  await expect(nutri.locator(`a[href="/painel/duvidas/${id}"]`)).toHaveCount(1);
  // no app: nunca "respondeu em Mensagens" enquanto a dúvida estiver aberta
  const paciente = await entrarComo(browser, CHAT_DUVIDA.email, CHAT_DUVIDA.senha, '10.9.25.52');
  try {
    // 16/12/2026: espera o login antes de abrir a conversa (como o teste da T9 acima). Sem a espera, o `goto` corria com o
    // login e caía em /entrar, e o "0" passava sem olhar a conversa. Na conversa de verdade, as dúvidas que os testes da T9
    // acima responderam mostram "respondeu" (é o certo): o que não pode ter o aviso é a dúvida com o sinal de risco.
    await expect(paciente).toHaveURL(/\/p\//, { timeout: ESPERA_DO_SERVIDOR });
    await paciente.goto('/p/plano/ia?ler=1');
    const comRiscoNoApp = paciente.getByRole('main').locator('li').filter({ hasText: DUVIDA_COM_RISCO });
    await expect(comRiscoNoApp).toHaveCount(1);
    await expect(comRiscoNoApp.getByText(D9.noApp)).toHaveCount(0);
  } finally {
    await paciente.context().close();
  }
  // "Marcar como vista" depois do contato fecha
  await nutri.goto(`/painel/duvidas/${id}`);
  await nutri.getByRole('button', { name: 'Marcar como vista' }).click();
  // E2E do PR 3: espera o redirect da action (como em ia-nutri-paciente.spec.ts) — o `goto` logo depois do clique corria com ela
  await expect(nutri).toHaveURL(/\/painel\/duvidas\?vista=1$/);
  await nutri.goto('/painel/duvidas');
  await expect(nutri.locator(`a[href="/painel/duvidas/${id}"]`)).toHaveCount(0);
});

// ——— T10: recados (US-448; RN-462, RN-463). Bloco de IP: 10.9.25.60 a 10.9.25.69 — a paciente do recado no app .60, o
// painel sem JavaScript .61. A semente cria, a cada execução, no consultório novo do chat, a paciente do recado (com app) e um
// paciente sem app, os dois com a etiqueta "Avisos E2E" ———
const CHAT_RECADO = { email: 'chat-recado-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const RECADO = {
  enviado: 'Recado enviado para 1 paciente.',
  vazio: 'Escreva o recado.',
  // rodada da T10 (I2; CH-D83, provisório)
  conferir: 'Não foi possível confirmar o envio. Confira em Recados se o recado saiu antes de tentar de novo.',
  vaiPara: 'Vai para 1 paciente no app.',
  semApp: '1 paciente sem acesso ao app não recebe.',
};

test('T10: axe de Recados e de Novo recado (edição, erro e revisão), nos três modos; a 400 px, sem rolagem lateral (rodada da T10, M3)', async () => {
  const falhas: string[] = [];
  for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
    await escolherTema(nutri, tema);
    await nutri.emulateMedia({ colorScheme: aparelho });
    await nutri.goto('/painel/mensagens/recados');
    await expect(nutri.getByRole('heading', { level: 1, name: 'Recados' })).toBeVisible();
    for (const v of await violacoes(nutri)) falhas.push(`${tema} /painel/mensagens/recados — ${v}`);
    await nutri.goto('/painel/mensagens/recados/novo');
    await nutri.waitForLoadState('networkidle');
    for (const v of await violacoes(nutri)) falhas.push(`${tema} /painel/mensagens/recados/novo — ${v}`);
    // o erro junto ao campo (texto vazio) e o da etiqueta
    await nutri.getByRole('button', { name: 'Revisar' }).click();
    await expect(nutri.getByText(RECADO.vazio)).toBeVisible();
    for (const v of await violacoes(nutri)) falhas.push(`${tema} erro do recado — ${v}`);
    await nutri.getByLabel('Pacientes com as etiquetas').check();
    await nutri.getByLabel('Avisos E2E').check();
    await nutri.getByLabel('Recado', { exact: true }).fill('Axe da revisão.');
    await nutri.getByRole('button', { name: 'Revisar' }).click();
    await expect(nutri.getByText(RECADO.vaiPara)).toBeVisible();
    for (const v of await violacoes(nutri)) falhas.push(`${tema} revisão do recado — ${v}`);
  }
  await escolherTema(nutri, 'Igual ao aparelho');
  await nutri.emulateMedia({ colorScheme: 'light' });
  expect(falhas).toEqual([]);
  // a 400 px: a lista e o formulário sem rolagem lateral
  await nutri.setViewportSize({ width: 400, height: 800 });
  try {
    for (const url of ['/painel/mensagens/recados', '/painel/mensagens/recados/novo']) {
      await nutri.goto(url);
      await nutri.waitForLoadState('networkidle');
      expect(await nutri.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), url).toBe(true);
    }
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 900 });
  }
});

test('rodada da T10 (I2): rede caída no "Revisar" e no "Enviar recado" — o texto e a etiqueta continuam; no envio, a revisão sem "Enviar recado" e o aviso para conferir em Recados', async () => {
  const texto = `Rede caída no recado. ${Date.now()}`;
  await nutri.goto('/painel/mensagens/recados/novo');
  await nutri.waitForLoadState('networkidle');
  await nutri.getByLabel('Pacientes com as etiquetas').check();
  await nutri.getByLabel('Avisos E2E').check();
  await nutri.getByLabel('Recado', { exact: true }).fill(texto);
  await nutri.context().setOffline(true);
  try {
    await nutri.getByRole('button', { name: 'Revisar' }).click();
    await expect(nutri.getByText('Não foi possível enviar. Tente de novo.')).toBeVisible();
    await expect(nutri.getByLabel('Recado', { exact: true })).toHaveValue(texto);
    await expect(nutri.getByLabel('Avisos E2E')).toBeChecked();
  } finally {
    await nutri.context().setOffline(false);
  }
  await nutri.getByRole('button', { name: 'Revisar' }).click();
  await expect(nutri.getByText(RECADO.vaiPara)).toBeVisible();
  await nutri.context().setOffline(true);
  try {
    await nutri.getByRole('button', { name: 'Enviar recado' }).click();
    // E2E do PR 3: o link "Recados" do aviso leva "(abre em nova aba)" só para o leitor de tela (sr-only) — o parágrafo inteiro
    await expect(nutri.locator('main p').filter({ hasText: 'Não foi possível confirmar o envio.' })).toHaveText(RECADO.conferir.replace('Recados', 'Recados (abre em nova aba)'));
    await expect(nutri.getByRole('button', { name: 'Enviar recado' })).toHaveCount(0);
    await expect(nutri.locator('input[type="hidden"][name="texto"]')).toHaveValue(texto);
  } finally {
    await nutri.context().setOffline(false);
  }
  await nutri.getByRole('button', { name: 'Voltar e editar' }).click();
  await expect(nutri.getByLabel('Recado', { exact: true })).toHaveValue(texto);
  await expect(nutri.getByLabel('Avisos E2E')).toBeChecked();
});

test('T10: recado por etiqueta — "Revisar" com o alcance, "Voltar e editar" guarda o texto e a etiqueta, "Enviar recado" → a paciente vê na conversa → "Lido por 1 de 1"', async ({ browser }) => {
  test.setTimeout(120_000);
  const texto = `O consultório fecha na sexta, dia 20. ${Date.now()}`;
  await nutri.goto('/painel/mensagens/recados');
  await nutri.getByRole('link', { name: 'Novo recado' }).click();
  await expect(nutri).toHaveURL(/\/painel\/mensagens\/recados\/novo$/);
  await nutri.waitForLoadState('networkidle');
  await nutri.getByLabel('Pacientes com as etiquetas').check();
  await nutri.getByLabel('Avisos E2E').check();
  await nutri.getByLabel('Recado', { exact: true }).fill(texto);
  await nutri.getByRole('button', { name: 'Revisar' }).click();
  await expect(nutri.getByText(RECADO.vaiPara)).toBeVisible();
  await expect(nutri.getByText(RECADO.semApp)).toBeVisible();
  await expect(nutri.getByText('Depois de enviado, o recado não pode ser apagado.')).toBeVisible();
  await expect(nutri.getByText(texto)).toBeVisible();
  // a revisão é a confirmação; "Voltar e editar" devolve o texto e a etiqueta
  await nutri.getByRole('button', { name: 'Voltar e editar' }).click();
  await expect(nutri.getByLabel('Recado', { exact: true })).toHaveValue(texto);
  await expect(nutri.getByLabel('Recado', { exact: true })).toBeFocused();
  await expect(nutri.getByLabel('Avisos E2E')).toBeChecked();
  await expect(nutri.getByLabel('Pacientes com as etiquetas')).toBeChecked();
  await nutri.getByRole('button', { name: 'Revisar' }).click();
  await nutri.getByRole('button', { name: 'Enviar recado' }).click();
  await expect(nutri).toHaveURL(/\/painel\/mensagens\/recados\?ok=enviado&n=1&r=[0-9a-f]{8}$/);
  const retorno = nutri.locator('main p[role="status"]');
  await expect(retorno).toHaveText(RECADO.enviado);
  await expect(retorno).toBeFocused();
  const linha = nutri.getByRole('row').filter({ hasText: texto.slice(0, 40) });
  await expect(linha).toContainText('Etiquetas: Avisos E2E');
  await expect(linha).toContainText('Lido por 0 de 1');

  const paciente = await entrarComo(browser, CHAT_RECADO.email, CHAT_RECADO.senha, '10.9.25.60');
  try {
    await expect(paciente).toHaveURL(/\/p\//, { timeout: ESPERA_DO_SERVIDOR });
    await paciente.goto('/p/mensagens');
    const item = listaDoApp(paciente).locator('li').filter({ hasText: texto });
    await expect(item).toContainText('Recado do consultório ·');
    // a conversa nasceu do recado, sem liberação: só leitura
    await expect(paciente.getByText('Por enquanto, sua nutricionista só envia recados por aqui.', { exact: false })).toBeVisible();
    await expect(paciente.getByLabel(NO_APP.campo)).toHaveCount(0);
  } finally {
    await paciente.context().close();
  }
  await nutri.goto('/painel/mensagens/recados');
  await expect(nutri.getByRole('row').filter({ hasText: texto.slice(0, 40) })).toContainText('Lido por 1 de 1');
  // CH-D42: a conversa só de recado não aparece em "Conversas"
  await nutri.goto('/painel/mensagens?busca=Paciente%20Recado');
  await expect(nutri.locator('[data-guia="mensagens-caixa"]')).toHaveCount(0);
});

test('T10: sem JavaScript, "Revisar", "Voltar e editar" e "Enviar recado" (até ?ok=) funcionam pela Server Action — nunca a página de erro', async ({ browser }) => {
  const semJs = await browser.newContext({ storageState: await nutri.context().storageState(), javaScriptEnabled: false, extraHTTPHeaders: { 'x-forwarded-for': '10.9.25.61' } });
  const page = await semJs.newPage();
  try {
    await page.goto('/painel/mensagens/recados/novo');
    await page.getByLabel('Recado', { exact: true }).fill('Sem JavaScript.');
    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Novo recado' })).toBeVisible();
    await expect(page.getByText('Sem JavaScript.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar recado' })).toBeVisible();
    await page.getByRole('button', { name: 'Voltar e editar' }).click();
    await expect(page.getByLabel('Recado', { exact: true })).toHaveValue('Sem JavaScript.');
    // rodada da T10 (M3): "Enviar recado" sem JS, pela etiqueta (o grupo fica à vista sem JS), até ?ok=
    await page.getByLabel('Pacientes com as etiquetas').check();
    await page.getByLabel('Avisos E2E').check();
    await page.getByRole('button', { name: 'Revisar' }).click();
    await page.getByRole('button', { name: 'Enviar recado' }).click();
    await expect(page).toHaveURL(/\/painel\/mensagens\/recados\?ok=enviado&n=1&r=[0-9a-f]{8}$/);
    await expect(page.locator('main p[role="status"]')).toHaveText(RECADO.enviado);
  } finally {
    await semJs.close();
  }
});
