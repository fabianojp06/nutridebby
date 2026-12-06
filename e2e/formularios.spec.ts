import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { entrarComo } from './helpers';
import { escolherTema } from './painel';

// Plano 29 (US-603, US-604, RN-622 a RN-626, RNF-605): Formulários para imprimir de ponta a ponta. "Gerar PDF" na anamnese
// padrão volta à própria linha com "Gerando o PDF…" e, com o worker do E2E, "Baixar PDF"; o download é um PDF
// ("documento.pdf", a rota compartilhada `/api/arquivos`, TN-D78). Do editor do modelo, "Imprimir em branco" leva à linha
// dele com o foco. Axe nos temas claro e escuro.
// Conta própria (E2E_FORMULARIOS, consultório NOVO a cada `pnpm e2e:seed`): a linha começa sempre em "Gerar PDF" (no
// consultório do E2E, o PDF de uma execução anterior já estaria pronto). Credencial copiada (importar o seed roda o seed).
// Bloco de IP do Plano 29 para formulários: 10.9.29.120–.129 (TN-D60) — esta spec usa o .120.
const FORMULARIOS = { email: 'formularios-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const TELA = '/painel/configuracoes/formularios';
const LINHA = 'Anamnese — Anamnese geral';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
test.describe.configure({ mode: 'serial' });

let nutri: Page;
let modeloId: string;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(60_000);
  nutri = await entrarComo(browser, FORMULARIOS.email, FORMULARIOS.senha, '10.9.29.120', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
});

test.afterAll(async () => {
  await nutri?.context().close();
});

const linha = () => nutri.locator('li', { hasText: LINHA });

test('o cartão do hub abre a tela: h1, a introdução e as seções Anamnese e Avaliação física (sem o questionário)', async () => {
  await nutri.goto('/painel/configuracoes');
  await nutri.getByRole('link', { name: /Formulários para imprimir/ }).click();
  await expect(nutri).toHaveURL(new RegExp(`${TELA}$`));
  await expect(nutri.getByRole('heading', { level: 1, name: 'Formulários para imprimir' })).toBeVisible();
  await expect(nutri.getByText('Fichas em branco com a sua marca, para preencher à mão na consulta')).toBeVisible(); // a introdução visível (a outra frase é só do resumo para leitor de tela)
  await expect(nutri.getByRole('heading', { level: 2 })).toHaveText(['Anamnese', 'Avaliação física']);
  await expect(nutri.getByRole('button', { name: `Gerar PDF: ${LINHA}` })).toBeVisible();
  await expect(nutri.getByRole('button', { name: 'Gerar PDF: Folha de avaliação física' })).toBeVisible();
  modeloId = ((await linha().getAttribute('id')) ?? '').replace(/^modelo-/, '');
  expect(modeloId).toMatch(/^[0-9a-f-]{36}$/);
});

test('"Gerar PDF": a linha mostra "Gerando o PDF…" e, com o worker, "Baixar PDF"; o download é um PDF', async () => {
  test.setTimeout(90_000);
  await nutri.goto(TELA);
  await nutri.getByRole('button', { name: `Gerar PDF: ${LINHA}` }).click();
  // o foco volta à linha depois da navegação (FocoNaAncora key={envio}), não ao topo
  await expect(linha()).toBeFocused();
  await expect(nutri).toHaveURL(new RegExp(`${TELA}\\?envio=\\d+#modelo-${modeloId}$`));
  await expect(linha().getByRole('status')).toHaveText(/Gerando o PDF…|PDF pronto\./);
  const baixar = linha().getByRole('link', { name: `Baixar PDF: ${LINHA}` });
  await expect(baixar).toBeVisible({ timeout: 60_000 }); // RNF-602: pronto em até 30 s (a consulta é a cada 3 s)
  await expect(linha().getByRole('status')).toHaveText('PDF pronto.');
  // o download: 302 para a URL assinada, que baixa como "documento.pdf"
  const [download] = await Promise.all([nutri.waitForEvent('download'), baixar.click()]);
  expect(download.suggestedFilename()).toBe('documento.pdf');
  const r = await nutri.request.get((await baixar.getAttribute('href'))!);
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toBe('application/pdf');
  expect((await r.body()).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  // recarregar não gera de novo: o PDF da mesma chave é reaproveitado (RN-622)
  await nutri.reload();
  await expect(linha().getByRole('link', { name: `Baixar PDF: ${LINHA}` })).toBeVisible();
});

test('do editor do modelo, "Imprimir em branco" leva à linha do modelo com o foco', async () => {
  await nutri.goto(`/painel/anamnese/modelos/${modeloId}`);
  await nutri.getByRole('link', { name: 'Imprimir em branco' }).click();
  await expect(nutri).toHaveURL(new RegExp(`${TELA}\\?modelo=${modeloId}#modelo-${modeloId}$`));
  await expect(nutri.locator(`#modelo-${modeloId}`)).toBeFocused();
  await expect(nutri.getByText('Este modelo não está disponível para impressão', { exact: false })).toHaveCount(0);
});

test('?modelo= de um modelo que não está na lista: o texto "indisponível" na região que recebe o foco', async () => {
  await nutri.goto(`${TELA}?modelo=00000000-0000-4000-8000-000000000000`);
  await expect(nutri.getByRole('status').filter({ hasText: 'Este modelo não está disponível para impressão (arquivado ou sugestão da IA ainda não aprovada).' })).toBeFocused();
});

test('axe sem violações na tela e no editor com o botão, nos temas claro e escuro', async () => {
  test.setTimeout(90_000);
  const falhas: string[] = [];
  try {
    for (const tema of ['Claro', 'Escuro'] as const) {
      await escolherTema(nutri, tema);
      for (const url of [TELA, `${TELA}?modelo=${modeloId}#modelo-${modeloId}`, `/painel/anamnese/modelos/${modeloId}`]) {
        await nutri.goto(url);
        await nutri.waitForLoadState('networkidle');
        const r = await new AxeBuilder({ page: nutri }).withTags(TAGS).analyze();
        for (const v of r.violations) falhas.push(`${tema} ${url} — ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
        for (const v of r.incomplete.filter((i) => i.id === 'color-contrast')) falhas.push(`${tema} ${url} — incompleto color-contrast: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      }
    }
  } finally {
    await escolherTema(nutri, 'Igual ao aparelho');
  }
  expect(falhas).toEqual([]);
});
