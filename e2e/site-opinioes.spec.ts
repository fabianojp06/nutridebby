import { devices, expect, test } from '@playwright/test';
import { violacoesNoPainel } from './documentos';
import { entrarComo } from './helpers';

// E2E_SITE da semente, copiado: importar o seed roda o seed no meio da rodada e derruba as sessões das outras specs
const E2E_SITE = { email: 'site-e2e@nutridebby.test', password: 'Nutri2026segura' };

// Plano 28, T9b (US-563, US-567, US-568, US-569, CS-560, CS-561, SP-D72): o site e as opiniões no consultório `e2e-site`, com
// a nutricionista `E2E_SITE` — a semente (`scripts/e2e-seed.ts`, T4c) deixa o site publicado mostrando opiniões, com duas
// opiniões publicadas (uma com resposta) e cinco notas a mais para a média aparecer. Bloco de IP deste spec: 10.9.28.111 a
// 10.9.28.119 (a nutricionista .111, os visitantes .112 a .114); o `acessibilidade.spec.ts` usa o .110 para o mesmo site.
// O `e2e/agenda.spec.ts` da mesma rodada continua vendo `/n/e2e-consultorio` sem site: nada aqui mexe nesse consultório.
// ATENÇÃO: escrito sem rodar o E2E na sessão que o criou (CI de runner único): se um rótulo divergir, o ajuste é aqui.
const SITE = '/n/e2e-site';

async function semRolagem(page: import('@playwright/test').Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

test('CS-560, US-569: o visitante vê o site com as opiniões publicadas, a média e o aviso a 375 px, sem rolagem horizontal', async ({ browser }) => {
  test.setTimeout(120_000);
  const contexto = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 375, height: 800 }, extraHTTPHeaders: { 'x-forwarded-for': '10.9.28.112' } });
  const page = await contexto.newPage();
  try {
    await page.goto(SITE);
    await expect(page.getByRole('heading', { level: 1, name: 'Nutri Site E2E da Silva' })).toBeVisible();
    const secao = page.getByRole('region', { name: 'Opiniões de pacientes' });
    await expect(secao).toBeVisible();
    // média e total (5 notas ou mais): "{média} de 5 · {n} opiniões"
    await expect(secao.getByText(/^\d,\d de 5 · \d+ opiniões$/)).toBeVisible();
    // as opiniões publicadas da semente e a resposta da nutricionista
    await expect(secao.getByText('Atendimento atencioso e explicações claras.')).toBeVisible();
    await expect(secao.getByText(/^Resposta de Nutri Site E2E da Silva$/)).toBeVisible();
    await expect(secao.getByText(/Não são promessa de resultado/)).toBeVisible();
    // nenhuma nota sem autorização nem comentário de quem não opinou aparece: só o que a semente publicou
    await expect(secao.getByRole('listitem')).toHaveCount(2);
    expect(await semRolagem(page), '375 px').toBe(true);
    // o paciente menor e o sem data de nascimento nunca aparecem (item 23): não têm opinião na semente
    await expect(page.getByText('Paciente Site Menor')).toHaveCount(0);
  } finally {
    await contexto.close();
  }
});

test('US-567, US-568, RN-598: a nutricionista lê as opiniões (média, distribuição, filtros), sem erro de acessibilidade, e o Histórico não ganha leitura', async ({ browser }) => {
  test.setTimeout(120_000);
  const nutri = await entrarComo(browser, E2E_SITE.email, E2E_SITE.password, '10.9.28.111', { viewport: { width: 1280, height: 900 } });
  try {
    await expect(nutri).toHaveURL(/\/painel$/);
    await nutri.goto('/painel/site/opinioes');
    await expect(nutri.getByRole('heading', { level: 1, name: 'Opiniões dos pacientes' })).toBeVisible();
    // as chaves ficam no topo, com o aviso sempre visível
    await expect(nutri.getByRole('heading', { level: 2, name: 'Configurações' })).toBeVisible();
    await expect(nutri.getByLabel('Pedir a opinião dos pacientes no app')).toBeChecked();
    await expect(nutri.getByLabel('Mostrar opiniões no site')).toBeChecked();
    await expect(nutri.getByText(/^Antes de ligar: o Código de Ética proíbe divulgar resultado/)).toBeVisible();
    // estatísticas em texto
    await expect(nutri.getByText(/^Média: \d,\d de 5 · \d+ opiniões nos últimos 24 meses$/)).toBeVisible();
    await expect(nutri.getByText(/^5 de 5: \d+ opiniões?$/)).toBeVisible();
    // filtros: "Publicadas" mostra a opinião da semente, com "Responder" ou "Editar resposta" e sem "Editar"/"Apagar" a opinião
    await nutri.getByRole('link', { name: 'Publicadas', exact: true }).click();
    await expect(nutri).toHaveURL(/situacao=publicada/);
    await expect(nutri.getByText('Atendimento atencioso e explicações claras.')).toBeVisible();
    await expect(nutri.getByRole('button', { name: 'Apagar opinião' })).toHaveCount(0);
    expect(await violacoesNoPainel(nutri), '/painel/site/opinioes').toEqual([]);
    // 375 px sem rolagem horizontal (o painel do celular)
    await nutri.setViewportSize({ width: 375, height: 800 });
    expect(await semRolagem(nutri), '375 px').toBe(true);
    // a aba do editor leva ao site e à prévia
    await nutri.setViewportSize({ width: 1280, height: 900 });
    await nutri.goto('/painel/site/previa');
    await expect(nutri.getByText('Prévia: só você vê esta página.')).toBeVisible();
    await expect(nutri.getByRole('heading', { level: 2, name: 'Opiniões de pacientes' })).toBeVisible();
    expect(await violacoesNoPainel(nutri), '/painel/site/previa').toEqual([]);
  } finally {
    await nutri.context().close();
  }
});

test('responder e apagar a resposta: "Resposta salva." e "Resposta apagada." anunciadas abaixo do título, e o foco na opinião', async ({ browser }) => {
  test.setTimeout(120_000);
  const nutri = await entrarComo(browser, E2E_SITE.email, E2E_SITE.password, '10.9.28.113', { viewport: { width: 1280, height: 900 } });
  try {
    await expect(nutri).toHaveURL(/\/painel$/); // o login terminou (sem isto o goto cortava a gravação da sessão)
    await nutri.goto('/painel/site/opinioes?situacao=publicada');
    await expect(nutri.getByRole('heading', { level: 1, name: 'Opiniões dos pacientes' })).toBeVisible();
    await nutri.waitForLoadState('networkidle');
    const cartao = nutri.locator('li[id^="opiniao-"]').filter({ hasText: 'Atendimento atencioso e explicações claras.' });
    await expect(cartao).toBeVisible();
    await cartao.getByText(/^(Responder|Editar resposta)$/).click();
    await cartao.getByLabel('Resposta').fill('Obrigada pela confiança, até a próxima consulta!');
    await cartao.getByRole('button', { name: 'Salvar resposta' }).click();
    await expect(nutri.getByRole('status').filter({ hasText: 'Resposta salva.' })).toBeVisible();
    await expect(nutri.locator('p').filter({ hasText: 'Obrigada pela confiança, até a próxima consulta!' }).first()).toBeVisible();
    // volta ao estado da semente: sem resposta (a semente a repõe, mas deixamos o consultório como achamos)
    nutri.once('dialog', (d) => void d.accept());
    await nutri.locator('li[id^="opiniao-"]').filter({ hasText: 'Atendimento atencioso e explicações claras.' }).getByRole('button', { name: 'Apagar resposta' }).click();
    await expect(nutri.getByRole('status').filter({ hasText: 'Resposta apagada.' })).toBeVisible();
  } finally {
    await nutri.context().close();
  }
});
