import { expect, test, type Page } from '@playwright/test';
import { entrarComo } from './helpers';
import { criarPacientePeloFormulario } from './pacientes-form';

// Plano 29 (US-600 a US-602, RN-602, RN-606, RN-608, RN-610, RNF-605, TN-D51, TN-D74): Tarefas e Notas de ponta a ponta.
// Da ficha da paciente, "Adicionar" > "Tarefa" abre "Nova tarefa" com ela escolhida; salva com prazo hoje; o menu mostra
// "Tarefas (1)"; a seção do Início mostra "Tarefas (1)" com o rótulo genérico (o título nunca vai ao HTML da ficha) e "Ver
// todos" abre a lista filtrada; concluir pela lista leva a "Tarefa concluída." com o foco na região da mensagem; o erro do
// formulário; "Excluir tarefa" com a confirmação; as notas com fixar, desafixar e o limite de 10 fixadas.
// Conta própria (E2E_TAREFAS, consultório NOVO a cada `pnpm e2e:seed`): o contador do menu e o limite das fixadas não
// dependem das outras specs, que rodam em paralelo no consultório do E2E. Credencial copiada (importar o seed roda o seed).
// Bloco de IP do Plano 29 para tarefas e notas: 10.9.29.100–.119 (TN-D60) — esta spec usa o .100.
const TAREFAS = { email: 'tarefas-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const UUID = '[0-9a-f-]{36}';
test.describe.configure({ mode: 'serial' });

let nutri: Page;
let prontuario: string;
let pacienteId: string;
let nome: string;
const sufixo = Date.now().toString(36);
// sem nome de paciente nem dado de saúde no título (ajudas do campo, RN-601)
const titulo = `Enviar orçamento ${sufixo}`;

/** Hoje no fuso do consultório (o padrão de `tenants.fuso`), no formato do `<input type="date">`. */
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const brasileira = (iso: string) => iso.split('-').reverse().join('/');

const menu = () => nutri.getByRole('navigation', { name: 'Menu do painel' });
const dialogo = () => nutri.getByRole('dialog', { name: 'Adicionar ao prontuário' });
const mensagem = (texto: string) => nutri.getByRole('status').filter({ hasText: texto });

test.beforeAll(async ({ browser }) => {
  test.setTimeout(90_000);
  nutri = await entrarComo(browser, TAREFAS.email, TAREFAS.senha, '10.9.29.100', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  nome = `Carla Tarefas ${sufixo}`;
  prontuario = await criarPacientePeloFormulario(nutri, { nome, email: `carla-tarefas-${sufixo}@nutridebby.test` });
  pacienteId = prontuario.split('/').pop()!;
});

test.afterAll(async () => {
  await nutri?.context().close();
});

test('consultório novo: o menu mostra "Tarefas" sem contador e a seção do Início vem vazia', async () => {
  await nutri.goto(prontuario);
  await expect(menu().getByRole('link', { name: 'Tarefas', exact: true })).toBeVisible();
  const secoes = nutri.locator('[data-guia="secoes-inicio"]');
  await expect(secoes.getByRole('heading', { name: 'Tarefas (0)', level: 3 })).toBeVisible();
});

test('Adicionar > Tarefa: foco no título do diálogo, Tab, Esc e o destino exato com o paciente da ficha', async () => {
  await nutri.goto(prontuario);
  const botao = nutri.getByRole('button', { name: 'Adicionar ao prontuário' });
  await botao.click();
  await expect(dialogo()).toBeVisible();
  await expect(dialogo().getByRole('heading', { name: 'Adicionar ao prontuário' })).toBeFocused();
  // Plano 29 (TN-D74): o grupo "Outros" com "Tarefa", depois de Avaliações e Prescrições
  await expect(dialogo().getByRole('heading', { level: 3 })).toHaveText(['Avaliações', 'Prescrições', 'Outros']);
  const tarefa = dialogo().getByRole('link', { name: 'Tarefa', exact: true });
  await expect(tarefa).toHaveAttribute('href', `/painel/tarefas/nova?paciente=${pacienteId}`);
  // o Tab anda dentro do diálogo (modal): o foco nunca sai para a ficha por baixo
  for (let i = 0; i < 4; i++) {
    await nutri.keyboard.press('Tab');
    expect(await dialogo().evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await nutri.keyboard.press('Escape');
  await expect(dialogo()).toBeHidden();
  await expect(botao).toBeFocused();
});

test('Adicionar > Tarefa abre "Nova tarefa" com a paciente; salvar com prazo hoje; menu "Tarefas (1)"; ficha "Tarefas (1)" sem o título; "Ver todos" filtrado', async () => {
  await nutri.goto(prontuario);
  await nutri.getByRole('button', { name: 'Adicionar ao prontuário' }).click();
  await dialogo().getByRole('link', { name: 'Tarefa', exact: true }).click();
  await expect(nutri).toHaveURL(new RegExp(`/painel/tarefas/nova\\?paciente=${pacienteId}$`));
  await expect(nutri.getByRole('heading', { level: 1, name: 'Nova tarefa' })).toBeVisible();
  await expect(nutri.getByLabel('Paciente (opcional)')).toHaveValue(pacienteId);
  // as duas ajudas do título, ligadas ao campo (RN-601; M2 da revisão normativa da T5a)
  const campo = nutri.getByLabel('O que precisa ser feito');
  await expect(campo).toHaveAccessibleDescription(/Evite dados de saúde no título.*Se a tarefa é sobre um paciente, escolha o paciente em vez de escrever o nome\./);
  await campo.fill(titulo);
  await nutri.getByLabel('Prazo (opcional)').fill(hoje());
  await nutri.getByRole('button', { name: 'Salvar tarefa' }).click();
  await expect(nutri).toHaveURL(/\/painel\/tarefas\?ok=criada&envio=\d+$/);
  await expect(mensagem('Tarefa criada.')).toBeFocused();
  // RN-606: o contador do menu conta as abertas de hoje e as atrasadas (o consultório desta spec só tem esta)
  await expect(menu().getByRole('link', { name: 'Tarefas (1)', exact: true })).toBeVisible();

  // RN-608, TN-D43: a seção do Início com o rótulo genérico, a data (o prazo) e a situação — o título nunca no HTML da ficha
  await nutri.goto(prontuario);
  const secoes = nutri.locator('[data-guia="secoes-inicio"]');
  await expect(secoes.getByRole('heading', { name: 'Tarefas (1)', level: 3 })).toBeVisible();
  await expect(secoes.getByRole('link', { name: `Tarefa · ${brasileira(hoje())} · Para hoje`, exact: true })).toHaveAttribute('href', new RegExp(`^/painel/tarefas/${UUID}$`));
  expect(await nutri.content()).not.toContain(titulo);
  const verTodos = secoes.getByRole('link', { name: 'Ver todos: Tarefas' });
  await expect(verTodos).toHaveAttribute('href', `/painel/tarefas?paciente=${pacienteId}`);
  await verTodos.click();
  await expect(nutri).toHaveURL(new RegExp(`/painel/tarefas\\?paciente=${pacienteId}$`));
  await expect(nutri.getByText(`Paciente: ${nome} ·`)).toBeVisible();
  await expect(nutri.getByRole('link', { name: titulo, exact: true })).toBeVisible();
  // "Nova tarefa" da lista filtrada leva o paciente junto
  await expect(nutri.getByRole('link', { name: 'Nova tarefa' })).toHaveAttribute('href', `/painel/tarefas/nova?paciente=${pacienteId}`);
});

test('"Nova tarefa" com ?paciente= inválido abre sem paciente escolhido; "Limpar" tira o filtro do paciente', async () => {
  for (const invalido of ['00000000-0000-4000-8000-000000000000', 'abc']) {
    await nutri.goto(`/painel/tarefas/nova?paciente=${invalido}`);
    await expect(nutri.getByRole('heading', { level: 1, name: 'Nova tarefa' })).toBeVisible();
    await expect(nutri.getByLabel('Paciente (opcional)')).toHaveValue('');
  }
  await nutri.goto(`/painel/tarefas?paciente=${pacienteId}`);
  await nutri.getByRole('link', { name: 'Limpar o filtro do paciente' }).click();
  await expect(nutri).toHaveURL(/\/painel\/tarefas$/);
  await expect(nutri.getByText(`Paciente: ${nome} ·`)).toHaveCount(0);
});

test('concluir pela lista: "Tarefa concluída." com o foco na região da mensagem; o menu perde o contador; "Concluídas" mostra a tarefa', async () => {
  await nutri.goto(`/painel/tarefas?paciente=${pacienteId}`);
  await nutri.getByRole('button', { name: `Concluir: ${titulo}`, exact: true }).click();
  // RNF-605 (TN-D51): a mensagem do ?ok= numa região role="status" que recebe o foco ao montar
  const regiao = mensagem('Tarefa concluída.');
  await expect(regiao).toBeFocused();
  await expect(regiao).toHaveAttribute('tabindex', '-1');
  // volta à mesma lista (o filtro do paciente fica)
  await expect(nutri).toHaveURL(new RegExp(`/painel/tarefas\\?paciente=${pacienteId}&ok=concluida&envio=\\d+$`));
  await expect(nutri.getByText('Nenhuma tarefa aberta.')).toBeVisible();
  await expect(menu().getByRole('link', { name: 'Tarefas', exact: true })).toBeVisible();
  await nutri.getByRole('navigation', { name: 'Filtros de tarefas' }).getByRole('link', { name: 'Concluídas' }).click();
  await expect(nutri.getByRole('button', { name: `Reabrir: ${titulo}`, exact: true })).toBeVisible();
  await expect(nutri.getByText(/^Concluída em \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
  // a seção do Início conta só as abertas
  await nutri.goto(prontuario);
  await expect(nutri.locator('[data-guia="secoes-inicio"]').getByRole('heading', { name: 'Tarefas (0)', level: 3 })).toBeVisible();
});

test('formulário com erro: a mensagem junto do campo e o foco no primeiro erro', async () => {
  await nutri.goto('/painel/tarefas/nova');
  await nutri.getByRole('button', { name: 'Salvar tarefa' }).click();
  const campo = nutri.getByLabel('O que precisa ser feito');
  await expect(nutri.getByRole('alert').filter({ hasText: 'Informe o que precisa ser feito.' })).toBeVisible();
  await expect(campo).toBeFocused();
  await expect(campo).toHaveAttribute('aria-invalid', 'true');
  await expect(campo).toHaveAccessibleDescription(/Informe o que precisa ser feito\.$/);
});

test('"Excluir tarefa": a confirmação começa em "Cancelar", Esc fecha; confirmar volta à lista com "Tarefa excluída."', async () => {
  await nutri.goto(`/painel/tarefas?paciente=${pacienteId}&filtro=concluidas`);
  await nutri.getByRole('link', { name: titulo, exact: true }).click();
  await expect(nutri).toHaveURL(new RegExp(`/painel/tarefas/${UUID}$`));
  const excluir = nutri.getByRole('button', { name: 'Excluir tarefa' });
  await excluir.click();
  const confirmacao = nutri.getByRole('alertdialog', { name: 'Excluir tarefa' });
  await expect(confirmacao).toBeVisible();
  await expect(confirmacao.getByText('Excluir esta tarefa? Não dá para desfazer.')).toBeVisible();
  await expect(confirmacao.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await nutri.keyboard.press('Escape');
  await expect(confirmacao).toBeHidden();
  await excluir.click();
  await confirmacao.getByRole('button', { name: 'Excluir tarefa' }).click();
  await expect(nutri).toHaveURL(/\/painel\/tarefas\?ok=excluida&envio=\d+$/);
  await expect(mensagem('Tarefa excluída.')).toBeFocused();
  await expect(nutri.getByRole('link', { name: titulo, exact: true })).toHaveCount(0);
});

/** Cria uma nota pela tela "Nova nota" (o consultório desta spec é novo: os títulos não se repetem). */
async function criarNota(tituloDaNota: string): Promise<void> {
  await nutri.goto('/painel/tarefas/notas/nova');
  await nutri.getByLabel('Título').fill(tituloDaNota);
  await nutri.getByLabel('Texto', { exact: true }).fill('Laboratório parceiro: ligar às segundas.');
  await nutri.getByRole('button', { name: 'Salvar nota' }).click();
  await expect(mensagem('Nota criada.')).toBeFocused();
}

test('notas: criar, fixar e desafixar, com a mensagem e o foco; o selo "Fixada" em texto', async () => {
  const tituloDaNota = `Fornecedores ${sufixo}`;
  await criarNota(tituloDaNota);
  await expect(nutri.getByText('As notas são do consultório e não ficam ligadas a paciente.', { exact: false })).toBeVisible();
  await nutri.getByRole('button', { name: `Fixar no topo: ${tituloDaNota}`, exact: true }).click();
  await expect(mensagem('Nota fixada.')).toBeFocused();
  const cartao = nutri.getByRole('listitem').filter({ has: nutri.getByRole('link', { name: tituloDaNota, exact: true }) });
  await expect(cartao.getByText('Fixada', { exact: true })).toBeVisible();
  await cartao.getByRole('button', { name: `Desafixar: ${tituloDaNota}`, exact: true }).click();
  await expect(mensagem('Nota desafixada.')).toBeFocused();
  await expect(cartao.getByText('Fixada', { exact: true })).toHaveCount(0);
});

test('notas: com 10 fixadas, a 11ª mostra "Desafixe outra nota antes (máximo de 10)." junto do cartão, ligada ao botão, com o foco', async () => {
  test.setTimeout(120_000);
  for (let i = 1; i <= 10; i++) {
    const t = `Fixa ${i} ${sufixo}`;
    await criarNota(t);
    await nutri.getByRole('button', { name: `Fixar no topo: ${t}`, exact: true }).click();
    await expect(mensagem('Nota fixada.')).toBeFocused();
  }
  // a nota do teste anterior (desafixada) é a 11ª
  const onze = `Fornecedores ${sufixo}`;
  await nutri.getByRole('button', { name: `Fixar no topo: ${onze}`, exact: true }).click();
  await expect(nutri).toHaveURL(new RegExp(`/painel/tarefas/notas\\?erro=fixadas&nota=${UUID}`));
  const cartao = nutri.getByRole('listitem').filter({ has: nutri.getByRole('link', { name: onze, exact: true }) });
  const aviso = cartao.getByText('Desafixe outra nota antes (máximo de 10).');
  await expect(aviso).toBeVisible();
  await expect(aviso).toBeFocused();
  await expect(cartao.getByRole('button', { name: `Fixar no topo: ${onze}`, exact: true })).toHaveAccessibleDescription('Desafixe outra nota antes (máximo de 10).');
  await expect(nutri.getByText('Fixada', { exact: true })).toHaveCount(10);
  // desafixar uma libera a vaga
  await nutri.getByRole('button', { name: `Desafixar: Fixa 1 ${sufixo}`, exact: true }).click();
  await expect(mensagem('Nota desafixada.')).toBeFocused();
  await nutri.getByRole('button', { name: `Fixar no topo: ${onze}`, exact: true }).click();
  await expect(mensagem('Nota fixada.')).toBeFocused();
  await expect(nutri.getByText('Fixada', { exact: true })).toHaveCount(10);
});
