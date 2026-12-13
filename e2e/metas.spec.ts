import { devices, expect, test } from '@playwright/test';
import { violacoesNoPainel } from './documentos';
import { entrarComo } from './helpers';
import { darMetaPeloPainel } from './metas';
import { pacienteNoPortal } from './portal';

// Plano 27, Tarefa 8 (CS-523, US-528, US-529, RN-547, RN-548): a meta de ponta a ponta — a nutricionista atribui no painel,
// a paciente marca "Cumpri" em Hoje a 360 px (1 toque: aria-pressed, a região de status anuncia e o foco fica no botão),
// troca em "Minhas metas", a falha sem internet desfaz, e a nutricionista vê o registro nos 7 dias. Paciente novo a cada
// execução (QP-D61). Bloco de IP deste spec: 10.9.127.40 a 10.9.127.49 (a nutricionista .40, a paciente .41); o
// questionario.spec usa .1 a .9, o acessibilidade.spec .20 a .22 e o acessibilidade-painel.spec .30.
//
// "Ontem": a meta criada pela tela começa hoje (US-528: início de hoje a +30), então "Ontem" aparece como "Antes do
// início" e não tem botões; o registro de ontem é provado em src/modules/metas/paciente.test.ts e na rota
// (src/app/api/p/metas/[metaId]/route.test.ts). Sem escrita direta no banco pelo E2E.
const NUTRI = { email: 'nutri-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const sufixo = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

test('CS-523: atribuir no painel → "Cumpri" em Hoje a 360 px (marcado, anunciado, foco no botão) → trocar em "Minhas metas" → a nutricionista vê nos 7 dias', async ({ browser }) => {
  test.setTimeout(180_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.127.40', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  const paciente = await pacienteNoPortal(browser, nutri, '10.9.127.41', undefined, { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } });
  const titulo = `Beber 2 L de água por dia ${sufixo()}`;
  await darMetaPeloPainel(nutri, paciente.prontuario, titulo);
  const page = paciente.page;
  const semRolagem = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  // Hoje: o card com a meta e os dois botões, nenhum marcado
  await page.goto('/p/inicio');
  await page.waitForLoadState('networkidle'); // hidratado: o toque chega ao onClick
  const card = page.getByRole('region', { name: 'Metas de hoje' });
  await expect(card).toBeVisible();
  const meta = card.getByRole('group', { name: titulo });
  // `exact`: sem ele, "Cumpri" casa também "Não cumpri" (o nome acessível é comparado por trecho)
  const cumpri = meta.getByRole('button', { name: 'Cumpri', exact: true });
  const naoCumpri = meta.getByRole('button', { name: 'Não cumpri' });
  await expect(cumpri).toHaveAttribute('aria-pressed', 'false');
  await expect(naoCumpri).toHaveAttribute('aria-pressed', 'false');
  expect(await semRolagem(), '360 px com o card').toBe(true);

  // 1 toque: marcado, anunciado na região de status do card, foco no botão
  await cumpri.click();
  await expect(cumpri).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByRole('status')).toHaveText('Registrado: cumpriu hoje.');
  await expect(cumpri).toBeFocused();
  expect(await violacoesNoPainel(page), 'Hoje com o card e o status').toEqual([]);
  // gravado: de volta a Hoje, continua marcado
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(cumpri).toHaveAttribute('aria-pressed', 'true');

  // sem internet: a falha da §6.2, no item da meta (perto do botão), e o botão volta ao estado anterior ("Cumpri" continua
  // o marcado)
  await page.context().setOffline(true);
  await naoCumpri.click();
  await expect(card.getByRole('listitem').filter({ has: page.getByRole('group', { name: titulo }) }).getByRole('alert')).toHaveText('Não foi possível registrar. Confira a internet e tente de novo.');
  await expect(naoCumpri).toHaveAttribute('aria-pressed', 'false');
  await expect(cumpri).toHaveAttribute('aria-pressed', 'true');
  await page.context().setOffline(false);

  // "Ver minhas metas": trocar o de hoje; ontem é "Antes do início" (a meta começou hoje), os dias anteriores só em leitura
  await card.getByRole('link', { name: 'Ver minhas metas' }).click();
  await expect(page).toHaveURL(/\/p\/metas$/);
  await expect(page).toHaveTitle('Minhas metas');
  await expect(page.getByRole('heading', { level: 1, name: 'Minhas metas' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('Você pode marcar hoje e ontem.')).toBeVisible();
  const hoje = page.getByRole('group', { name: `${titulo} Hoje` });
  await expect(hoje.getByRole('button', { name: 'Cumpri', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await hoje.getByRole('button', { name: 'Não cumpri' }).click();
  await expect(hoje.getByRole('button', { name: 'Não cumpri' })).toHaveAttribute('aria-pressed', 'true');
  await expect(hoje.getByRole('button', { name: 'Cumpri', exact: true })).toHaveAttribute('aria-pressed', 'false');
  // o status no item da meta, logo depois dos dias (perto do botão tocado)
  const itemDaMeta = page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name: titulo }) });
  await expect(itemDaMeta.getByRole('status')).toHaveText('Registrado: não cumpriu hoje.');
  await expect(hoje.getByRole('button', { name: 'Não cumpri' })).toBeFocused();
  await expect(page.getByRole('group', { name: `${titulo} Ontem` })).toHaveCount(0);
  await expect(page.getByText('Ontem: Antes do início')).toBeVisible();
  const anteriores = page.getByRole('list', { name: 'Dias anteriores' });
  await expect(anteriores.getByRole('listitem')).toHaveCount(5);
  await expect(anteriores.getByRole('button')).toHaveCount(0);
  expect(await semRolagem(), '360 px em Minhas metas').toBe(true);
  expect(await violacoesNoPainel(page), 'Minhas metas com o status').toEqual([]);

  // a nutricionista vê o registro de hoje nos 7 dias (o último dia da faixa)
  await nutri.goto(`${paciente.prontuario}/plano-alimentar`);
  const faixa = nutri.getByRole('list', { name: 'Últimos 7 dias' }).first();
  await expect(faixa.getByRole('listitem').last()).toContainText('Não cumpriu');
  await expect(faixa.getByRole('listitem').nth(5)).toContainText('Antes do início');
  await page.context().close();
  await nutri.context().close();
});

test('US-529 "Meta encerrada": a nutricionista encerra e a tela antiga recebe "Esta meta não está mais ativa."; a meta some de Hoje e de "Minhas metas"', async ({ browser }) => {
  test.setTimeout(180_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.127.42', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  const paciente = await pacienteNoPortal(browser, nutri, '10.9.127.43', undefined, devices['Pixel 7']);
  const titulo = `Caminhar 30 minutos ${sufixo()}`;
  const metaId = await darMetaPeloPainel(nutri, paciente.prontuario, titulo);
  const page = paciente.page;
  await page.goto('/p/inicio');
  await page.waitForLoadState('networkidle');
  const card = page.getByRole('region', { name: 'Metas de hoje' });
  await expect(card.getByRole('group', { name: titulo })).toBeVisible();

  // a nutricionista encerra pelo registro da meta (a tela da paciente continua aberta)
  await nutri.goto(`${paciente.prontuario}/plano-alimentar/metas/${metaId}`);
  await nutri.getByText('Encerrar', { exact: true }).first().click();
  nutri.once('dialog', (d) => void d.accept());
  await nutri.getByRole('button', { name: 'Encerrada sem alcançar' }).first().click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Meta encerrada.' })).toBeVisible();

  const meta = card.getByRole('group', { name: titulo });
  const cumpri = meta.getByRole('button', { name: 'Cumpri', exact: true });
  await cumpri.click();
  await expect(card.getByRole('listitem').filter({ has: page.getByRole('group', { name: titulo }) }).getByRole('alert')).toHaveText('Esta meta não está mais ativa.');
  await expect(cumpri).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)(, |$)/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Metas de hoje' })).toHaveCount(0);
  await page.goto('/p/metas');
  await expect(page.getByText('Nenhuma meta ativa no momento.')).toBeVisible();
  await page.context().close();
  await nutri.context().close();
});
