import { expect, test, type Page } from '@playwright/test';
import { MSG_OPINIAO_PACIENTE as MSG } from '../src/modules/site/constantes';
import { entrarComo } from './helpers';

// Plano 28, PR 2 (US-565, US-566, US-568, US-569, RN-574 a RN-581): o paciente novo opina com autorização, a nutricionista
// publica, ele altera, retira a autorização e apaga a opinião — e o site público acompanha cada passo. Roda no consultório
// `e2e-site-portal` (semente T9c: um paciente elegível sem opinião e a nutricionista que publica), à parte do `e2e-site`,
// porque a publicação aparece no site e as outras specs contam as opiniões de lá (duas no site, "5 de 5") em paralelo.
// A spec termina sem opinião nenhuma (o "Apagar minha opinião"), e a semente também a apaga, para repetir no mesmo banco.
// IPs 10.9.28.118 (o paciente) e 10.9.28.119 (a nutricionista), do bloco do Plano 28 (SP-D54).
// ATENÇÃO: escrito sem rodar o E2E na sessão que o criou (CI de runner único): se um rótulo divergir, o ajuste é aqui.
// E2E_SITE_PORTAL da semente, copiado: importar o seed roda o seed no meio da rodada e derruba as sessões das outras specs
const E2E_SITE_PORTAL = {
  slug: 'e2e-site-portal',
  nomeProfissional: 'Nutri Portal E2E da Silva',
  nutri: { email: 'site-portal-nutri-e2e@nutridebby.test', password: 'Nutri2026segura' },
  paciente: { email: 'site-portal-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Paciente Portal Opinião' },
};
const { slug, nomeProfissional, nutri: NUTRI, paciente: PACIENTE } = E2E_SITE_PORTAL;
const SITE = `/n/${slug}`;
const COMENTARIO = 'Fui bem acolhida e entendi cada orientação.';
const COMENTARIO_NOVO = 'Atendimento muito bom, voltarei com prazer.';

async function aviso(page: Page, texto: string) {
  await expect(page.getByRole('status').filter({ hasText: texto })).toBeVisible();
}

/** O site público do consultório, visto sem login (outro contexto não é preciso: a página pública não depende da sessão). */
async function opinioesNoSite(page: Page, comentario: string) {
  await page.goto(SITE);
  await expect(page.getByRole('heading', { level: 1, name: nomeProfissional })).toBeVisible();
  return page.getByText(comentario);
}

test('US-565, US-566: o paciente novo opina com autorização, a nutricionista publica, ele altera, retira a autorização e apaga', async ({ browser }) => {
  test.setTimeout(180_000);
  const paciente = await entrarComo(browser, PACIENTE.email, PACIENTE.password, '10.9.28.118', { viewport: { width: 390, height: 844 } });
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.password, '10.9.28.119', { viewport: { width: 1280, height: 900 } });
  try {
    await expect(paciente).toHaveURL(/\/p\//);
    await expect(nutri).toHaveURL(/\/painel$/);

    // 1. a tela de opinar (ainda sem opinião): o formulário, com a autorização de publicar desmarcada
    await paciente.goto('/p/opiniao');
    await expect(paciente.getByRole('heading', { level: 1, name: MSG.titulo })).toBeVisible();
    const caixa = paciente.getByRole('checkbox', { name: MSG.autorizo(nomeProfissional) });
    await expect(caixa).not.toBeChecked();

    // 2. envia a nota e o comentário, com autorização: a confirmação, a opinião enviada e "Ainda não está no site"
    await paciente.getByRole('radio', { name: MSG.nota(5, 'Muito bom') }).check();
    await paciente.getByLabel(MSG.comentario).fill(COMENTARIO);
    await caixa.check();
    await paciente.getByRole('button', { name: MSG.enviar, exact: true }).click();
    await aviso(paciente, MSG.enviada);
    await expect(paciente.locator('p').filter({ hasText: COMENTARIO }).first()).toBeVisible();
    await expect(paciente.getByText(MSG.aindaNaoNoSite)).toBeVisible();
    // antes de a nutricionista publicar, o site não mostra o comentário
    const publico = await paciente.context().newPage();
    expect(await (await opinioesNoSite(publico, COMENTARIO)).count(), 'antes de publicar').toBe(0);

    // 3. a nutricionista lê e publica no site
    await nutri.goto('/painel/site/opinioes');
    const cartao = nutri.locator('li[id^="opiniao-"]').filter({ hasText: COMENTARIO });
    await expect(cartao).toBeVisible();
    await cartao.getByRole('button', { name: 'Publicar no site' }).click();
    await expect(cartao).toHaveCount(0); // a lista (filtro "Novas") já não traz a opinião publicada: a action terminou
    await expect(await opinioesNoSite(publico, COMENTARIO)).toBeVisible();

    // 4. o paciente vê "No site", altera a nota e o comentário: a opinião sai do site até a nutricionista ler de novo
    await paciente.reload();
    await expect(paciente.getByText(MSG.noSite, { exact: true })).toBeVisible();
    await paciente.getByRole('radio', { name: MSG.nota(4, 'Bom') }).check();
    await paciente.getByLabel(MSG.comentario).fill(COMENTARIO_NOVO);
    await paciente.getByRole('button', { name: MSG.salvarAlteracoes, exact: true }).click();
    await aviso(paciente, MSG.alteradaNoSite);
    await expect(paciente.locator('p').filter({ hasText: COMENTARIO_NOVO }).first()).toBeVisible();
    await expect(paciente.getByText(MSG.aindaNaoNoSite)).toBeVisible();
    expect(await (await opinioesNoSite(publico, COMENTARIO)).count(), 'comentário antigo fora do site').toBe(0);
    expect(await (await opinioesNoSite(publico, COMENTARIO_NOVO)).count(), 'comentário novo ainda não lido').toBe(0);

    // 5. a nutricionista publica a versão nova; depois o paciente retira a autorização e a opinião some do site
    await nutri.goto('/painel/site/opinioes');
    const cartaoNovo = nutri.locator('li[id^="opiniao-"]').filter({ hasText: COMENTARIO_NOVO });
    await expect(cartaoNovo).toBeVisible();
    await cartaoNovo.getByRole('button', { name: 'Publicar no site' }).click();
    await expect(cartaoNovo).toHaveCount(0);
    await expect(await opinioesNoSite(publico, COMENTARIO_NOVO)).toBeVisible();

    await paciente.reload();
    paciente.once('dialog', (d) => void d.accept());
    await paciente.getByRole('button', { name: MSG.retirar, exact: true }).click();
    await aviso(paciente, MSG.retirada);
    await expect(paciente.getByRole('button', { name: MSG.retirar, exact: true })).toHaveCount(0);
    await expect(paciente.locator('p').filter({ hasText: COMENTARIO_NOVO }).first()).toBeVisible(); // a opinião continua no app
    expect(await (await opinioesNoSite(publico, COMENTARIO_NOVO)).count(), 'retirada: fora do site').toBe(0);

    // 6. desfaz o efeito: "Apagar minha opinião" deixa o consultório como a semente o deixou (sem opinião)
    await paciente.goto('/p/opiniao');
    paciente.once('dialog', (d) => void d.accept());
    await paciente.getByRole('button', { name: MSG.apagar, exact: true }).click();
    await aviso(paciente, MSG.apagada);
    await expect(paciente.getByRole('button', { name: MSG.enviar, exact: true })).toBeVisible();
  } finally {
    await paciente.context().close();
    await nutri.context().close();
  }
});
