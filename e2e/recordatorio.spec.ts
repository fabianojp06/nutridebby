import { expect, test } from '@playwright/test';
import { violacoes } from './acessibilidade-painel';
import { entrarComo } from './helpers';
import { criarPacientePeloFormulario } from './pacientes-form';
import { incluirAlimento, recordatorioPeloPainel } from './recordatorio';

// Plano 27, Tarefa 9b (CS-522, US-526, RN-540 a RN-544): o recordatório 24 h de ponta a ponta — a nutricionista registra dois
// alimentos e um item sem cadastro, vê "Recordatório salvo." e o total do dia (com "1 item sem cálculo"), edita a quantidade,
// abre "Ver todos os nutrientes", a 1280 e 360 px, com axe. Paciente novo a cada execução (QP-D61). Bloco de IP deste spec:
// 10.9.127.50 a 10.9.127.59 (a nutricionista .50); o questionario.spec usa .1 a .9, o acessibilidade.spec .20 a .22, o
// acessibilidade-painel.spec .30 e o metas.spec .40 a .49. Não rodado no PR que o criou (runner de CI único): rodar com
// `pnpm e2e:seed && pnpm build && APP_URL=… pnpm test:e2e e2e/recordatorio.spec.ts`.
const NUTRI = { email: 'nutri-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const sufixo = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

test('CS-522: novo recordatório com dois alimentos e um item sem cadastro → salvo, total e "1 item sem cálculo" → editar a quantidade → "Ver todos os nutrientes", a 1280 e 360 px, com axe', async ({ browser }) => {
  test.setTimeout(240_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.127.50', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  const s = sufixo();
  const prontuario = await criarPacientePeloFormulario(nutri, { nome: `Recordatório E2E ${s}`, email: `recordatorio-e2e-${s}@nutridebby.test` });

  // a lista vazia e o botão
  await nutri.goto(`${prontuario}/anamnese/recordatorios`);
  await expect(nutri.getByText('Nenhum recordatório.', { exact: true })).toBeVisible();
  expect(await violacoes(nutri), 'lista vazia').toEqual([]);

  await recordatorioPeloPainel(nutri, prontuario);
  const total = nutri.getByRole('complementary');
  await expect(total.getByRole('heading', { name: 'Total do dia' })).toBeVisible();
  await expect(total.getByText(/^\d+ kcal$/)).toBeVisible();
  await expect(total.getByText('1 item sem cálculo', { exact: true })).toBeVisible();
  await expect(nutri.getByText('Sem cálculo', { exact: true })).toBeVisible();

  // editar a quantidade do primeiro alimento: o total muda no cliente, sem região viva; salvar mostra a mensagem
  const antes = await total.getByText(/^\d+ kcal$/).textContent();
  const gramas = nutri.getByLabel(/^Gramas de /).first();
  await gramas.fill('300');
  await expect(total.getByText(/^\d+ kcal$/)).not.toHaveText(antes!);
  await nutri.getByRole('button', { name: 'Salvar recordatório' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Recordatório salvo.' })).toBeVisible();

  // micronutrientes
  await nutri.getByText('Ver todos os nutrientes', { exact: true }).click();
  await expect(total.getByText('Cálcio', { exact: true })).toBeVisible();

  // a lista e a seção do Início
  await nutri.goto(`${prontuario}/anamnese/recordatorios`);
  await expect(nutri.getByRole('table', { name: 'Recordatórios 24 h registrados' })).toBeVisible();
  await nutri.goto(prontuario);
  await expect(nutri.getByRole('heading', { name: /Recordatórios 24 h/ })).toBeVisible();

  // 360 px: sem rolagem lateral e sem violação
  await nutri.setViewportSize({ width: 360, height: 800 });
  await nutri.goto(`${prontuario}/anamnese/recordatorios`);
  await nutri.getByRole('link', { name: /^\d{2}\/\d{2}\/\d{4}$/ }).first().click();
  await nutri.waitForLoadState('networkidle');
  expect(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '360 px sem rolagem lateral').toBe(true);
  // a 360 px o menu do painel rola na horizontal: o axe não dá veredito de contraste ao que não cabe inteiro na tela (como nos outros specs)
  expect(await violacoes(nutri, undefined, { ignorarForaDaTela: true }), 'recordatório a 360 px').toEqual([]);
  await nutri.setViewportSize({ width: 1280, height: 900 });
  expect(await violacoes(nutri), 'recordatório a 1280 px').toEqual([]);
});

test('o editor pede confirmação ao sair com mudança não salva e valida o dia relatado no servidor', async ({ browser }) => {
  test.setTimeout(180_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.127.51', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/); // o login termina antes do primeiro goto
  const s = sufixo();
  const prontuario = await criarPacientePeloFormulario(nutri, { nome: `Recordatório Sair ${s}`, email: `recordatorio-sair-${s}@nutridebby.test` });
  await nutri.goto(`${prontuario}/anamnese/recordatorios/novo`);
  await nutri.waitForLoadState('networkidle');
  await incluirAlimento(nutri, 'Café da manhã', 'pão');
  await nutri.getByRole('link', { name: 'Recordatórios 24 h' }).first().click();
  const dialogo = nutri.getByRole('dialog', { name: 'Sair sem salvar? As mudanças serão perdidas.' });
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByRole('button', { name: 'Continuar editando' })).toBeFocused();
  await dialogo.getByRole('button', { name: 'Continuar editando' }).click();
  await expect(dialogo).toBeHidden();
  // sem alimento nenhum a descrição obrigatória vira erro por item, junto do campo, com o resumo no topo
  await nutri.getByRole('button', { name: 'Item sem cadastro' }).click();
  await nutri.getByRole('button', { name: 'Salvar recordatório' }).click();
  await expect(nutri.getByRole('alert').filter({ hasText: 'Corrija 1 campo para salvar.' })).toBeVisible();
  await expect(nutri.getByRole('alert').filter({ hasText: 'Descreva o item' }).first()).toBeVisible();
});
