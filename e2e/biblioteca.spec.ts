import { expect, test, type Page } from '@playwright/test';
import { violacoes } from './acessibilidade-painel';
import { abrirConfiguracao, abrirMenuDe } from './editor-plano';
import { entrarComo, ESPERA_DO_SERVIDOR, excluirPelaTela } from './helpers';
import { criarPacientePeloFormulario } from './pacientes-form';
import { pacienteNoPortal } from './portal';

/**
 * Biblioteca NutriDeby (BB-13), de ponta a ponta, com os planos FICTÍCIOS da semente (test/biblioteca.ts): busca, prévia,
 * cópia para os modelos, uso no paciente até o selo no portal, refeição salva que leva a marca de IA a outro paciente, recepção
 * sem acesso, 360 px sem rolagem lateral e axe (claro e escuro no painel e no portal; o /admin só tem o claro). IPs: bloco 10.9.44.x. Credenciais copiadas (importar o seed roda
 * o seed).
 */
const NUTRI = { email: 'nutri-biblioteca-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const ADMIN = { email: 'admin-biblioteca-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const RECEPCAO = { email: 'recepcao-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const A = 'PLANO FICTÍCIO DE TESTE A (não usar)';
const B = 'PLANO FICTÍCIO DE TESTE B (não usar)';
const C = 'PLANO FICTÍCIO DE TESTE C (não usar)';
const BIBLIOTECA = '/painel/planos/biblioteca';
const ORIGEM = 'Criado a partir da Biblioteca NutriDeby (versão 1)';
const MARCA_IA = 'Criado com apoio de IA';
const SELO = 'Elaborado com apoio de IA e revisado pela nutricionista';

test.describe.configure({ mode: 'serial' });

const sufixo = Date.now().toString(36);
const MINHA = `Café da biblioteca ${sufixo}`;
let nutri: Page;
let paciente: Awaited<ReturnType<typeof pacienteNoPortal>> | undefined;
let outro = '';
let editor = '';
let modelo = '';
/** O id do plano fictício A na biblioteca (muda por banco): vem do link da lista, é o que a rota do paciente leva. */
let idDoA = '';

const titulos = (p: Page) => p.getByRole('heading', { name: /^PLANO FICTÍCIO DE TESTE / });
const previaDe = (p: Page, titulo: string) => p.getByRole('link', { name: `Ver prévia de ${titulo}`, exact: true });
const ADAPTAR = 'Este plano é um ponto de partida: adapte ao paciente antes de publicar.';
const salvo = (p: Page) => expect(p.getByRole('status').filter({ hasText: /^Salvo/ })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
const semRolagemLateral = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.beforeAll(async ({ browser }) => {
  nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.44.1');
  await expect(nutri).toHaveURL(/\/painel$/, { timeout: ESPERA_DO_SERVIDOR });
});

test.afterAll(async () => {
  // a minha refeição e o modelo saem pela tela (o consultório do E2E tem limite e o banco é reaproveitado). A refeição é
  // procurada pelo nome: ela existe desde o teste que a salva, mesmo que o seguinte nem rode. Uma falha não pula a outra.
  const falhas: unknown[] = [];
  const tentar = async (limpar: () => Promise<void>) => {
    try {
      await limpar();
    } catch (e) {
      falhas.push(e);
    }
  };
  await tentar(async () => {
    await nutri.goto('/painel/planos/refeicoes');
    const link = nutri.getByRole('link', { name: MINHA });
    if (await link.count()) await excluirPelaTela(nutri, (await link.getAttribute('href'))!, /\/painel\/planos\/refeicoes$/);
  });
  await tentar(async () => {
    if (!modelo) return;
    await nutri.goto(modelo);
    nutri.once('dialog', (d) => void d.accept());
    await nutri.getByRole('button', { name: 'Excluir modelo' }).click();
    await expect(nutri).toHaveURL(/\/painel\/planos\/modelos$/);
  });
  await paciente?.page.context().close();
  await nutri?.context().close();
  expect(falhas).toEqual([]);
});

test('busca sem acento, filtros, prévia e "Voltar à biblioteca" com os filtros', async () => {
  await nutri.goto('/painel/planos/modelos');
  await nutri.getByRole('link', { name: 'Biblioteca NutriDeby', exact: true }).click();
  await expect(nutri).toHaveURL(new RegExp(`${BIBLIOTECA}$`));
  for (const t of [A, B, C]) await expect(nutri.getByRole('heading', { name: t })).toBeVisible();
  const todos = nutri.getByRole('link', { name: /^Ver prévia/ }); // os fictícios e os da carga (BB-14); `titulos` só vê os fictícios
  const total = await todos.count();
  expect(total).toBeGreaterThan(3);

  await nutri.getByRole('searchbox', { name: 'Buscar' }).fill('ficticio teste');
  await nutri.getByLabel('Condição').selectOption({ label: 'Hipertensão' });
  await nutri.getByRole('button', { name: 'Filtrar' }).click();
  await expect(nutri).toHaveURL(/condicao=hipertensao/);
  await expect(titulos(nutri)).toHaveText([C]);
  await previaDe(nutri, C).click();
  await expect(nutri.getByRole('heading', { level: 1, name: C })).toBeVisible();
  await expect(nutri.getByText('Contém: Leite, Glúten, Ovo, Peixe')).toBeVisible();
  await expect(nutri.getByText(/^Preparado com apoio de IA e revisado por nutricionista em /)).toBeVisible();
  await expect(nutri.getByText('Pessoa Fictícia de Teste')).toHaveCount(0); // quem revisou não aparece
  await nutri.getByRole('link', { name: 'Voltar à biblioteca' }).click();
  // só o filtro validado volta (sem os campos vazios que o formulário manda)
  await expect(nutri).toHaveURL(new RegExp(`${BIBLIOTECA}\\?texto=ficticio\\+teste&condicao=hipertensao$`));
  await expect(nutri.getByLabel('Condição')).toHaveValue('hipertensao');
  await expect(nutri.getByRole('searchbox', { name: 'Buscar' })).toHaveValue('ficticio teste');
  await expect(titulos(nutri)).toHaveText([C]);

  // pelo teclado: o foco fica no link (a tela não recarrega) e a quantidade é anunciada numa região que já estava lá
  const limpar = nutri.getByRole('link', { name: 'Limpar filtros' });
  const quantidade = nutri.getByRole('status').filter({ hasText: /^\d+ planos?$/ });
  await expect(quantidade).toHaveText('1 plano');
  await limpar.focus();
  await nutri.keyboard.press('Enter');
  await expect(nutri).toHaveURL(new RegExp(`${BIBLIOTECA}$`));
  await expect(todos).toHaveCount(total);
  await expect(quantidade).toHaveText(`${total} planos`);
  await expect(limpar).toBeFocused();
  await expect(nutri.getByLabel('Condição')).toHaveValue('');
  await nutri.getByRole('searchbox', { name: 'Buscar' }).fill('nada disso existe');
  await nutri.getByRole('button', { name: 'Filtrar' }).click();
  await expect(nutri.getByText('Nenhum plano encontrado com esses filtros.').last()).toBeVisible();
});

test('"Copiar para meus modelos": o modelo mostra de onde veio', async () => {
  await nutri.goto(`${BIBLIOTECA}/ficticio-teste-b`);
  await nutri.getByRole('button', { name: 'Copiar para meus modelos' }).click();
  await expect(nutri).toHaveURL(/\/painel\/planos\/modelos\/[0-9a-f-]{36}$/, { timeout: ESPERA_DO_SERVIDOR });
  modelo = new URL(nutri.url()).pathname;
  await expect(nutri.getByText(ORIGEM)).toBeVisible();
  await expect(nutri.getByLabel('Refeição', { exact: true }).first()).toHaveValue('Café da manhã');
  await expect(nutri.getByLabel('Meta (kcal)')).toHaveValue(''); // a energia de referência não vira meta
});

test('no paciente: filtro só na tela, usar, rascunho existente, adaptar, publicar e o selo no portal', async ({ browser }) => {
  test.setTimeout(120_000);
  paciente = await pacienteNoPortal(browser, nutri, '10.9.44.10');
  const plano = `${paciente.prontuario}/plano-alimentar`;
  await nutri.goto(plano);
  await nutri.getByRole('link', { name: 'Usar plano da biblioteca' }).click();
  await expect(nutri.getByRole('heading', { name: 'Biblioteca NutriDeby para o paciente' })).toBeVisible();
  const busca = nutri.getByRole('searchbox', { name: 'Buscar' });
  await busca.fill('ficticio teste'); // só os fictícios: os da carga (BB-14) também têm vegano e hipertensão
  await expect(titulos(nutri)).toHaveCount(3);

  // o filtro não vai à URL (ao lado do id do paciente, "condição" seria dado de saúde no log de acesso)
  const url = nutri.url();
  await nutri.getByLabel('Padrão').selectOption({ label: 'Vegano' });
  await expect(titulos(nutri)).toHaveText([B]);
  await expect(nutri.getByText('1 plano', { exact: true })).toBeAttached();
  await nutri.getByRole('searchbox', { name: 'Buscar' }).fill('nada disso');
  await expect(titulos(nutri)).toHaveCount(0);
  await expect(nutri.getByText('Nenhum plano encontrado com esses filtros.').first()).toBeVisible();
  await nutri.getByRole('searchbox', { name: 'Buscar' }).press('Enter'); // sem formulário: nada é enviado
  await nutri.getByRole('button', { name: 'Limpar filtros' }).click();
  await busca.fill('ficticio teste');
  await nutri.getByLabel('Condição').selectOption({ label: 'Hipertensão' });
  await expect(titulos(nutri)).toHaveText([C]);
  expect(nutri.url()).toBe(url);
  await nutri.getByRole('button', { name: 'Limpar filtros' }).click();

  await previaDe(nutri, A).click();
  // a URL do paciente leva o id opaco, nunca o código (que diz a condição)
  await expect(nutri).toHaveURL(new RegExp(`${plano}/biblioteca/[0-9a-f-]{36}$`));
  idDoA = new URL(nutri.url()).pathname.split('/').pop()!;
  await expect(nutri.getByText(ADAPTAR)).toBeVisible();
  await expect(nutri.getByText('Nenhuma informação de alergia encontrada na anamnese nem nos questionários. Confirme com o paciente.')).toBeVisible();
  await expect(nutri.getByText('Confira a ficha: o sistema não compara alergias automaticamente.')).toBeVisible();
  await nutri.getByRole('button', { name: 'Usar neste paciente' }).click();
  await expect(nutri.getByRole('heading', { name: 'Plano alimentar — versão 1' })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  editor = new URL(nutri.url()).pathname;
  await expect(nutri.getByText(MARCA_IA, { exact: true })).toBeVisible();
  await expect(nutri.getByText(`${ORIGEM} · ${ADAPTAR}`)).toBeVisible();

  // o código descritivo não abre a rota do paciente
  await nutri.goto(`${plano}/biblioteca/ficticio-teste-a`);
  await expect(nutri.getByRole('heading', { name: A })).toHaveCount(0);
  await expect(nutri.getByRole('button', { name: 'Usar neste paciente' })).toHaveCount(0);

  // com o rascunho, a prévia explica e leva a ele
  await nutri.goto(`${plano}/biblioteca/${idDoA}`);
  await expect(nutri.getByText('Já existe um rascunho para este paciente.')).toBeVisible();
  await expect(nutri.getByRole('button', { name: 'Usar neste paciente' })).toHaveCount(0);
  await nutri.getByRole('link', { name: 'Continuar o rascunho (versão 1)' }).click();
  await expect(nutri).toHaveURL(editor);

  // a refeição do rascunho vira "minha refeição" (é o que o próximo teste carrega noutro paciente)
  await abrirMenuDe(nutri, 'Café da manhã');
  await nutri.getByRole('button', { name: /^Salvar como minha refeição.*Café da manhã/ }).click();
  const dialogo = nutri.getByRole('dialog', { name: 'Salvar refeição' });
  await dialogo.getByLabel('Nome').fill(MINHA);
  await dialogo.getByRole('button', { name: 'Salvar' }).click();
  await expect(dialogo).toBeHidden({ timeout: ESPERA_DO_SERVIDOR });

  await abrirConfiguracao(nutri);
  await nutri.getByLabel('Título').fill(`Plano adaptado ${sufixo}`);
  await nutri.getByLabel('Orientações gerais').fill('Orientação adaptada para este paciente.');
  await salvo(nutri);
  nutri.once('dialog', (d) => void d.accept());
  await nutri.getByRole('button', { name: 'Publicar' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Plano publicado.' })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });

  const portal = paciente.page;
  await portal.goto('/p/plano');
  await expect(portal.getByText(SELO)).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  await expect(portal.getByText('Orientação adaptada para este paciente.')).toBeVisible();
  await expect(portal.getByText(/Biblioteca NutriDeby/)).toHaveCount(0); // a origem é só da nutricionista
  await expect(portal.getByText(ADAPTAR)).toHaveCount(0);
});

test('a refeição salva do rascunho da biblioteca marca o plano de outro paciente, na hora e depois de recarregar', async () => {
  await nutri.goto('/painel/planos/refeicoes');
  await nutri.getByRole('link', { name: MINHA }).click();
  await expect(nutri).toHaveURL(/\/painel\/planos\/refeicoes\/[0-9a-f-]{36}$/);

  outro = await criarPacientePeloFormulario(nutri, { nome: `Paciente Refeição ${sufixo}`, email: `refeicao-${sufixo}@nutridebby.test` });
  await nutri.goto(`${outro}/plano-alimentar`);
  await nutri.getByRole('button', { name: 'Criar plano' }).click();
  await expect(nutri.getByRole('heading', { name: 'Plano alimentar — versão 1' })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  await expect(nutri.getByText(MARCA_IA, { exact: true })).toHaveCount(0);
  await nutri.getByRole('button', { name: 'Carregar minha refeição' }).click();
  const escolha = nutri.getByLabel('Minha refeição');
  const opcao = await escolha.locator('option', { hasText: MINHA }).getAttribute('value');
  await escolha.selectOption(opcao!);
  await nutri.getByRole('button', { name: 'Carregar', exact: true }).click();
  await expect(nutri.getByRole('status').filter({ hasText: MARCA_IA })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  await salvo(nutri);
  await nutri.reload();
  await expect(nutri.getByText(MARCA_IA, { exact: true })).toBeVisible();
  await expect(nutri.getByText(ORIGEM)).toHaveCount(0); // o plano não veio da biblioteca; só recebeu a refeição
});

test('recepção não alcança a biblioteca', async ({ browser }) => {
  const recepcao = await entrarComo(browser, RECEPCAO.email, RECEPCAO.senha, '10.9.44.20');
  await expect(recepcao).toHaveURL(/\/painel$/, { timeout: ESPERA_DO_SERVIDOR });
  for (const url of [BIBLIOTECA, `${BIBLIOTECA}/ficticio-teste-a`, `${outro}/plano-alimentar/biblioteca`, `${outro}/plano-alimentar/biblioteca/${idDoA}`, '/admin/biblioteca']) {
    await recepcao.goto(url);
    await expect(recepcao, url).toHaveURL(/\/painel\/sem-permissao|\/conta\/outro-papel/);
    await expect(recepcao.getByText(/PLANO FICTÍCIO/)).toHaveCount(0);
  }
  await recepcao.context().close();
});

/** A cor do texto do contêiner do tema: prova que o escuro (ou o claro) foi mesmo aplicado antes do axe. */
const corDoTexto = (p: Page) => p.evaluate(() => getComputedStyle(document.querySelector('[data-tema]')!).color);
const TEXTO_DO_TEMA = { light: 'rgb(20, 33, 29)', dark: 'rgb(230, 238, 234)' };

test('360 px sem rolagem lateral e axe: claro e escuro no painel e no portal, claro no admin', async ({ browser }) => {
  test.setTimeout(240_000);
  const admin = await entrarComo(browser, ADMIN.email, ADMIN.senha, '10.9.44.30');
  await expect(admin).not.toHaveURL(/\/entrar/, { timeout: ESPERA_DO_SERVIDOR });
  const p = paciente!.prontuario;
  const portal = paciente!.page;
  const falhas: string[] = [];

  /** `textos`: o que precisa estar na tela antes do axe. `temTema` falso: o /admin, que só tem o claro. */
  const conferir = async (page: Page, url: string, textos: string[], temTema = true) => {
    for (const aparelho of temTema ? (['light', 'dark'] as const) : (['light'] as const)) {
      for (const largura of [1280, 360]) {
        await page.emulateMedia({ colorScheme: aparelho });
        await page.setViewportSize({ width: largura, height: 800 });
        await page.goto(url);
        for (const texto of textos) await expect(page.getByText(texto).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        if (temTema) expect(await corDoTexto(page), `${aparelho} ${url}`).toBe(TEXTO_DO_TEMA[aparelho]);
        // A barra "Seções" do portal é `sticky` no rodapé: o alvo que a rolagem deixa meio coberto por ela perde área no axe
        // (target-size, "partially obscured"), e qual alvo fica ali muda com a hora (a próxima refeição abre sozinha). Com a
        // janela da altura da página, a barra fica no fim e o axe mede todos os alvos inteiros; nenhuma regra sai.
        // O mesmo vale para a barra do total do dia no editor do plano (`data-barra-do-total`, só abaixo de 1024 px).
        if (await page.locator('[data-nav-inferior], [data-barra-do-total]').count()) {
          const altura = await page.evaluate(() => document.documentElement.scrollHeight);
          await page.setViewportSize({ width: largura, height: Math.max(800, altura) });
        }
        for (const v of await violacoes(page, undefined, { ignorarForaDaTela: largura === 360 })) falhas.push(`${aparelho} ${largura} px ${url} — ${v}`);
        if (largura === 360 && !(await semRolagemLateral(page))) falhas.push(`${aparelho} 360 px ${url} — rola na horizontal`);
      }
    }
  };

  await conferir(nutri, BIBLIOTECA, [A]);
  await conferir(nutri, `${BIBLIOTECA}/ficticio-teste-a`, [A]);
  await conferir(nutri, modelo, [ORIGEM]);
  await conferir(nutri, `${p}/plano-alimentar/biblioteca`, ['Biblioteca NutriDeby para o paciente']);
  await conferir(nutri, `${p}/plano-alimentar/biblioteca/${idDoA}`, ['Alergias e intolerâncias']); // com "Usar neste paciente"
  await conferir(nutri, `${outro}/plano-alimentar/biblioteca/${idDoA}`, ['Já existe um rascunho para este paciente.']);
  await conferir(admin, '/admin/biblioteca', ['Usos por plano'], false);
  await conferir(portal, '/p/plano', [SELO]);

  // o editor com a origem e a marca: a versão 2 (rascunho) do plano publicado, criada só agora para as prévias acima não
  // verem um rascunho
  await nutri.goto(editor);
  await nutri.getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(nutri.getByRole('heading', { name: 'Plano alimentar — versão 2' })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  await expect(nutri.getByRole('button', { name: 'Publicar' })).toBeVisible();
  await conferir(nutri, new URL(nutri.url()).pathname, [ORIGEM, MARCA_IA]);

  await nutri.emulateMedia({ colorScheme: null });
  await nutri.setViewportSize({ width: 1280, height: 720 });
  await admin.context().close();
  expect(falhas).toEqual([]);
});
