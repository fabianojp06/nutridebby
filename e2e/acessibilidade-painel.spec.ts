import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import sharp from 'sharp';
import { fichaPelaBusca, SEMENTE_COMPLETA, SEMENTE_INCOMPLETA } from './cadastro';
import { vigiarCsp } from './csp';
import { refazerFolhaDeAvaliacaoFisicaPendente } from './formularios-banco';
import { abrirConfiguracao, abrirMenuDe, abrirMenuDoPlano, abrirPainel } from './editor-plano';
import { entrarComo, excluirPelaTela } from './helpers';
import { darMetaPeloPainel } from './metas';
import { criarPacientePeloFormulario } from './pacientes-form';
import { escolherTema, garantirTema, TAGS, violacoes } from './acessibilidade-painel';
import { ESPERA_DO_SERVIDOR } from './helpers';
import { prepararTelasComId } from './painel';
import { ROTAS_DA_CONTA, ROTAS_DO_PAINEL, type IdsDoPainel } from './painel-rotas';
import { avaliar, pacienteNoPortal } from './portal';
import { enviarPelaFicha, enviarRespostas, linkDoEmail, responderPadrao } from './questionario';

// RNF-10 (D25): o painel com zero violação WCAG 2.1 AA (+ alvo de toque da 2.2) nos três modos, em TODAS as telas
// (ROTAS_DO_PAINEL, conferida pela guarda rotas-axe.test.ts). IPs: 10.9.13.84 (nutri), .85 (outro aparelho), .83 (paciente);
// 10.9.29.31 (o paciente que autoriza a IA, Plano 14B-2); 10.9.29.51 (a segunda paciente da IA Nutri, que envia a dúvida
// direta para a fila, Plano 15); 10.9.20.2 (a conta E2E_FIN_AXE do Financeiro não configurado, Plano 20 — bloco 10.9.20.x);
// 10.9.127.30 (o link do questionário sem login, Plano 27 — bloco 10.9.127.x).
const NUTRI = { email: 'nutri-e2e@nutridebby.test', senha: 'Nutri2026segura' };
// Plano 20: consultório novo a cada `pnpm e2e:seed`, nunca configurado (copiada: importar o seed roda o seed)
const FIN_AXE = { email: 'fin-axe-e2e@nutridebby.test', senha: 'Nutri2026segura' };
// SUS-125: os laços de todas as telas nos três modos e os estados abertos estão no acessibilidade-painel-base.spec, que
// o outro worker roda ao mesmo tempo (o que os dois dividem — o axe, o tema garantido em cada tela, os IPs — está em
// e2e/acessibilidade-painel.ts); aqui, do Plano 20 em diante, na ordem de sempre. Caso novo entra no fim deste arquivo.
test.describe.configure({ mode: 'serial', timeout: 360_000 }); // cada teste visita todas as telas do painel (mais de 60 desde o Plano 22, que acrescentou o catálogo, os exames e a prescrição)
let nutri: Page;
let finAxe: Page | undefined;
let rotas: string[] = [];
let ids: IdsDoPainel;
let errosCsp: string[] = []; // D7: a CSP vale direto porque o E2E abre todas as telas sem violação — a prova é este laço

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000); // o preparo cria uma linha de cada tela com id
  nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.13.84');
  await expect(nutri).toHaveURL(/\/painel$/, { timeout: ESPERA_DO_SERVIDOR });
  errosCsp = vigiarCsp(nutri);
  ids = await prepararTelasComId(browser, nutri, '10.9.13.83', '10.9.29.51', 1);
  // a Segurança da conta fica fora do /painel, mas segue o tema da conta (D17, achado 9 do /code-review do PR #12)
  rotas = [...Object.values(ROTAS_DO_PAINEL).map((f) => f(ids)), ...ROTAS_DA_CONTA]; // E2-06, E3-03
});
test.afterAll(async () => {
  // Plano 19: a lista e a minha refeição do preparo saem pela tela (limites de 100 listas e 200 minhas refeições do consultório)
  if (ids?.lista) await excluirPelaTela(nutri, `/painel/planos/listas/${ids.lista}`, /\/painel\/planos\/listas$/);
  if (ids?.minhaRefeicao) await excluirPelaTela(nutri, `/painel/planos/refeicoes/${ids.minhaRefeicao}`, /\/painel\/planos\/refeicoes$/);
  // o seed e as outras specs esperam o padrão; cada página fecha mesmo se a volta do tema falhar
  try {
    if (nutri) await escolherTema(nutri, 'Igual ao aparelho');
  } finally {
    await nutri?.context().close();
    try {
      if (finAxe) await escolherTema(finAxe, 'Igual ao aparelho');
    } finally {
      await finAxe?.context().close();
    }
  }
});

/**
 * Plano 20 (RNF-302): os estados do Financeiro fora de ROTAS_DO_PAINEL — o primeiro acesso ("Comece por aqui": Resumo,
 * Pagamentos pendentes e Configurações sem categorias) com a conta E2E_FIN_AXE, o detalhe de pagamentos pendentes vazio (um
 * paciente sem cobrança no mesmo consultório) e o formulário de lançamento com erro (a nutricionista do E2E, que tem o
 * Financeiro configurado pela semente: valor vazio e "Já foi recebido" sem a forma) — nos modos claro e escuro, a 1280 e
 * a 360 px (a 360 px, sem rolagem lateral). As telas do Financeiro de ROTAS_DO_PAINEL entram também a 360 px (a 1280 px
 * já estão no laço de cima).
 */
test('Plano 20: Financeiro não configurado, pagamentos pendentes vazios e lançamento com erro, claro e escuro, 1280 e 360 px', async ({ browser }) => {
  test.setTimeout(240_000);
  const fa = await entrarComo(browser, FIN_AXE.email, FIN_AXE.senha, '10.9.20.2');
  finAxe = fa; // o afterAll volta o tema desta conta também
  await expect(fa).toHaveURL(/\/painel$/, { timeout: ESPERA_DO_SERVIDOR });
  const sufixo = Date.now().toString(36);
  const nome = `Paciente Fin Axe ${sufixo}`;
  const semCobranca = (await criarPacientePeloFormulario(fa, { nome, email: `fin-axe-${sufixo}@nutridebby.test` })).split('/').pop()!;
  const comece = (page: Page) => expect(page.getByRole('heading', { name: 'Comece por aqui' })).toBeVisible();
  const estados: { page: Page; url: string; pronta: (page: Page) => Promise<void> }[] = [
    { page: fa, url: '/painel/financeiro', pronta: comece },
    { page: fa, url: '/painel/financeiro/pendencias', pronta: comece },
    { page: fa, url: '/painel/financeiro/configuracoes', pronta: (p) => expect(p.getByLabel('Valor do saldo')).toBeVisible() },
    { page: fa, url: `/painel/financeiro/pendencias/${semCobranca}`, pronta: (p) => expect(p.getByText(`Nenhum pagamento pendente de ${nome}.`)).toBeVisible() },
    {
      page: nutri,
      url: '/painel/financeiro/lancamentos/novo?tipo=entrada',
      pronta: async (p) => {
        // A categoria já vem escolhida (a primeira ativa) e o vencimento vem com hoje: os erros que o formulário dá de fato
        // são o valor vazio e, com "Já foi recebido" marcado, a forma em "Selecione" (role="alert", junto dos campos).
        await p.getByLabel('Já foi recebido').check();
        await p.getByRole('button', { name: 'Salvar entrada' }).click();
        await expect(p.getByRole('alert').filter({ hasText: 'Informe o valor.' })).toBeVisible();
        await expect(p.getByRole('alert').filter({ hasText: 'Escolha a forma de pagamento.' })).toBeVisible();
      },
    },
  ];
  const doFinanceiro = rotas.filter((u) => u.startsWith('/painel/financeiro'));
  expect(doFinanceiro.length, 'as telas do Financeiro em ROTAS_DO_PAINEL').toBeGreaterThan(0);
  const falhas: string[] = [];
  for (const tema of ['Claro', 'Escuro'] as const) {
    await escolherTema(fa, tema);
    await escolherTema(nutri, tema);
    for (const largura of [1280, 360]) {
      const telas = largura === 360 ? [...estados, ...doFinanceiro.map((url) => ({ page: nutri, url, pronta: async () => {} }))] : estados;
      for (const t of telas) {
        await t.page.setViewportSize({ width: largura, height: largura === 360 ? 780 : 720 });
        await t.page.goto(t.url);
        await t.pronta(t.page);
        await t.page.waitForLoadState('networkidle');
        for (const v of await violacoes(t.page)) falhas.push(`${tema} ${largura} px ${t.url} — ${v}`);
        if (largura === 360 && !(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) {
          falhas.push(`${tema} 360 px ${t.url} — rola na horizontal`);
        }
      }
    }
    for (const p of [fa, nutri]) await p.setViewportSize({ width: 1280, height: 720 });
  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 19 (RNF-232): os estados do editor fora das rotas, nos três modos — o diálogo "Buscar alimento" aberto em cada aba
 * (Lista, Nutrientes e Equivalentes, aberto por "Equivalentes de {item}"), o editor com o filtro de um dia sem refeição e o
 * aviso de publicação ("Sábado e domingo não têm refeições." com "Publicar mesmo assim"). No rascunho (versão 2) que o
 * preparo deixa: o almoço passa a valer só de segunda a sexta; o aviso aparece e nada é publicado.
 */
test('Plano 19: o diálogo "Buscar alimento" em cada aba, o filtro de dia e o aviso de publicação, nos três modos', async () => {
  test.setTimeout(240_000);
  await nutri.goto(`/painel/pacientes/${ids.paciente}/plano-alimentar`);
  await nutri.getByRole('link', { name: /^Continuar o rascunho/ }).click();
  await expect(nutri).toHaveURL(/\/plano-alimentar\/[0-9a-f-]{36}$/);
  const editor = new URL(nutri.url()).pathname;
  await abrirPainel(nutri, 'Almoço', 'Nome, horário e dias');
  const dias = nutri.getByRole('group', { name: 'Dias de Almoço' });
  for (const d of ['sáb', 'dom']) await dias.getByRole('checkbox', { name: d, exact: true }).uncheck();
  await expect(nutri.locator('#filtro-dias-legenda')).toContainText('sáb e dom: sem refeições');
  await expect(nutri.getByRole('status').filter({ hasText: /^Salvo/ })).toBeVisible({ timeout: 10_000 });
  nutri.on('dialog', (d) => void d.accept()); // a confirmação do "Publicar"
  const falhas: string[] = [];
  try {
    for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
      await escolherTema(nutri, tema);
      await nutri.emulateMedia({ colorScheme: aparelho });
      await nutri.goto(editor);
      await nutri.waitForLoadState('networkidle'); // o botão abre o diálogo pelo React (hidratado antes do clique)
      // o diálogo, aberto pelo item: começa em "Equivalentes" e passa pelas três abas
      await abrirMenuDe(nutri, 'Chuchu, cozido');
      await nutri.getByRole('button', { name: 'Equivalentes de Chuchu, cozido' }).click();
      const dialogo = nutri.getByRole('dialog', { name: 'Buscar alimento' });
      await expect(dialogo).toBeVisible();
      for (const aba of ['Equivalentes', 'Lista', 'Nutrientes'] as const) {
        await dialogo.getByRole('tab', { name: aba }).click();
        await expect(dialogo.getByRole('tab', { name: aba })).toHaveAttribute('aria-selected', 'true');
        if (aba === 'Lista') {
          await dialogo.getByLabel('Nome do alimento').fill('chuchu');
          await expect(dialogo.getByRole('status').filter({ hasText: /encontrado/ })).toBeVisible();
        }
        if (aba === 'Nutrientes') {
          // com um nutriente escolhido, o axe confere também a lista de resultados (critério, valores em 100 g, "Adicionar")
          await dialogo.getByLabel('Nutriente', { exact: true }).selectOption({ label: 'Sódio' });
          await expect(dialogo.getByRole('tabpanel', { name: 'Nutrientes' }).getByRole('status').filter({ hasText: /encontrado/ })).toBeVisible();
        }
        await nutri.waitForLoadState('networkidle');
        for (const v of await violacoes(nutri, 'dialog[open]')) falhas.push(`${tema} diálogo, aba ${aba} — ${v}`);
      }
      await nutri.keyboard.press('Escape');
      await expect(dialogo).toBeHidden();
      // tela nova (31/12/2026): tudo aberto — a configuração, os painéis da refeição, os dois menus — e a prévia do paciente
      await abrirConfiguracao(nutri);
      for (const painel of ['Nome, horário e dias', 'Receita', 'Observação'] as const) await abrirPainel(nutri, 'Almoço', painel);
      for (const largura of [1280, 360]) {
        await nutri.setViewportSize({ width: largura, height: 900 });
        // a barra fixa do total cobre em parte o que a rolagem deixa atrás dela: na janela da altura da página ela fica no fim
        // e o axe mede tudo inteiro (a mesma saída do biblioteca.spec)
        await nutri.setViewportSize({ width: largura, height: Math.max(900, await nutri.evaluate(() => document.documentElement.scrollHeight)) });
        // a página inteira sem menu por cima (o que o menu cobre o axe não mede) e, a 360 px, sem as abas da ficha que a
        // faixa rola para fora da tela; depois, cada menu aberto, só o painel dele
        for (const v of await violacoes(nutri, undefined, { ignorarForaDaTela: largura === 360 })) falhas.push(`${tema} ${largura} px, tudo aberto — ${v}`);
        const painelDe = async (botao: string) => `[id="${await nutri.getByRole('button', { name: botao, exact: true }).getAttribute('aria-controls')}"]`;
        await abrirMenuDe(nutri, 'Chuchu, cozido');
        for (const v of await violacoes(nutri, await painelDe('Mais ações de Chuchu, cozido'))) falhas.push(`${tema} ${largura} px, menu do alimento — ${v}`);
        await abrirMenuDoPlano(nutri);
        for (const v of await violacoes(nutri, await painelDe('Mais ações do plano'))) falhas.push(`${tema} ${largura} px, menu do plano — ${v}`);
        expect(await nutri.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `rolagem lateral a ${largura} px`).toBeLessThanOrEqual(0);
        await nutri.keyboard.press('Escape');
        await nutri.getByRole('button', { name: 'Ver como paciente' }).click();
        await expect(nutri.getByRole('dialog', { name: 'Como o paciente vê' })).toBeVisible();
        for (const v of await violacoes(nutri, 'dialog[open]')) falhas.push(`${tema} ${largura} px, prévia do paciente — ${v}`);
        await nutri.keyboard.press('Escape');
      }
      await nutri.setViewportSize({ width: 1280, height: 720 });
      // o filtro de um dia sem refeição (sábado)
      await nutri.getByRole('button', { name: 'sáb', exact: true }).click();
      await expect(nutri.getByText('sáb: sem refeições', { exact: true })).toBeVisible();
      for (const v of await violacoes(nutri)) falhas.push(`${tema} editor com o filtro "sáb" — ${v}`);
      await nutri.getByRole('button', { name: 'Todos', exact: true }).click();
      // o aviso de publicação (D31): nada é publicado sem "Publicar mesmo assim"
      await nutri.getByRole('button', { name: 'Publicar', exact: true }).click();
      await expect(nutri.getByRole('alert').filter({ hasText: 'Sábado e domingo não têm refeições.' })).toBeVisible();
      await expect(nutri.getByRole('button', { name: 'Publicar mesmo assim' })).toBeVisible();
      for (const v of await violacoes(nutri)) falhas.push(`${tema} aviso de publicação — ${v}`);
    }
  } finally {
    nutri.removeAllListeners('dialog');
    await nutri.emulateMedia({ colorScheme: 'light' });
  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 18 (D12, US-262 "Abas"): com Documentos e IA Nutri ligados (seed), as 14 abas da ficha — Início e Perfil na frente,
 * "Histórico" por último — cabem inteiras a 1280 px (a faixa não rola e o axe não deixa nada em "incomplete"); o cadastro,
 * o "Acesso ao app" e as "Etiquetas" ficam no Perfil, e o Início não tem mais o formulário.
 */
test('Plano 18: a faixa de abas da ficha cabe a 1280 px sem "incomplete"; o cadastro fica no Perfil', async () => {
  await escolherTema(nutri, 'Claro');
  try {
    await nutri.setViewportSize({ width: 1280, height: 720 });
    await nutri.goto(`/painel/pacientes/${ids.paciente}/perfil`);
    const faixa = nutri.getByRole('navigation', { name: 'Seções do prontuário' });
    await expect(faixa.getByRole('link')).toHaveCount(14);
    await expect(faixa.getByRole('link', { name: 'Composição', exact: true })).toHaveAttribute('href', `/painel/pacientes/${ids.paciente}/composicao`);
    await expect(faixa.getByRole('link').first()).toHaveText('Início');
    await expect(faixa.getByRole('link', { name: 'Perfil', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(faixa.getByRole('link').last()).toHaveText('Histórico');
    await expect(faixa.getByRole('link').last()).toHaveAccessibleName('Histórico de acessos');
    expect(await faixa.locator('ul').evaluate((ul) => ul.scrollWidth <= ul.clientWidth), 'a faixa de abas rola a 1280 px').toBe(true);
    await garantirTema(nutri, 'Claro');
    const r = await new AxeBuilder({ page: nutri }).withTags(TAGS).include('nav[aria-label="Seções do prontuário"]').analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
    expect(r.incomplete.map((i) => `${i.id}: ${i.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    // Plano 18 (§8.4, T7a): o cadastro em seções — os títulos são as legendas dos fieldsets
    for (const secao of ['Dados gerais', 'Contato e endereço', 'Observação']) await expect(nutri.getByRole('heading', { level: 2, name: secao })).toBeVisible();
    await expect(nutri.getByRole('button', { name: 'Salvar cadastro' })).toBeVisible();
    await expect(nutri.getByRole('heading', { level: 2, name: 'Acesso ao app' })).toBeVisible();
    await expect(nutri.getByRole('heading', { level: 2, name: 'Etiquetas' })).toBeVisible();
    await nutri.goto(`/painel/pacientes/${ids.paciente}`);
    await expect(faixa.getByRole('link', { name: 'Início', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(nutri.getByRole('button', { name: 'Salvar cadastro' })).toHaveCount(0);
  } finally {
    await escolherTema(nutri, 'Igual ao aparelho');
  }
});

/**
 * Plano 18 (RNF-261): o Início (com o cartão e o selo "No app"; com a nota "Cadastro incompleto"), o Perfil com o cadastro
 * inteiro, a lista e a página "No app do paciente", a 1280 e a 360 px, claro e escuro. As pacientes do cadastro do seed
 * (e2e/cadastro.ts): a completa tem conta, nome social, CPF e uma avaliação; a incompleta mostra a nota. Os estados abertos
 * (menu da linha, diálogo Adicionar, CPF repetido) ficam no cadastro.spec e no ficha.spec.
 */
test('Plano 18: Início, Perfil, lista e "No app do paciente" a 1280 e 360 px, claro e escuro', async () => {
  test.setTimeout(240_000);
  const completa = await fichaPelaBusca(nutri, SEMENTE_COMPLETA.email, SEMENTE_COMPLETA.nomeSocial);
  const incompleta = await fichaPelaBusca(nutri, SEMENTE_INCOMPLETA.email, SEMENTE_INCOMPLETA.nome);
  const telas = [
    { url: '/painel/pacientes', pronta: () => expect(nutri.getByRole('heading', { level: 1, name: 'Pacientes' })).toBeVisible() },
    { url: completa, pronta: () => expect(nutri.getByRole('region', { name: 'No app do paciente' })).toBeVisible() },
    { url: incompleta, pronta: () => expect(nutri.getByText('Cadastro incompleto: faltam estado civil e endereço.')).toBeVisible() },
    { url: `${completa}/perfil`, pronta: () => expect(nutri.getByLabel('CPF (opcional)')).toHaveValue(SEMENTE_COMPLETA.cpf) },
    { url: `${completa}/app`, pronta: () => expect(nutri.getByRole('heading', { name: 'No app do paciente' })).toBeVisible() },
  ];
  const falhas: string[] = [];
  try {
    for (const [largura, altura] of [[1280, 720], [360, 800]] as const) {
      await nutri.setViewportSize({ width: largura, height: altura });
      for (const tema of ['Claro', 'Escuro'] as const) {
        await escolherTema(nutri, tema);
        for (const t of telas) {
          await nutri.goto(t.url);
          await t.pronta();
          await nutri.waitForLoadState('networkidle');
          for (const v of await violacoes(nutri, undefined, { ignorarForaDaTela: largura < 1280 })) falhas.push(`${largura} px ${tema} ${t.url} — ${v}`);
        }
      }
    }
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 720 });
    await escolherTema(nutri, 'Igual ao aparelho');
  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 14B-1 (US-123): o id de um modelo de plano sugerido pela IA ainda sem aprovação. O banco do E2E é reaproveitado
 * (o ia-modelos.spec deixa o "Plano sugerido 2" sem aprovar); no banco novo (CI), pede um pacote (sandbox: nenhuma
 * chamada à API real). Um pacote por consultório (RN-103): se outro estiver em preparo, espera a lista ganhar o modelo.
 */
async function modeloSugeridoSemAprovacao(page: Page): Promise<string> {
  const achar = async (): Promise<string | null> => {
    await page.goto('/painel/planos/modelos');
    const item = page.getByRole('listitem').filter({ has: page.getByText('Sugestão da IA — revise', { exact: true }) }).first();
    if (!(await item.count())) return null;
    return (await item.getByRole('link').getAttribute('href'))?.split('/').pop() ?? null;
  };
  const id = await achar();
  if (id) return id;
  await page.goto('/painel/configuracoes');
  // (24/12/2026: um botão por área; desligado enquanto outro pacote está em preparo, caso em que só se espera)
  const gerar = page.getByRole('button', { name: /^(Gerar modelos|Gerar de novo os modelos|Tentar de novo os modelos) de Pessoas idosas$/ });
  if (await gerar.isEnabled()) await gerar.click();
  let achado: string | null = null;
  await expect.poll(async () => (achado = await achar()), { timeout: 120_000, intervals: [3_000] }).not.toBeNull();
  return achado!;
}

test('Plano 14B-1: Configurações com os modelos sugeridos pela IA, a marca na lista e um modelo sugerido (faixa e "Aprovar modelo"), nos três modos', async () => {
  test.setTimeout(240_000);
  const id = await modeloSugeridoSemAprovacao(nutri);
  const falhas: string[] = [];
  for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
    await escolherTema(nutri, tema);
    await nutri.emulateMedia({ colorScheme: aparelho });
    await nutri.goto('/painel/configuracoes');
    await expect(nutri.getByRole('heading', { name: 'Modelos sugeridos pela IA' })).toBeVisible();
    await nutri.waitForLoadState('networkidle');
    for (const v of await violacoes(nutri)) falhas.push(`${tema} /painel/configuracoes — ${v}`);
    await nutri.goto('/painel/planos/modelos');
    await expect(nutri.getByText('Sugestão da IA — revise', { exact: true }).first()).toBeVisible();
    for (const v of await violacoes(nutri)) falhas.push(`${tema} /painel/planos/modelos — ${v}`);
    await nutri.goto(`/painel/planos/modelos/${id}`);
    await expect(nutri.getByText('Modelo sugerido por inteligência artificial. Revise alimentos, quantidades e textos antes de aprovar. Depois de aprovado, o modelo é seu.')).toBeVisible();
    await expect(nutri.getByRole('button', { name: 'Aprovar modelo' })).toBeVisible();
    await nutri.waitForLoadState('networkidle');
    for (const v of await violacoes(nutri)) falhas.push(`${tema} /painel/planos/modelos/[id] — ${v}`);
  }
  await nutri.emulateMedia({ colorScheme: 'light' });
  expect(falhas).toEqual([]);
});

/**
 * Plano 14B-2 (US-120, US-121): as telas do resumo e do rascunho com a tarefa PRONTA (no laço de cima, o paciente não
 * autorizou a IA e elas mostram só o aviso). Um paciente que autoriza a versão 1.1 no app, duas antropometrias (a tabela
 * "Dados usados" aparece) e as duas tarefas pelo sandbox (nenhuma chamada à API real).
 */
test('Plano 14B-2: o resumo do histórico e o rascunho de plano com a tarefa pronta, nos três modos e em 768 px', async ({ browser }) => {
  test.setTimeout(240_000);
  const paciente = await pacienteNoPortal(browser, nutri, '10.9.29.31');
  await paciente.page.goto('/p/perfil/ia');
  await paciente.page.getByRole('button', { name: 'Autorizo o envio para fora do Brasil' }).click();
  await expect(paciente.page.getByRole('status').filter({ hasText: 'Autorização registrada. Você pode retirar quando quiser.' })).toBeVisible();
  await paciente.page.context().close();
  const p = paciente.prontuario;
  await avaliar(nutri, p, '2026-08-01', '80');
  await avaliar(nutri, p, '2026-09-01', '78,5');
  await nutri.goto(`${p}/resumo-ia`);
  await nutri.getByRole('button', { name: 'Gerar resumo' }).click();
  await expect(nutri.getByText(/^Resumo gerado por IA em /)).toBeVisible({ timeout: 90_000 });
  await nutri.goto(`${p}/plano-alimentar/rascunho-ia`);
  await nutri.getByLabel('Meta de energia (kcal/dia)').fill('1800');
  await nutri.getByLabel('Proteína (% da energia)').fill('20');
  await nutri.getByLabel('Carboidrato (%)').fill('50');
  await nutri.getByLabel('Lipídio (%)').fill('30');
  await nutri.getByRole('button', { name: 'Gerar rascunho' }).click();
  await expect(nutri.getByRole('heading', { name: 'Rascunho sugerido pela IA' })).toBeVisible({ timeout: 120_000 });

  const telas = [
    { url: `${p}/resumo-ia`, pronta: () => expect(nutri.getByRole('table', { name: 'Dados usados' })).toBeVisible() },
    { url: `${p}/plano-alimentar/rascunho-ia`, pronta: () => expect(nutri.getByRole('button', { name: 'Usar como rascunho' })).toBeVisible() },
  ];
  const falhas: string[] = [];
  for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
    await escolherTema(nutri, tema);
    await nutri.emulateMedia({ colorScheme: aparelho });
    for (const t of telas) {
      await nutri.goto(t.url);
      await t.pronta();
      await nutri.waitForLoadState('networkidle');
      for (const v of await violacoes(nutri)) falhas.push(`${tema} ${t.url} — ${v}`);
    }
  }
  await nutri.emulateMedia({ colorScheme: 'light' });
  expect(falhas).toEqual([]);
  await nutri.setViewportSize({ width: 768, height: 1000 });
  try {
    for (const t of telas) {
      await nutri.goto(t.url);
      await t.pronta();
      expect(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), t.url).toBe(true);
    }
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 720 });
  }
});

test('768 px: nenhuma tela do painel rola na horizontal', async () => {
  await nutri.setViewportSize({ width: 768, height: 1000 });
  try {
    for (const url of rotas) {
      await nutri.goto(url);
      await nutri.waitForLoadState('networkidle');
      expect(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), url).toBe(true);
    }
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 720 });
  }
  expect(errosCsp, 'violação de CSP em alguma tela do painel (D7)').toEqual([]);
});

// SUS-125: com a conta E2E_FIN_AXE, a do Plano 20 (acima, em série com este teste). Com a nutri-e2e, o tema é trocado ao
// mesmo tempo pelas specs do outro worker (cadastro, ficha, lembretes), e o recarregar daria o tema de outra spec.
test('D17: o botão de tema alterna, persiste depois de recarregar e em outro aparelho (está na conta, não no navegador)', async ({ browser }) => {
  if (!finAxe) {
    // só sem o Plano 20 (--grep)
    finAxe = await entrarComo(browser, FIN_AXE.email, FIN_AXE.senha, '10.9.20.2');
    await expect(finAxe).toHaveURL(/\/painel$/, { timeout: ESPERA_DO_SERVIDOR });
  }
  const fa = finAxe;
  await escolherTema(fa, 'Claro');
  await fa.goto('/painel');
  const botao = fa.getByRole('button', { name: 'Modo escuro' });
  await expect(botao).toHaveAttribute('aria-pressed', 'false');
  await botao.focus();
  // o `data-tema` muda na hora (otimista, no `onSubmit`) e a Server Action grava depois: recarregar antes da resposta cancela a
  // gravação e a página volta com o tema velho — espera a resposta da ação (que só vem depois de gravar a conta)
  const gravou = fa.waitForResponse((r) => r.request().method() === 'POST' && r.request().headers()['next-action'] !== undefined);
  await fa.keyboard.press('Enter');
  await gravou;
  await expect(fa.locator('[data-tema="escuro"]')).toBeAttached();
  await fa.reload();
  await expect(fa.getByRole('button', { name: 'Modo escuro' })).toHaveAttribute('aria-pressed', 'true');
  await fa.goto('/conta/seguranca'); // fora do /painel, o mesmo tema da conta (D17)
  await expect(fa.locator('[data-tema="escuro"]')).toBeAttached();
  const outro = await entrarComo(browser, FIN_AXE.email, FIN_AXE.senha, '10.9.13.85');
  await expect(outro.locator('[data-tema="escuro"]')).toBeAttached({ timeout: ESPERA_DO_SERVIDOR }); // logo depois do login
  await outro.context().close();
});

test('Plano 25 (revisão da T6a, I2): o pior caso do menu — 11 itens, com "Exames recebidos", "Mensagens", "Relatórios" e "Tarefas" — quebra linha sem cobrir o conteúdo, a 1280 e a 360 px', async () => {
  // o consultório principal da semente liga os exames (10 itens desde o Plano 26, que trouxe "Relatórios"; 11 com o "Tarefas" do Plano 29); "Mensagens" com ou sem número
  const menu = nutri.getByRole('navigation', { name: 'Menu do painel' });
  for (const width of [1280, 360]) {
    await nutri.setViewportSize({ width, height: 800 });
    await nutri.goto('/painel/mensagens');
    await expect(menu.getByRole('link')).toHaveCount(11);
    await expect(menu.getByRole('link', { name: 'Relatórios', exact: true })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Exames recebidos', exact: false })).toBeVisible();
    // com ou sem número (o contador depende do que as outras specs leram): o pior caso de largura é com número, e o rótulo
    // visível "Mensagens (n)" só cabe a mais; a checagem de sobreposição vale nos dois
    await expect(menu.getByRole('link', { name: /^Mensagens(, \d+ não lidas?)?$/ })).toBeVisible();
    const caixa = async (sel: string) => (await nutri.locator(sel).first().boundingBox())!;
    const cabecalho = await caixa('header');
    const nav = await caixa('nav[aria-label="Menu do painel"]');
    const conteudo = await caixa('main');
    expect(cabecalho.y + cabecalho.height, `${width}px: o cabeçalho acima do <main>`).toBeLessThanOrEqual(conteudo.y + 0.5);
    expect(nav.y + nav.height, `${width}px: o menu não sobrepõe o <main>`).toBeLessThanOrEqual(conteudo.y + 0.5);
    expect(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px: sem rolagem lateral`).toBe(true);
  }
  await nutri.setViewportSize({ width: 1280, height: 720 });
});

test('teclado: Tab chega aos itens do menu na ordem da tela, e o item atual é anunciado', async () => {
  await nutri.goto('/painel/agenda');
  const menu = nutri.getByRole('navigation', { name: 'Menu do painel' });
  await expect(menu.getByRole('link', { name: 'Agenda', exact: true })).toHaveAttribute('aria-current', 'page');
  const rotulos: string[] = [];
  await menu.getByRole('link', { name: 'Início' }).focus();
  // Plano 12 (D11): o seed liga o recebimento de exames, então "Exames recebidos" é o 5º item; Plano 25 (CH-D14):
  // "Mensagens", sempre, no lugar de "Dúvidas dos pacientes" (Plano 15), antes de "Conteúdos". Os contadores " (n)"
  // dependem do que as outras specs deixaram no banco de dev e saem da comparação. Plano 20 (RN-327): "Financeiro" antes de
  // "Configurações", sempre (não depende de configuração), e o menu chega a 9 itens (R-310); Plano 26: "Relatórios" entre
  // "Financeiro" e "Configurações" (10); Plano 29 (RN-606): "Tarefas" logo depois de "Agenda", sempre (o contador sai da comparação), e o menu chega a 11 itens
  for (let i = 0; i < 11; i++) {
    rotulos.push((await nutri.evaluate(() => document.activeElement?.textContent ?? '')).trim().replace(/ \(\d+\)$/, ''));
    await nutri.keyboard.press('Tab');
  }
  expect(rotulos).toEqual(['Início', 'Pacientes', 'Agenda', 'Tarefas', 'Diários', 'Exames recebidos', 'Mensagens', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações']);
});

/**
 * Plano 29 (RNF-605, TN-D51; T5b): os estados de Tarefas e Notas fora de ROTAS_DO_PAINEL — a tarefa com erro de formulário,
 * a lista de notas com 10 fixadas e o limite junto do cartão, as telas com `?ok=` (a mensagem na região com foco), o diálogo
 * "Excluir tarefa" aberto, a lista filtrada por paciente (com "Limpar"), o Início da ficha com a seção Tarefas aberta (com
 * tarefas), vazia e de paciente bloqueado (nada listado e sem "Adicionar"), e o diálogo "Adicionar ao prontuário" aberto (com
 * "Tarefa" no grupo "Outros"), a tela da tarefa de paciente bloqueado ("Tarefa não encontrada."), "Atrasadas" vazia e a nota
 * com erro de formulário — nos três modos, a 1280 e a 360 px (a 360 px, sem rolagem lateral, como no Plano 20; também
 * as telas de Tarefas e Notas de ROTAS_DO_PAINEL). Conta própria `E2E_TAREFAS_AXE` (consultório NOVO a cada `pnpm e2e:seed`,
 * com 10 notas fixadas e a "Nota solta do axe"; credencial copiada: importar o seed roda o seed), no IP 10.9.29.101 (bloco
 * 10.9.29.100–.119 do Plano 29, TN-D60). Nos diálogos, a página por baixo sai do cálculo (visibility: hidden, como no
 * ficha.spec) e o axe confere só o diálogo.
 */
test('Plano 29: Tarefas e Notas — erro de formulário, 10 fixadas, ?ok=, Excluir aberto, Início com Tarefas e Adicionar aberto, nos três modos, 1280 e 360 px', async ({ browser }) => {
  test.setTimeout(480_000);
  const TAREFAS_AXE = { email: 'tarefas-axe-e2e@nutridebby.test', senha: 'Nutri2026segura' };
  const NOTA_SOLTA = 'Nota solta do axe';
  const ax = await entrarComo(browser, TAREFAS_AXE.email, TAREFAS_AXE.senha, '10.9.29.101');
  await expect(ax).toHaveURL(/\/painel$/);
  const s = Date.now().toString(36);
  const comTarefa = await criarPacientePeloFormulario(ax, { nome: `Ana Com Tarefa ${s}`, email: `ana-tarefa-axe-${s}@nutridebby.test` });
  const semTarefa = await criarPacientePeloFormulario(ax, { nome: `Bia Sem Tarefa ${s}`, email: `bia-tarefa-axe-${s}@nutridebby.test` });
  const nomeBloqueada = `Cris Bloqueada ${s}`;
  const bloqueada = await criarPacientePeloFormulario(ax, { nome: nomeBloqueada, email: `cris-tarefa-axe-${s}@nutridebby.test` });
  const idDe = (prontuario: string) => prontuario.split('/').pop()!;
  const novaTarefa = async (prontuario: string, titulo: string, prazo?: string) => {
    await ax.goto(`/painel/tarefas/nova?paciente=${idDe(prontuario)}`);
    await ax.getByLabel('O que precisa ser feito').fill(titulo);
    if (prazo) await ax.getByLabel('Prazo (opcional)').fill(prazo);
    await ax.getByRole('button', { name: 'Salvar tarefa' }).click();
    await expect(ax.getByRole('status').filter({ hasText: 'Tarefa criada.' })).toBeVisible();
  };
  await novaTarefa(comTarefa, `Revisar orçamento ${s}`, '2030-01-15');
  await novaTarefa(comTarefa, `Separar material ${s}`);
  await novaTarefa(bloqueada, `Devolver material ${s}`, '2030-02-01');
  // o id de uma tarefa (a tela da tarefa com o diálogo "Excluir tarefa")
  await ax.goto(`/painel/tarefas?paciente=${idDe(comTarefa)}`);
  const href = (await ax.getByRole('link', { name: `Revisar orçamento ${s}`, exact: true }).getAttribute('href')) ?? '';
  expect(href).toMatch(/^\/painel\/tarefas\/[0-9a-f-]{36}$/);
  // o href da tarefa da paciente que vai ser bloqueada, guardado ANTES do bloqueio (depois, a lista não a mostra mais): a tela
  // dela passa a "Tarefa não encontrada." (RN-604)
  await ax.goto(`/painel/tarefas?paciente=${idDe(bloqueada)}`);
  const hrefBloqueada = (await ax.getByRole('link', { name: `Devolver material ${s}`, exact: true }).getAttribute('href')) ?? '';
  expect(hrefBloqueada).toMatch(/^\/painel\/tarefas\/[0-9a-f-]{36}$/);
  // a terceira paciente passa a bloqueada (pedido de exclusão atendido): a tarefa dela fica guardada e escondida (RN-604)
  await ax.goto(`${bloqueada}/privacidade`);
  await ax.getByLabel('Digite o nome do paciente para confirmar').fill(nomeBloqueada);
  await ax.getByRole('button', { name: 'Atender pedido de exclusão' }).click();
  await expect(ax.getByText(/^Pedido atendido em/)).toBeVisible();

  const secoes = (p: Page) => p.locator('[data-guia="secoes-inicio"]');
  type Estado = { page: Page; url: string; pronta: (p: Page) => Promise<void>; dialogo?: boolean };
  const estados: Estado[] = [
    {
      page: ax,
      url: '/painel/tarefas/nova',
      pronta: async (p) => {
        await p.getByRole('button', { name: 'Salvar tarefa' }).click();
        await expect(p.getByRole('alert').filter({ hasText: 'Informe o que precisa ser feito.' })).toBeVisible();
      },
    },
    {
      page: ax,
      url: '/painel/tarefas/notas',
      pronta: async (p) => {
        await expect(p.getByText('Fixada', { exact: true })).toHaveCount(10);
        await p.getByRole('button', { name: `Fixar no topo: ${NOTA_SOLTA}`, exact: true }).click();
        await expect(p.getByText('Desafixe outra nota antes (máximo de 10).')).toBeFocused();
      },
    },
    { page: ax, url: '/painel/tarefas?ok=concluida&envio=1', pronta: (p) => expect(p.getByRole('status').filter({ hasText: 'Tarefa concluída.' })).toBeFocused() },
    { page: ax, url: '/painel/tarefas/notas?ok=fixada&envio=1', pronta: (p) => expect(p.getByRole('status').filter({ hasText: 'Nota fixada.' })).toBeFocused() },
    { page: ax, url: `/painel/tarefas?paciente=${idDe(comTarefa)}`, pronta: (p) => expect(p.getByRole('link', { name: 'Limpar o filtro do paciente' })).toBeVisible() },
    // revisão da T5b: a tarefa de titular bloqueado ("Tarefa não encontrada."), o vazio de um filtro e a nota com erro
    {
      page: ax,
      url: hrefBloqueada,
      pronta: async (p) => {
        await expect(p.getByText('Tarefa não encontrada.', { exact: true })).toBeVisible();
        await expect(p.getByRole('link', { name: 'Voltar para Tarefas' })).toBeVisible();
      },
    },
    { page: ax, url: '/painel/tarefas?filtro=atrasadas', pronta: (p) => expect(p.getByText('Nenhuma tarefa atrasada.', { exact: true })).toBeVisible() },
    {
      page: ax,
      url: '/painel/tarefas/notas/nova',
      pronta: async (p) => {
        await p.getByRole('button', { name: 'Salvar nota' }).click();
        await expect(p.getByRole('alert').filter({ hasText: 'Informe o título.' })).toBeVisible();
      },
    },
    {
      page: ax,
      url: href,
      dialogo: true,
      pronta: async (p) => {
        await p.getByRole('button', { name: 'Excluir tarefa' }).click();
        await expect(p.getByRole('alertdialog', { name: 'Excluir tarefa' }).getByRole('button', { name: 'Cancelar' })).toBeFocused();
      },
    },
    { page: ax, url: comTarefa, pronta: (p) => expect(secoes(p).getByRole('heading', { name: 'Tarefas (2)', level: 3 })).toBeVisible() },
    { page: ax, url: semTarefa, pronta: (p) => expect(secoes(p).getByRole('heading', { name: 'Tarefas (0)', level: 3 })).toBeVisible() },
    {
      page: ax,
      url: bloqueada,
      pronta: async (p) => {
        await expect(secoes(p).getByRole('heading', { name: 'Tarefas (0)', level: 3 })).toBeVisible();
        await expect(p.getByRole('button', { name: 'Adicionar ao prontuário' })).toHaveCount(0);
      },
    },
    {
      page: ax,
      url: comTarefa,
      dialogo: true,
      pronta: async (p) => {
        await p.getByRole('button', { name: 'Adicionar ao prontuário' }).click();
        const d = p.getByRole('dialog', { name: 'Adicionar ao prontuário' });
        await expect(d.getByRole('heading', { name: 'Adicionar ao prontuário' })).toBeFocused();
        await expect(d.getByRole('link', { name: 'Tarefa', exact: true })).toHaveAttribute('href', `/painel/tarefas/nova?paciente=${idDe(comTarefa)}`);
      },
    },
  ];
  const deTarefas = rotas.filter((u) => u.startsWith('/painel/tarefas'));
  expect(deTarefas.length, 'as telas de Tarefas e Notas em ROTAS_DO_PAINEL').toBeGreaterThanOrEqual(6);
  const falhas: string[] = [];
  try {
    for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
      await escolherTema(ax, tema);
      await escolherTema(nutri, tema);
      for (const p of [ax, nutri]) await p.emulateMedia({ colorScheme: aparelho });
      for (const largura of [1280, 360]) {
        const telas: Estado[] = largura === 360 ? [...estados, ...deTarefas.map((url) => ({ page: nutri, url, pronta: async () => {} }))] : estados;
        for (const t of telas) {
          await t.page.setViewportSize({ width: largura, height: largura === 360 ? 780 : 720 });
          await t.page.goto(t.url);
          await t.pronta(t.page);
          await t.page.waitForLoadState('networkidle');
          if (t.dialogo) {
            await t.page.evaluate(() => {
              for (const e of Array.from(document.body.children)) (e as HTMLElement).style.visibility = 'hidden';
              for (const d of Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]'))) d.style.visibility = 'visible';
            });
          }
          for (const v of await violacoes(t.page, t.dialogo ? 'dialog[open]' : undefined, { ignorarForaDaTela: largura < 1280 })) falhas.push(`${tema} ${largura} px ${t.url}${t.dialogo ? ' (diálogo)' : ''} — ${v}`);
          if (largura === 360 && !(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) {
            falhas.push(`${tema} 360 px ${t.url} — rola na horizontal`);
          }
        }
        for (const p of [ax, nutri]) await p.setViewportSize({ width: 1280, height: 720 });
      }
    }
  } finally {
    for (const p of [ax, nutri]) {
      await p.setViewportSize({ width: 1280, height: 720 });
      await p.emulateMedia({ colorScheme: 'light' });
    }
    await escolherTema(ax, 'Igual ao aparelho');
    await escolherTema(nutri, 'Igual ao aparelho');
    await ax.context().close();

  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 26 (RNF-481): as sete telas dos Relatórios (as seis seções e a impressão) a 1280 e a 360 px, claro e escuro — a
 * 1280 px elas já passam no laço de ROTAS_DO_PAINEL nos três modos; aqui, também a 360 px (sem rolagem lateral: a tabela
 * por mês rola dentro da própria região) e o erro do período aberto (`aria-invalid` e o aviso com o foco). A impressão
 * grava um `exportar` sem paciente a cada visita (agregado da Agenda), como no laço geral.
 */
test('Plano 26: Relatórios (seções, erro do período e impressão) a 1280 e 360 px, claro e escuro', async () => {
  test.setTimeout(240_000);
  const doRelatorio = rotas.filter((u) => u.startsWith('/painel/relatorios'));
  expect(doRelatorio, 'as telas dos Relatórios em ROTAS_DO_PAINEL').toHaveLength(8);
  const telas = [...doRelatorio, '/painel/relatorios/agenda?de=2026-06&ate=2026-01'];
  const falhas: string[] = [];
  try {
    for (const [largura, altura] of [[1280, 720], [360, 800]] as const) {
      await nutri.setViewportSize({ width: largura, height: altura });
      for (const tema of ['Claro', 'Escuro'] as const) {
        await escolherTema(nutri, tema);
        for (const url of telas) {
          await nutri.goto(url);
          await expect(nutri.getByRole('heading', { level: 1 })).toBeVisible();
          await nutri.waitForLoadState('networkidle');
          for (const v of await violacoes(nutri, undefined, { ignorarForaDaTela: largura < 1280 })) falhas.push(`${largura} px ${tema} ${url} — ${v}`);
          if (largura === 360 && !(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${tema} 360 px ${url} — rola na horizontal`);
        }
      }
    }
    // o erro do período: o "De" inválido e descrito pelo aviso, que recebe o foco no carregamento
    await nutri.goto('/painel/relatorios/agenda?de=2026-06&ate=2026-01');
    await expect(nutri.getByLabel('De', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(nutri.getByText('O mês inicial não pode ser depois do final.')).toBeFocused();
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 720 });
    await escolherTema(nutri, 'Igual ao aparelho');
  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 26 (RNF-481, T8): as telas da recepção com a conta DELA — o laço da nutricionista só veria o redirect. O Início da
 * recepção e "Sem permissão" (os dois textos) com `E2E_RECEPCAO` (manual guiado todo visto pela semente: o tour não cobre a
 * tela) e "Contrato do consultório pendente" com `E2E_RECEPCAO_CONTRATO` (consultório com o DPA antigo a cada execução), a
 * 1280 e a 360 px, claro e escuro. A recepção não tem Configurações: o tema muda pelo botão do cabeçalho (`alternarTemaAction`),
 * que só alterna entre claro e escuro — a conta fica no claro no fim. Contas copiadas da semente (importar o seed roda o
 * seed); 2FA de teste com o segredo da E2E_DOCS, digitado pelo `entrarComo`. IPs 10.9.36.15 e .16 (RE-D50).
 */
const RECEPCAO_AXE = { email: 'recepcao-e2e@nutridebby.test', senha: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' };
const RECEPCAO_CONTRATO_AXE = { email: 'recepcao-contrato-e2e@nutridebby.test', senha: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' };

async function entrarComoRecepcao(browser: Browser, cred: typeof RECEPCAO_AXE, ip: string, destino: RegExp): Promise<Page> {
  // o entrarComo passa pelo desafio do 2FA (o segredo da semente)
  const page = await entrarComo(browser, cred.email, cred.senha, ip, { viewport: { width: 1280, height: 720 } });
  await expect(page).toHaveURL(destino);
  return page;
}

/** O botão "Modo escuro" do cabeçalho (aria-pressed): um clique alterna entre claro e escuro; espera o servidor gravar. */
async function temaPeloCabecalho(page: Page, escuro: boolean): Promise<void> {
  await page.goto(page.url());
  const botao = page.getByRole('button', { name: 'Modo escuro' });
  if ((await botao.getAttribute('aria-pressed')) === String(escuro)) return;
  await botao.click();
  await expect(botao).toHaveAttribute('aria-pressed', String(escuro));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Modo escuro' })).toHaveAttribute('aria-pressed', String(escuro));
}

test('Plano 26: Início da recepção, "Sem permissão" e "Contrato pendente" com a conta dela, claro e escuro, 1280 e 360 px', async ({ browser }) => {
  test.setTimeout(240_000);
  // revisão da P26-08: o Início dela com conteúdo — a nutricionista marca uma consulta de hoje (no fuso do consultório) para
  // um paciente desta execução; o horário varia por execução (o seed não apaga consultas: o mesmo horário daria conflito)
  const sufixo = Date.now().toString(36);
  const nomeHoje = `Paciente Recepção Axe ${sufixo}`;
  await criarPacientePeloFormulario(nutri, { nome: nomeHoje, email: `rec-axe-${sufixo}@nutridebby.test` });
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  // a repetição do grupo serial (retries do CI) roda de novo no mesmo banco, minutos depois: a consulta da 1ª tentativa (60 min)
  // pode cobrir o horário sorteado. No "Conflito com a consulta de …", tenta a próxima hora (19h a 22h, mesmo minuto: não se cobrem)
  const minutos = Math.floor(Date.now() / 60_000);
  const minuto = String((Math.floor(minutos / 4) % 4) * 15).padStart(2, '0');
  const marcada = nutri.getByRole('status').filter({ hasText: 'Consulta marcada.' });
  const conflito = nutri.getByText(/^Conflito com a consulta de /);
  for (let i = 0; i < 4; i++) {
    const hora = `${String(19 + ((minutos + i) % 4)).padStart(2, '0')}:${minuto}`;
    await nutri.goto(`/painel/agenda/nova?data=${hoje}`);
    await nutri.getByLabel('Paciente').selectOption({ label: `${nomeHoje} (rec-axe-${sufixo}@nutridebby.test)` });
    await nutri.getByLabel('Hora').fill(hora);
    await nutri.getByRole('button', { name: 'Marcar consulta' }).click();
    await expect(marcada.or(conflito)).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
    if (await marcada.isVisible()) break;
  }
  await expect(marcada).toBeVisible();
  const rec = await entrarComoRecepcao(browser, RECEPCAO_AXE, '10.9.36.15', /\/painel$/);
  const contrato = await entrarComoRecepcao(browser, RECEPCAO_CONTRATO_AXE, '10.9.36.16', /\/painel\/contrato-pendente$/);
  // teclado (RN-514): o Tab percorre o menu dela, na ordem da tela, sem os itens da nutricionista (sem a permissão do Financeiro)
  const menu = rec.getByRole('navigation', { name: 'Menu do painel' });
  await expect(menu.getByRole('link', { name: 'Início', exact: true })).toHaveAttribute('aria-current', 'page');
  await menu.getByRole('link', { name: 'Início', exact: true }).focus();
  const rotulos: string[] = [];
  for (let i = 0; i < 4; i++) {
    rotulos.push((await rec.evaluate(() => document.activeElement?.textContent ?? '')).trim());
    await rec.keyboard.press('Tab');
  }
  expect(rotulos).toEqual(['Início', 'Pacientes', 'Agenda', 'Relatórios']);
  expect(await rec.evaluate(() => !!document.activeElement?.closest('nav[aria-label="Menu do painel"]')), 'o 5º Tab já sai do menu').toBe(false);
  const h1 = (nome: string | RegExp) => (p: Page) => expect(p.getByRole('heading', { level: 1, name: nome })).toBeVisible();
  const estados: { page: Page; url: string; pronta: (p: Page) => Promise<void> }[] = [
    { page: rec, url: '/painel', pronta: async (p) => {
      await h1(/^Seu dia, /)(p);
      await expect(p.locator('[data-guia="agenda-hoje"]').getByText(nomeHoje)).toBeVisible();
    } },
    { page: rec, url: '/painel/sem-permissao?motivo=nutri', pronta: h1('Sem permissão') },
    { page: rec, url: '/painel/sem-permissao?motivo=financeiro', pronta: h1('Sem permissão') },
    { page: contrato, url: '/painel/contrato-pendente', pronta: h1('Contrato do consultório pendente') },
  ];
  const falhas: string[] = [];
  try {
    for (const [modo, escuro] of [['claro', false], ['escuro', true]] as const) {
      for (const p of [rec, contrato]) await temaPeloCabecalho(p, escuro);
      for (const [largura, altura] of [[1280, 720], [360, 800]] as const) {
        for (const t of estados) {
          await t.page.setViewportSize({ width: largura, height: altura });
          await t.page.goto(t.url);
          await t.pronta(t.page);
          await t.page.waitForLoadState('networkidle');
          for (const v of await violacoes(t.page, undefined, { ignorarForaDaTela: largura < 1280 })) falhas.push(`${modo} ${largura} px ${t.url} — ${v}`);
          if (largura === 360 && !(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${modo} 360 px ${t.url} — rola na horizontal`);
        }
      }
      for (const p of [rec, contrato]) await p.setViewportSize({ width: 1280, height: 720 });
    }
  } finally {
    for (const p of [rec, contrato]) {
      await p.setViewportSize({ width: 1280, height: 720 });
      await temaPeloCabecalho(p, false);
      await p.context().close();
    }
  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 23 (US-400, US-404 a US-406, RNF-403): a agenda em Mês, a Semana com "Mostrar 24 horas", filtro de local e
 * aniversários, os Locais e a impressão — nos três modos, a 1280 e a 360 px (a 360 px a grade e o Mês viram lista por dia,
 * sem rolagem lateral). O id do local vem do próprio filtro ("Clínica Centro E2E" da semente, AG-D59). T11: os filtros
 * "Local" de Pacientes e de Lançamentos com o local de 60 caracteres da semente escolhido (sem rolagem a 360 px).
 */
test('Plano 23: agenda em Mês e em Semana com filtro e 24 horas, Locais e impressão, nos três modos, 1280 e 360 px', async () => {
  test.setTimeout(240_000);
  await nutri.goto('/painel/agenda');
  const local = await nutri.getByLabel('Local', { exact: true }).locator('option', { hasText: 'Clínica Centro E2E' }).getAttribute('value');
  expect(local).toMatch(/^[0-9a-f-]{36}$/);
  // T11 (revisão da interface I-2): o local de 60 caracteres da semente nos filtros "Local" de Pacientes e de Lançamentos
  const localLongo = await nutri.getByLabel('Local', { exact: true }).locator('option', { hasText: 'Centro Integrado de Nutrição Clínica e Esportiva Sala E2E 60' }).getAttribute('value');
  expect(localLongo).toMatch(/^[0-9a-f-]{36}$/);
  // M1 (revisão da T5): a semana do agenda-2.spec (segunda daqui a ~120 dias), com consulta, bloqueio e o aniversário da
  // Lia — quando o agenda-2.spec roda antes (o comando do E2E o põe primeiro); sem ele, a semana vem vazia e o axe mede o resto
  const d = new Date(Date.now() + 120 * 86_400_000);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  const semana = d.toISOString().slice(0, 10);
  const urls = [
    `/painel/agenda?visao=mes&data=${semana}&aniversario=1`,
    `/painel/agenda?visao=semana&data=${semana}&horas=24&local=${local}&aniversario=1`,
    `/painel/agenda?visao=semana&data=${semana}&aniversario=1`,
    `/painel/agenda?visao=lista&data=${semana}`,
    '/painel/agenda/locais',
    `/painel/agenda/imprimir?visao=semana&data=${semana}`,
    `/painel/pacientes?local=${localLongo}`,
    `/painel/financeiro/lancamentos?local=${localLongo}`,
  ];
  const falhas: string[] = [];
  try {
    for (const [modo, tema, aparelho] of [
      ['claro', 'Claro', 'light'],
      ['escuro', 'Escuro', 'light'],
      ['igual ao aparelho (aparelho escuro)', 'Igual ao aparelho', 'dark'],
    ] as const) {
      await escolherTema(nutri, tema);
      await nutri.emulateMedia({ colorScheme: aparelho });
      for (const [largura, altura] of [[1280, 720], [360, 780]] as const) {
        await nutri.setViewportSize({ width: largura, height: altura });
        for (const url of urls) {
          await nutri.goto(url);
          await nutri.waitForLoadState('networkidle');
          for (const v of await violacoes(nutri, undefined, { ignorarForaDaTela: largura === 360 })) falhas.push(`${modo} ${largura} px ${url} — ${v}`);
          if (largura === 360 && !(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${modo} 360 px ${url} — rola na horizontal`);
        }
      }
    }
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 720 });
    await nutri.emulateMedia({ colorScheme: 'light' });
    await escolherTema(nutri, 'Igual ao aparelho');
  }
  expect(falhas).toEqual([]);
});

/**
 * Revisão final do PR 2 do Plano 26 (RNF-481): o resto das telas da recepção, com a conta dela, a 1280 e a 360 px, claro e
 * escuro — `/conta/seguranca` (o guia próprio, aberto e fechado, e o "Sair" de 44 px; a Segurança sem o 2FA, com o aviso,
 * fica no equipe-primeiro-acesso.spec, a única conta da recepção sem o 2FA), `/painel/ajuda` (o índice só com os guias
 * dela, nunca os clínicos), `/conta/outro-papel` vinda do portal (`/p/inicio`) e do admin (`/admin`) e
 * `/conta/acesso-desativado` com os dois textos: `E2E_RECEPCAO_DESATIVADA` (linha desativada, RN-503) e
 * `E2E_RECEPCAO_SEM_TERMO` (ativa, com o 2FA, sem o termo de confidencialidade, RN-500: desde o code review do PR 2, o termo
 * inteiro, a caixa e o botão "Aceitar e continuar" — o axe não aceita). As duas não abrem o painel: o tema delas é o
 * da semente ("Igual ao aparelho"), e o claro e o escuro vêm do aparelho (`emulateMedia`). IPs 10.9.36.17 a .19 (RE-D50).
 */
const RECEPCAO_DESATIVADA_AXE = { email: 'recepcao-desativada-e2e@nutridebby.test', senha: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' };
const RECEPCAO_SEM_TERMO_AXE = { email: 'recepcao-sem-termo-e2e@nutridebby.test', senha: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' };

test('Plano 26: Segurança, manual, "outra conta" e "Acesso desativado" com as contas da recepção, claro e escuro, 1280 e 360 px', async ({ browser }) => {
  test.setTimeout(240_000);
  const rec = await entrarComoRecepcao(browser, RECEPCAO_AXE, '10.9.36.17', /\/painel$/);
  const desativada = await entrarComoRecepcao(browser, RECEPCAO_DESATIVADA_AXE, '10.9.36.18', /\/conta\/acesso-desativado$/);
  const semTermo = await entrarComoRecepcao(browser, RECEPCAO_SEM_TERMO_AXE, '10.9.36.19', /\/conta\/acesso-desativado$/);

  // as contas sem acesso não abrem nenhuma outra tela: nem o painel, nem a Segurança (a página do aviso vence o 2FA)
  for (const p of [desativada, semTermo]) {
    for (const rota of ['/painel', '/painel/ajuda', '/conta/seguranca', '/p/inicio']) {
      await p.goto(rota);
      await expect(p, rota).toHaveURL(/\/conta\/acesso-desativado$/);
    }
  }
  // o manual da recepção: o índice só com os guias dela (RN-513, RE-D42) — nenhum guia clínico nem da nutricionista
  await rec.goto('/painel/ajuda');
  const indice = rec.getByRole('navigation', { name: 'Nesta página' });
  await expect(indice.getByRole('link')).toHaveText(['Relatórios', 'Início da recepção', 'Pacientes (recepção)', 'Cadastro do paciente (recepção)', 'Agenda (recepção)', 'Financeiro (recepção)', 'Segurança da conta (recepção)']);
  // e as seções do manual (cada uma rotulada pelo próprio título, `<id>-titulo`) são só os dela (e o dos Relatórios, que é dos dois papéis)
  const secoesDoManual = await rec.evaluate(() =>
    [...document.querySelectorAll('section[id][aria-labelledby]')].filter((s) => s.getAttribute('aria-labelledby') === `${s.id}-titulo`).map((s) => s.id),
  );
  expect(secoesDoManual).toEqual(['relatorios', 'recepcao-inicio', 'recepcao-pacientes', 'recepcao-cadastro', 'recepcao-agenda', 'recepcao-financeiro', 'recepcao-seguranca']);
  // a tela de outra conta, vinda do portal e do admin (RE-D67): só os rótulos dos papéis
  await rec.goto('/p/inicio');
  await expect(rec).toHaveURL(/\/conta\/outro-papel\?esperado=paciente$/);
  await expect(rec.getByRole('status')).toHaveText('Este aparelho está conectado como recepção. Saia e entre com a conta de paciente.');
  await rec.goto('/admin');
  await expect(rec).toHaveURL(/\/conta\/outro-papel\?esperado=admin$/);
  await expect(rec.getByRole('status')).toHaveText('Este aparelho está conectado como recepção. Saia e entre com a conta de administrador.');
  await expect(rec.getByRole('link', { name: 'Ir para o painel' })).toHaveAttribute('href', '/painel');

  const h1 = (nome: string) => async (p: Page) => {
    await expect(p.getByRole('heading', { level: 1, name: nome })).toBeVisible();
  };
  const sair44 = async (p: Page) => {
    const caixa = await p.getByRole('button', { name: 'Sair' }).boundingBox();
    expect(caixa?.height ?? 0, `${p.url()}: o "Sair" com 44 px`).toBeGreaterThanOrEqual(44);
  };
  const estados: { page: Page; url: string; pronta: (p: Page) => Promise<void> }[] = [
    { page: rec, url: '/conta/seguranca', pronta: async (p) => {
      await h1('Segurança da conta')(p);
      await expect(p.getByText('A verificação em duas etapas está ativa.')).toBeVisible();
      await sair44(p);
    } },
    { page: rec, url: '/conta/seguranca#guia-aberto', pronta: async (p) => {
      await h1('Segurança da conta')(p);
      await p.locator('summary', { hasText: 'Como funciona' }).click(); // o guia próprio da recepção, aberto
      await expect(p.getByText('Na recepção ela é obrigatória: o painel só abre depois de ativá-la.')).toBeVisible();
    } },
    { page: rec, url: '/painel/ajuda', pronta: h1('Manual do NutriDeby') },
    { page: rec, url: '/conta/outro-papel?esperado=paciente', pronta: async (p) => {
      await h1('Conectado com outra conta')(p);
      await sair44(p);
    } },
    { page: rec, url: '/conta/outro-papel?esperado=admin', pronta: h1('Conectado com outra conta') },
    { page: desativada, url: '/conta/acesso-desativado', pronta: async (p) => {
      await h1('Acesso desativado')(p);
      await expect(p.getByText('Seu acesso a este consultório foi desativado. Fale com a nutricionista.')).toBeVisible();
      await sair44(p);
    } },
    { page: semTermo, url: '/conta/acesso-desativado', pronta: async (p) => {
      await h1('Aceite o termo para continuar')(p);
      await expect(p.getByRole('heading', { level: 2, name: 'Termo de confidencialidade da equipe' })).toBeVisible();
      await expect(p.getByLabel('Li e aceito o Termo de confidencialidade da equipe')).toBeVisible();
      const aceitar = await p.getByRole('button', { name: 'Aceitar e continuar' }).boundingBox();
      expect(aceitar?.height ?? 0, 'o "Aceitar e continuar" com 44 px').toBeGreaterThanOrEqual(44);
      await sair44(p);
    } },
  ];
  const falhas: string[] = [];
  try {
    for (const [modo, escuro] of [['claro', false], ['escuro', true]] as const) {
      // a recepção ativa muda o tema da conta pelo botão do cabeçalho do painel; as sem acesso seguem o aparelho
      await rec.goto('/painel');
      await temaPeloCabecalho(rec, escuro);
      for (const p of [desativada, semTermo]) await p.emulateMedia({ colorScheme: escuro ? 'dark' : 'light' });
      for (const [largura, altura] of [[1280, 720], [360, 800]] as const) {
        for (const t of estados) {
          await t.page.setViewportSize({ width: largura, height: altura });
          await t.page.goto(t.url);
          await t.pronta(t.page);
          await t.page.waitForLoadState('networkidle');
          for (const v of await violacoes(t.page, undefined, { ignorarForaDaTela: largura < 1280 })) falhas.push(`${modo} ${largura} px ${t.url} — ${v}`);
          if (largura === 360 && !(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${modo} 360 px ${t.url} — rola na horizontal`);
        }
      }
      for (const p of [rec, desativada, semTermo]) await p.setViewportSize({ width: 1280, height: 720 });
    }
  } finally {
    await rec.setViewportSize({ width: 1280, height: 720 });
    await rec.goto('/painel');
    await temaPeloCabecalho(rec, false);
    for (const p of [rec, desativada, semTermo]) await p.context().close();
  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 23 (T8, US-409, RNF-401): num consultório próprio da semente (`e2e-pedidos-axe`: a chave ligada, o pedido da
 * paciente "Pia Pedido Semente" daqui a 10 dias e a pessoa nova "Nina Nova Semente" aguardando; só leitura — as recusas são
 * abertas e fechadas com Esc, nunca confirmadas), nos três modos, a 1280 e a 360 px: o Início com o cartão "Solicitações
 * (2)", a fila (também com `?erro=ocupado` e `?ok=mudou` na região de status), a tela da consulta com o pedido (ações e o
 * aviso do TCLE quando houver) e as duas recusas abertas — a da paciente com "Motivo (só você vê)" e a da pessoa nova sem
 * o campo. IP: 10.9.23.20 (bloco do Plano 23, AG-D56).
 */
test('Plano 23: Início com "Solicitações (2)", a fila (com as voltas), a consulta com o pedido e as recusas abertas, nos três modos, 1280 e 360 px', async ({ browser }) => {
  test.setTimeout(300_000);
  const AXE = { email: 'pedidos-axe-e2e@nutridebby.test', senha: 'Nutri2026segura' }; // copiada da semente
  const pagina = await entrarComo(browser, AXE.email, AXE.senha, '10.9.23.20');
  await expect(pagina).toHaveURL(/\/painel$/);
  // a tela da consulta do pedido da paciente: pela agenda do dia (a semente o põe daqui a 10 dias, às 10:00 de São Paulo)
  const hojeSP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const dia10 = new Date(Date.parse(`${hojeSP}T12:00:00Z`) + 10 * 86_400_000).toISOString().slice(0, 10);
  await pagina.goto(`/painel/agenda?visao=dia&data=${dia10}`);
  await pagina.getByTestId('agenda-grade').getByRole('link', { name: /Pia Pedido Semente/ }).click();
  await expect(pagina).toHaveURL(/\/painel\/agenda\/consultas\/[0-9a-f-]{36}$/);
  const consulta = new URL(pagina.url()).pathname;
  const telas = [
    '/painel',
    '/painel/agenda/solicitacoes',
    '/painel/agenda/solicitacoes?erro=ocupado&envio=1',
    '/painel/agenda/solicitacoes?ok=mudou&envio=2',
    consulta,
  ];
  const falhas: string[] = [];
  try {
    for (const [modo, tema, aparelho] of [
      ['claro', 'Claro', 'light'],
      ['escuro', 'Escuro', 'light'],
      ['igual ao aparelho (aparelho escuro)', 'Igual ao aparelho', 'dark'],
    ] as const) {
      await escolherTema(pagina, tema);
      await pagina.emulateMedia({ colorScheme: aparelho });
      for (const [largura, altura] of [[1280, 720], [360, 780]] as const) {
        await pagina.setViewportSize({ width: largura, height: altura });
        for (const url of telas) {
          await pagina.goto(url);
          await pagina.waitForLoadState('networkidle');
          if (url === '/painel') await expect(pagina.getByRole('heading', { name: 'Solicitações (2)' })).toBeVisible();
          if (url === consulta) await expect(pagina.getByRole('button', { name: 'Aceitar o pedido de Pia Pedido Semente' })).toBeVisible();
          for (const v of await violacoes(pagina, undefined, { ignorarForaDaTela: largura === 360 })) falhas.push(`${modo} ${largura} px ${url} — ${v}`);
          if (largura === 360 && !(await pagina.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${modo} 360 px ${url} — rola na horizontal`);
        }
        // as duas recusas abertas, na fila (a paciente: foco no motivo; a pessoa nova, sem motivo: foco em "Cancelar")
        await pagina.goto('/painel/agenda/solicitacoes');
        await expect(pagina.getByRole('article')).toHaveCount(2);
        for (const [nome, foco] of [['Pia Pedido Semente', 'motivo'], ['Nina Nova Semente', 'cancelar']] as const) {
          const recusar = pagina.getByRole('button', { name: `Recusar o pedido de ${nome}` });
          await recusar.click();
          const dialogo = pagina.getByRole('dialog', { name: `Recusar o pedido de ${nome}?` });
          if (foco === 'motivo') await expect(dialogo.getByLabel('Motivo (só você vê)')).toBeFocused();
          else {
            await expect(dialogo.getByLabel('Motivo (só você vê)')).toHaveCount(0);
            await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toBeFocused();
          }
          for (const v of await violacoes(pagina)) falhas.push(`${modo} ${largura} px recusa aberta (${nome}) — ${v}`);
          await pagina.keyboard.press('Escape');
          await expect(dialogo).toBeHidden();
          await expect(recusar).toBeFocused(); // o foco volta ao "Recusar"
        }
      }
    }
  } finally {
    await pagina.setViewportSize({ width: 1280, height: 720 });
    await pagina.emulateMedia({ colorScheme: 'light' });
    await escolherTema(pagina, 'Igual ao aparelho');
    await pagina.context().close();
  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 23 (T10, US-412 a US-414, RNF-401): "Aniversariantes de {mês}" num consultório próprio da semente
 * (`e2e-aniversario-axe`, só leitura: a prévia e o registro da autorização são abertos e fechados com Esc, nunca
 * confirmados) — a lista com as situações (Já enviada, Pode receber com "Abrir no WhatsApp", Menor de idade com o botão
 * desabilitado, Sem autorização), a prévia do envio aberta e o diálogo "Como o paciente autorizou?", nos três modos, a 1280
 * e a 360 px. A prévia precisa de um "Pode receber" (o "Caio Prévia Semente" faz aniversário no último dia do mês): no
 * último dia, depois das 21h, não há — essa parte fica para a próxima execução. IP: 10.9.23.33 (bloco do Plano 23, AG-D56).
 */
test('Plano 23: Aniversariantes com a prévia aberta e o registro da autorização, nos três modos, 1280 e 360 px', async ({ browser }) => {
  test.setTimeout(240_000);
  const AXE = { email: 'aniversario-axe-e2e@nutridebby.test', senha: 'Nutri2026segura' }; // copiada da semente
  const pagina = await entrarComo(browser, AXE.email, AXE.senha, '10.9.23.33');
  await expect(pagina).toHaveURL(/\/painel$/);
  const falhas: string[] = [];
  try {
    for (const [modo, tema, aparelho] of [
      ['claro', 'Claro', 'light'],
      ['escuro', 'Escuro', 'light'],
      ['igual ao aparelho (aparelho escuro)', 'Igual ao aparelho', 'dark'],
    ] as const) {
      await escolherTema(pagina, tema);
      await pagina.emulateMedia({ colorScheme: aparelho });
      for (const [largura, altura] of [[1280, 720], [360, 780]] as const) {
        await pagina.setViewportSize({ width: largura, height: altura });
        for (const url of ['/painel', '/painel/agenda/aniversariantes', '/painel/agenda/aniversariantes?ok=agendadas&n=2&envio=1']) {
          await pagina.goto(url);
          await pagina.waitForLoadState('networkidle');
          if (url === '/painel') await expect(pagina.getByRole('heading', { name: /^Aniversariantes de hoje \(\d+\)$/ })).toBeVisible();
          else await expect(pagina.getByRole('row', { name: /Duda Menor Semente/ }).getByText('Menor de idade').first()).toBeVisible();
          for (const v of await violacoes(pagina, undefined, { ignorarForaDaTela: largura === 360 })) falhas.push(`${modo} ${largura} px ${url} — ${v}`);
          if (largura === 360 && !(await pagina.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${modo} 360 px ${url} — rola na horizontal`);
        }
        await pagina.goto('/painel/agenda/aniversariantes');
        await pagina.waitForLoadState('networkidle');
        // a prévia aberta (só com algum "Pode receber"); Esc fecha e o foco volta a "Enviar mensagem"
        if (await pagina.getByRole('button', { name: 'Selecionar todos' }).isEnabled()) {
          await pagina.getByRole('button', { name: 'Selecionar todos' }).click();
          await pagina.getByRole('button', { name: 'Enviar mensagem' }).click();
          const previa = pagina.getByRole('dialog', { name: 'Enviar mensagem' });
          await expect(previa.getByText('Texto padrão do NutriDeby, enviado em seu nome')).toBeVisible();
          await expect(previa.getByRole('button', { name: 'Enviar mensagem' })).toBeFocused();
          for (const v of await violacoes(pagina)) falhas.push(`${modo} ${largura} px prévia aberta — ${v}`);
          await pagina.keyboard.press('Escape');
          await expect(previa).toBeHidden();
          await expect(pagina.getByRole('button', { name: 'Enviar mensagem' })).toBeFocused();
        }
        // "Registrar autorização" aberto (a forma em rádios, a confirmação obrigatória); Esc fecha sem gravar
        const registrar = pagina.getByRole('button', { name: 'Registrar autorização de Eva Sem Autorização Semente' });
        await registrar.click();
        const dialogo = pagina.getByRole('dialog', { name: 'Registrar autorização de Eva Sem Autorização Semente' });
        await expect(dialogo.getByRole('group', { name: 'Como o paciente autorizou?' })).toBeVisible();
        await expect(dialogo.getByRole('radio', { name: 'Por escrito' })).toBeFocused();
        for (const v of await violacoes(pagina)) falhas.push(`${modo} ${largura} px registrar autorização aberto — ${v}`);
        await pagina.keyboard.press('Escape');
        await expect(dialogo).toBeHidden();
        await expect(registrar).toBeFocused();
      }
    }
  } finally {
    await pagina.setViewportSize({ width: 1280, height: 720 });
    await pagina.emulateMedia({ colorScheme: 'light' });
    await escolherTema(pagina, 'Igual ao aparelho');
    await pagina.context().close();
  }
  expect(falhas).toEqual([]);
});

// Plano 27 (T6, RNF-520, RN-531): o envio respondido (respostas e "Copiar para uma anamnese"), a anamnese copiada (a faixa
// "Veio do questionário…") e a anamnese salva com a nota SIC, a 1280 e 360 px, claro e escuro. Paciente nova (QP-D61); o
// questionário é respondido pelo link sem login (IP 10.9.127.30). As duas telas da ficha (Questionários e o envio) já
// passam pelo laço de ROTAS_DO_PAINEL, com o envio aguardando.
test('Plano 27: o envio respondido, a anamnese copiada do questionário e a nota SIC, a 1280 e 360 px, claro e escuro', async ({ browser }) => {
  test.setTimeout(240_000);
  const sufixo = Date.now().toString(36);
  const email = `questionario-axe-${sufixo}@nutridebby.test`;
  const prontuario = await criarPacientePeloFormulario(nutri, { nome: `Querência Axe ${sufixo}`, email });
  const antes = new Date();
  const envioId = await enviarPelaFicha(nutri, prontuario);
  const anonimo = await (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '10.9.127.30' } })).newPage();
  await anonimo.goto(await linkDoEmail(email, antes));
  await responderPadrao(anonimo, 'Emagrecer com saúde');
  await enviarRespostas(anonimo);
  await anonimo.context().close();
  // a faixa da cópia é conferida antes de salvar: depois, `nova?questionario=` mostra "Copiado para a anamnese de …"
  const envio = `${prontuario}/anamnese/questionarios/${envioId}`;
  const copia = `${prontuario}/anamnese/nova?questionario=${envioId}`;
  const falhas: string[] = [];
  const conferir = async (telas: { url: string; pronta: () => Promise<void> }[]) => {
    for (const [largura, altura] of [[1280, 720], [360, 800]] as const) {
      await nutri.setViewportSize({ width: largura, height: altura });
      for (const tema of ['Claro', 'Escuro'] as const) {
        await escolherTema(nutri, tema);
        for (const t of telas) {
          await nutri.goto(t.url);
          await t.pronta();
          await nutri.waitForLoadState('networkidle');
          for (const v of await violacoes(nutri, undefined, { ignorarForaDaTela: largura < 1280 })) falhas.push(`${largura} px ${tema} ${t.url} — ${v}`);
        }
      }
    }
  };
  try {
    await conferir([
      { url: envio, pronta: () => expect(nutri.getByRole('link', { name: 'Copiar para uma anamnese' })).toBeVisible() },
      { url: copia, pronta: () => expect(nutri.getByText(/^Veio do questionário de /)).toBeVisible() },
    ]);
    await nutri.setViewportSize({ width: 1280, height: 720 });
    await nutri.goto(copia);
    await nutri.getByRole('button', { name: 'Salvar anamnese' }).click();
    await expect(nutri).toHaveURL(new RegExp(`${prontuario}/anamnese/[0-9a-f-]{36}$`));
    const anamnese = new URL(nutri.url()).pathname;
    await conferir([
      { url: anamnese, pronta: () => expect(nutri.getByText(/^Contém respostas do questionário respondido pelo paciente em /)).toBeVisible() },
      { url: envio, pronta: () => expect(nutri.getByRole('link', { name: /^Copiado para a anamnese de / })).toBeVisible() },
    ]);
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 720 });
    await escolherTema(nutri, 'Igual ao aparelho');
  }
  expect(falhas).toEqual([]);
});

// Plano 27 (T7a, RNF-520): a biblioteca de metas — a lista, o editor novo (também com os erros da US-527) e o de edição —, a
// 1280 e 360 px, claro e escuro, sem rolagem lateral a 360 px. O laço de ROTAS_DO_PAINEL já passa pelas três a 1280 px.
test('Plano 27: Modelos de metas (lista, novo modelo com e sem erro, edição), a 1280 e 360 px, claro e escuro', async () => {
  const telas = [
    { url: '/painel/metas', pronta: () => expect(nutri.getByRole('heading', { level: 1, name: 'Modelos de metas' })).toBeVisible() },
    { url: '/painel/metas/novo', pronta: () => expect(nutri.getByRole('button', { name: 'Salvar modelo' })).toBeVisible() },
    {
      url: '/painel/metas/novo',
      pronta: async () => {
        await nutri.getByRole('button', { name: 'Salvar modelo' }).click();
        await expect(nutri.getByText('Escreva a meta (de 3 a 80 caracteres)')).toBeVisible();
        await expect(nutri.getByText('Escolha a categoria', { exact: true }).last()).toBeVisible();
      },
    },
    { url: `/painel/metas/${ids.modeloMeta}`, pronta: () => expect(nutri.getByRole('heading', { level: 1, name: 'Editar modelo' })).toBeVisible() },
  ];
  const falhas: string[] = [];
  try {
    for (const [largura, altura] of [[1280, 720], [360, 800]] as const) {
      await nutri.setViewportSize({ width: largura, height: altura });
      for (const tema of ['Claro', 'Escuro'] as const) {
        await escolherTema(nutri, tema);
        for (const t of telas) {
          await nutri.goto(t.url);
          await t.pronta();
          await nutri.waitForLoadState('networkidle');
          for (const v of await violacoes(nutri)) falhas.push(`${largura} px ${tema} ${t.url} — ${v}`);
          if (largura === 360 && !(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${tema} 360 px ${t.url} — rola na horizontal`);
        }
      }
    }
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 720 });
    await escolherTema(nutri, 'Igual ao aparelho');
  }
  expect(falhas).toEqual([]);
});

// Plano 27 (T7b, RNF-520): a aba Plano alimentar com a seção Metas (os cartões, a faixa dos 7 dias e o "Nova meta" aberto, com
// e sem os erros da US-528) e o registro da meta (30 dias, "Editar" e "Encerrar" aberto), a 1280 e 360 px, claro e escuro, sem
// rolagem lateral a 360 px. O laço de ROTAS_DO_PAINEL já passa pelo registro a 1280 px.
test('Plano 27: a seção Metas (Nova meta aberto, com e sem erro) e o registro da meta, a 1280 e 360 px, claro e escuro', async () => {
  const aba = `/painel/pacientes/${ids.paciente}/plano-alimentar`;
  const telas = [
    {
      url: `${aba}#nova-meta`,
      pronta: async () => {
        await expect(nutri.getByRole('heading', { level: 2, name: 'Metas', exact: true })).toBeVisible();
        await expect(nutri.getByRole('button', { name: 'Adicionar meta' })).toBeVisible();
      },
    },
    {
      url: `${aba}#nova-meta`,
      pronta: async () => {
        await nutri.getByLabel('Começa em').fill('');
        await nutri.getByRole('button', { name: 'Adicionar meta' }).click();
        await expect(nutri.getByText('Escreva a meta (de 3 a 80 caracteres)')).toBeVisible();
        await expect(nutri.getByText(/^Escolha uma data de hoje até \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
      },
    },
    {
      url: `${aba}/metas/${ids.metaPaciente}`,
      pronta: async () => {
        await expect(nutri.getByRole('heading', { level: 3, name: 'Últimos 30 dias' })).toBeVisible();
        await nutri.getByText('Encerrar', { exact: true }).click();
        await expect(nutri.getByRole('button', { name: 'Encerrada sem alcançar' })).toBeVisible();
      },
    },
  ];
  const falhas: string[] = [];
  try {
    for (const [largura, altura] of [[1280, 720], [360, 800]] as const) {
      await nutri.setViewportSize({ width: largura, height: altura });
      for (const tema of ['Claro', 'Escuro'] as const) {
        await escolherTema(nutri, tema);
        for (const t of telas) {
          await nutri.goto(t.url);
          await t.pronta();
          await nutri.waitForLoadState('networkidle');
          // a 360 px a faixa de abas da ficha rola na horizontal: o que não cabe inteiro na tela sai do "incomplete", como nas
          // outras telas da ficha do Plano 18 (`ignorarForaDaTela`); o que aparece inteiro continua conferido, e a 1280 px nada sai
          for (const v of await violacoes(nutri, undefined, { ignorarForaDaTela: largura < 1280 })) falhas.push(`${largura} px ${tema} ${t.url} — ${v}`);
          if (largura === 360 && !(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${tema} 360 px ${t.url} — rola na horizontal`);
        }
      }
    }
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 720 });
    await escolherTema(nutri, 'Igual ao aparelho');
  }
  expect(falhas).toEqual([]);
});

// Plano 27 (T8d, decisão #165, cenário "Limite" da US-528, RNF-520): com 8 metas vigentes, "Nova meta" aberto mostra "Adicionar
// meta" à vista e indisponível (aria-disabled: o foco fica nele, nada é enviado) com o motivo ao lado, a 1280 e 360 px, claro e
// escuro, sem rolagem lateral a 360 px. Paciente nova (QP-D61): o limite quebraria o paciente das outras telas.
test('Plano 27: "Adicionar meta" indisponível com 8 metas vigentes, a 1280 e 360 px, claro e escuro', async () => {
  test.setTimeout(240_000);
  const sufixo = Date.now().toString(36);
  const prontuario = await criarPacientePeloFormulario(nutri, { nome: `Limite Metas Axe ${sufixo}`, email: `limite-metas-axe-${sufixo}@nutridebby.test` });
  for (let i = 1; i <= 8; i++) await darMetaPeloPainel(nutri, prontuario, `Meta ${i} do limite`);
  const url = `${prontuario}/plano-alimentar#nova-meta`;
  const botao = nutri.getByRole('button', { name: 'Adicionar meta' });
  const falhas: string[] = [];
  try {
    for (const [largura, altura] of [[1280, 720], [360, 800]] as const) {
      await nutri.setViewportSize({ width: largura, height: altura });
      for (const tema of ['Claro', 'Escuro'] as const) {
        await escolherTema(nutri, tema);
        await nutri.goto(url);
        await expect(nutri.locator('#nova-meta')).toBeFocused();
        await expect(botao).toBeVisible();
        await expect(botao).toHaveAttribute('aria-disabled', 'true');
        await expect(botao).toHaveAccessibleDescription('Limite de 8 metas ativas. Encerre uma para incluir outra.');
        await expect(nutri.locator('#nova-meta-titulo')).toHaveCount(0); // sem o formulário
        // o clique não envia nada e o foco fica no botão (com `disabled`, cairia no <body>). `force`: o Playwright trata
        // `aria-disabled="true"` como desabilitado e o `click()` comum esperaria até o tempo-limite sem clicar
        await botao.click({ force: true });
        await expect(botao).toBeFocused();
        await expect(nutri.getByRole('status').filter({ hasText: 'Meta adicionada.' })).toHaveCount(0);
        await nutri.waitForLoadState('networkidle');
        // a 360 px a faixa de abas da ficha rola na horizontal (`ignorarForaDaTela`, como o caso da seção Metas acima)
        for (const v of await violacoes(nutri, undefined, { ignorarForaDaTela: largura < 1280 })) falhas.push(`${largura} px ${tema} ${url} — ${v}`);
        if (largura === 360 && !(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${tema} 360 px ${url} — rola na horizontal`);
      }
    }
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 720 });
    await escolherTema(nutri, 'Igual ao aparelho');
  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 29 (RNF-605, TN-D51; T7): os estados de "Formulários para imprimir" fora de ROTAS_DO_PAINEL (lá a tela aparece só com
 * as linhas em "Gerar PDF") — `falhou` (o modelo "Retorno": "Não foi possível gerar o PDF." e "Tentar de novo"), `sem_cota`
 * ("Primeira consulta": o texto da cota), `pendente` (a folha de avaliação física, sem job: "Gerando o PDF…"), a demora (o
 * relógio da página adiantado 61 s — as 20 consultas de 3 s — numa aba com o relógio instalado: o texto da demora e
 * "Atualizar") e o `?modelo=` fora da lista (o texto "indisponível" na região que recebe o foco) — nos três modos, a 1280 e
 * a 360 px (a 360 px, sem rolagem lateral). Conta própria `E2E_FORMULARIOS_AXE` (consultório NOVO a cada `pnpm e2e:seed`,
 * com os três pedidos semeados; credencial copiada: importar o seed roda o seed), no IP 10.9.29.121 (bloco 10.9.29.120–.129
 * do Plano 29, TN-D60).
 */
test('Plano 29: Formulários para imprimir — pendente, falhou, sem cota, a demora e o indisponível, nos três modos, 1280 e 360 px', async ({ browser }) => {
  test.setTimeout(300_000);
  const FORMULARIOS_AXE = { email: 'formularios-axe-e2e@nutridebby.test', senha: 'Nutri2026segura' };
  const TELA = '/painel/configuracoes/formularios';
  const fa = await entrarComo(browser, FORMULARIOS_AXE.email, FORMULARIOS_AXE.senha, '10.9.29.121');
  await expect(fa).toHaveURL(/\/painel$/, { timeout: ESPERA_DO_SERVIDOR });
  // o "Gerando o PDF…" da folha de avaliação física é um `pendente` sem job que a semente criou no começo da execução; o worker
  // real o leva a `falhou` depois de 30 min (RN-623, a cada 15 min), e este teste roda perto do fim de uma execução de ≈ 1 h:
  // sem refazer o pedido aqui (pedido_em de agora), a tela já mostra "Não foi possível gerar o PDF." (e a nova tentativa, também)
  await refazerFolhaDeAvaliacaoFisicaPendente(FORMULARIOS_AXE.email);
  // a aba da demora: o relógio instalado antes de qualquer navegação (vale para as próximas)
  const comRelogio = await fa.context().newPage();
  await comRelogio.clock.install();
  const situacao = (p: Page, linha: string) => p.locator('li', { hasText: linha }).getByRole('status');
  type Estado = { page: Page; url: string; pronta: (p: Page) => Promise<void> };
  const estados: Estado[] = [
    {
      page: fa,
      url: TELA,
      pronta: async (p) => {
        await expect(situacao(p, 'Anamnese — Retorno')).toHaveText('Não foi possível gerar o PDF.');
        await expect(p.getByRole('button', { name: 'Tentar de novo: Anamnese — Retorno' })).toBeVisible();
        await expect(situacao(p, 'Anamnese — Primeira consulta')).toHaveText('Espaço de armazenamento esgotado. Fale com o suporte.');
        await expect(p.getByRole('button', { name: 'Tentar de novo: Anamnese — Primeira consulta' })).toBeVisible();
        await expect(p.locator('#avaliacao-fisica').getByRole('status')).toHaveText('Gerando o PDF…');
        await expect(p.getByRole('button', { name: 'Gerar PDF: Anamnese — Anamnese geral' })).toBeVisible();
      },
    },
    {
      page: comRelogio,
      url: TELA,
      pronta: async (p) => {
        await expect(p.locator('#avaliacao-fisica').getByRole('status')).toHaveText('Gerando o PDF…');
        await p.clock.runFor(61_000);
        await expect(p.locator('#avaliacao-fisica').getByRole('status')).toContainText('Está demorando mais que o normal. Atualize a página em alguns minutos.');
        await expect(p.getByRole('button', { name: 'Atualizar: Folha de avaliação física' })).toBeVisible();
      },
    },
    {
      page: fa,
      url: `${TELA}?modelo=00000000-0000-4000-8000-000000000000`,
      pronta: (p) =>
        expect(p.getByRole('status').filter({ hasText: 'Este modelo não está disponível para impressão (arquivado ou sugestão da IA ainda não aprovada).' })).toBeFocused(),
    },
  ];
  const falhas: string[] = [];
  try {
    for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
      await escolherTema(fa, tema);
      for (const p of [fa, comRelogio]) await p.emulateMedia({ colorScheme: aparelho });
      for (const largura of [1280, 360]) {
        for (const t of estados) {
          await t.page.setViewportSize({ width: largura, height: largura === 360 ? 780 : 720 });
          await t.page.goto(t.url);
          await t.pronta(t.page);
          if (t.page !== comRelogio) await t.page.waitForLoadState('networkidle'); // a aba da demora já esperou o texto (as consultas seguem nela)
          for (const v of await violacoes(t.page, undefined, { ignorarForaDaTela: largura < 1280 })) falhas.push(`${tema} ${largura} px ${t.url}${t.page === comRelogio ? ' (demora)' : ''} — ${v}`);
          if (largura === 360 && !(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) {
            falhas.push(`${tema} 360 px ${t.url} — rola na horizontal`);
          }
        }
      }
    }
  } finally {
    for (const p of [fa, comRelogio]) {
      await p.setViewportSize({ width: 1280, height: 720 });
      await p.emulateMedia({ colorScheme: 'light' });
    }
    await escolherTema(fa, 'Igual ao aparelho');
    await fa.context().close();
  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 29 (T10b, RNF-605, TN-D51): os estados do Google Agenda que o laço de ROTAS_DO_PAINEL não alcança (o laço abre a tela
 * "não conectada"): `ativa` com a caixa do nome marcada e a confirmação visível, `reconectar` e `desconectando`, nos três
 * modos e a 1280 e 360 px, contra o Google falso (e2e/google-falso.ts). Conta própria `E2E_GOOGLE_AXE` (consultório NOVO a cada
 * `pnpm e2e:seed`); IP 10.9.29.131 (bloco 10.9.29.130–.149 do Google, TN-D60). Os estados são preparados uma vez e, em cada um,
 * os temas e as larguras se alternam (a conexão não volta atrás sozinha). Credencial copiada (importar o seed roda o seed).
 */
test('Plano 29: Google Agenda — ativa com a confirmação do nome, reconectar e desconectando, nos três modos, 1280 e 360 px', async ({ browser }) => {
  test.setTimeout(480_000);
  const GOOGLE_AXE = { email: 'google-axe-e2e@nutridebby.test', senha: 'Nutri2026segura' };
  const FALSO = `http://127.0.0.1:${process.env.GOOGLE_FALSO_PORTA ?? '4599'}`;
  const tela = '/painel/configuracoes/google-agenda';
  const ax = await entrarComo(browser, GOOGLE_AXE.email, GOOGLE_AXE.senha, '10.9.29.131');
  await expect(ax).toHaveURL(/\/painel$/);
  await fetch(`${FALSO}/teste/reiniciar`);
  type Estado = { nome: string; preparar: () => Promise<void>; pronta: () => Promise<void> };
  const estados: Estado[] = [
    {
      nome: 'ativa, com a confirmação do nome visível',
      preparar: async () => {
        await ax.goto(tela);
        await ax.getByRole('link', { name: 'Conectar com o Google' }).click();
        await expect(ax.getByRole('status').filter({ hasText: 'Google Agenda conectado.' })).toBeVisible();
      },
      pronta: async () => {
        await ax.goto(tela);
        await ax.getByLabel('Mostrar o primeiro nome do paciente no Google Agenda').check();
        await expect(ax.getByLabel('Entendi e quero mostrar o primeiro nome')).toBeVisible();
        // o erro da confirmação junto da caixa, com o foco nela (o estado aberto mais denso)
        await ax.getByRole('button', { name: 'Salvar' }).click();
        await expect(ax.getByRole('alert').filter({ hasText: 'Marque a confirmação para mostrar o nome.' })).toBeVisible();
      },
    },
    {
      nome: 'precisa reconectar',
      preparar: async () => {
        await fetch(`${FALSO}/teste/revogar`);
        // a varredura só renova o token quando há o que enviar: um bloqueio novo na agenda dá o que enviar e revela a recusa
        const dia = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
        await ax.goto('/painel/agenda/horarios');
        await ax.getByLabel('Data inicial').fill(dia);
        await ax.getByLabel('Data final').fill(dia);
        await ax.getByLabel('Motivo (opcional)').fill('Bloqueio do axe do Google');
        await ax.getByRole('button', { name: 'Adicionar bloqueio' }).click();
        await expect(ax.getByText(/Bloqueio do axe do Google/)).toBeVisible();
        await ax.goto(tela);
        await ax.getByRole('button', { name: 'Enviar agora' }).click();
        await expect(async () => {
          await ax.goto(tela);
          await expect(ax.getByText('Precisa reconectar', { exact: true })).toBeVisible();
        }).toPass({ timeout: 40_000 });
      },
      pronta: async () => {
        await ax.goto(tela);
        await expect(ax.getByRole('link', { name: 'Conectar de novo' })).toBeVisible();
      },
    },
    {
      nome: 'desconectando',
      preparar: async () => {
        // o falso segura o DELETE da agenda: a conexão fica "desconectando" enquanto os temas se alternam
        await fetch(`${FALSO}/teste/atraso?ms=120000`);
        await ax.goto(tela);
        await ax.getByRole('link', { name: 'Conectar de novo' }).click();
        await expect(ax.getByRole('status').filter({ hasText: 'Google Agenda conectado.' })).toBeVisible();
        ax.once('dialog', (d) => void d.accept());
        await ax.getByRole('button', { name: 'Desconectar' }).click();
      },
      pronta: async () => {
        await ax.goto(tela);
        await expect(ax.getByText(/Desconectando… A agenda some do Google em alguns minutos/)).toBeVisible();
        await expect(ax.getByRole('button', { name: 'Desconectar' })).toHaveCount(0);
        await expect(ax.getByRole('button', { name: 'Enviar agora' })).toHaveCount(0);
      },
    },
  ];
  const falhas: string[] = [];
  try {
    for (const estado of estados) {
      await estado.preparar();
      for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
        await escolherTema(ax, tema);
        await ax.emulateMedia({ colorScheme: aparelho });
        for (const largura of [1280, 360]) {
          await ax.setViewportSize({ width: largura, height: largura === 360 ? 780 : 720 });
          await estado.pronta();
          await ax.waitForLoadState('networkidle');
          for (const v of await violacoes(ax, undefined, { ignorarForaDaTela: largura < 1280 })) falhas.push(`${tema} ${largura} px ${estado.nome} — ${v}`);
          if (largura === 360 && !(await ax.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${tema} 360 px ${estado.nome} — rola na horizontal`);
        }
      }
    }
  } finally {
    await ax.setViewportSize({ width: 1280, height: 720 });
    await ax.emulateMedia({ colorScheme: 'light' });
    await escolherTema(ax, 'Igual ao aparelho');
    await fetch(`${FALSO}/teste/atraso?ms=0`);
    await ax.context().close();
  }
  expect(falhas).toEqual([]);
});

/**
 * Plano 21B (PR 4, T9 do PR 2 deixou de fora): os estados do painel "Ler o relatório da balança com IA" (`leitura-bia.tsx`),
 * agora que a função está ligada — o aviso do paciente com a autorização 1.1, o aviso do aditivo (o consultório da nutri-e2e
 * ainda no 1.2), o envio com a prévia do arquivo escolhido e os valores lidos para conferir — nos modos claro, escuro e "igual
 * ao aparelho" escuro, a 1280 e a 360 px (a 360 px, sem rolagem lateral). Conta e paciente PRÓPRIOS (`E2E_BIA_*_AXE` do seed
 * do 21B, no consultório da leitura-bia.spec, que roda ao mesmo tempo: um relatório pendente por paciente, tema por conta).
 * IP 10.9.212.20 (bloco 10.9.212.x do 21B). O provedor é o sandbox (nenhuma chamada real); só arquivo sintético.
 */
const BIA_AXE = { email: 'bia-nutri-axe-e2e@nutridebby.test', senha: 'Nutri2026segura' };
test('Plano 21B: o painel de leitura do relatório da balança (aviso, envio com prévia e valores lidos), claro e escuro, 1280 e 360 px', async ({ browser }) => {
  test.setTimeout(420_000);
  const ax = await entrarComo(browser, BIA_AXE.email, BIA_AXE.senha, '10.9.212.20', { viewport: { width: 1280, height: 720 } });
  await expect(ax).toHaveURL(/\/painel$/, { timeout: ESPERA_DO_SERVIDOR });
  const urls: Record<string, string> = {};
  async function abrir(page: Page, nome: string, chave: string) {
    if (urls[chave]) await page.goto(urls[chave]);
    else {
      await page.goto('/painel/pacientes');
      await page.getByRole('link', { name: nome, exact: true }).first().click();
      await page.getByRole('link', { name: 'Antropometria', exact: true }).first().click(); // a aba da ficha (abas.tsx)
      await expect(page).toHaveURL(/\/antropometria$/);
      urls[chave] = page.url();
    }
    await expect(page.getByRole('heading', { name: 'Nova avaliação' })).toBeVisible();
    await page.getByRole('heading', { name: 'Composição corporal' }).click();
    await page.getByRole('radio', { name: 'Bioimpedância', exact: true }).check();
    await expect(page.getByRole('heading', { name: 'Ler o relatório da balança com IA' })).toBeVisible();
  }
  const relatorio = await sharp({ create: { width: 600, height: 800, channels: 3, background: '#e8eef4' } }).png().toBuffer();
  const escolher = async (page: Page) => {
    await page.getByLabel('Relatório da balança', { exact: true }).setInputFiles({ name: 'relatorio.png', mimeType: 'image/png', buffer: relatorio });
    await expect(page.getByAltText('Prévia do arquivo escolhido')).toBeVisible();
  };
  type Estado = { nome: string; page: Page; preparar?: () => Promise<void>; pronta: () => Promise<void> };
  const estados: Estado[] = [
    {
      nome: 'aviso: o paciente autorizou a 1.1 (sem o uso novo)',
      page: ax,
      pronta: async () => {
        await abrir(ax, 'Paciente Autorização Antiga E2E', 'antigo');
        await expect(ax.getByText(/^Este paciente ainda não autorizou a leitura do relatório da balança pela IA\./)).toBeVisible();
      },
    },
    {
      nome: 'aviso: o consultório ainda no aditivo 1.2 (com o link das Configurações)',
      page: nutri,
      pronta: async () => {
        await nutri.goto(`/painel/pacientes/${ids.paciente}/antropometria`);
        await nutri.getByRole('heading', { name: 'Composição corporal' }).click();
        await nutri.getByRole('radio', { name: 'Bioimpedância', exact: true }).check();
        await expect(nutri.getByRole('heading', { name: 'Ler o relatório da balança com IA' })).toBeVisible();
        await expect(nutri.getByRole('link', { name: 'Abrir Configurações > Inteligência artificial' })).toBeVisible();
      },
    },
    {
      nome: 'envio: o arquivo escolhido, com a prévia e a conferência do paciente',
      page: ax,
      pronta: async () => {
        await abrir(ax, 'Paciente Balança Axe E2E', 'axe');
        await escolher(ax);
        await expect(ax.getByText('Confira se este é o relatório de Paciente Balança Axe E2E.')).toBeVisible();
      },
    },
    {
      nome: 'valores lidos: as sugestões para conferir, com as caixas desmarcadas',
      page: ax,
      preparar: async () => {
        await abrir(ax, 'Paciente Balança Axe E2E', 'axe');
        await escolher(ax);
        await ax.getByRole('button', { name: 'Enviar e ler com IA' }).click();
        await expect(ax.getByText('Leitura concluída. Toque em "Ver valores lidos" para conferir.')).toBeVisible({ timeout: 90_000 });
      },
      pronta: async () => {
        await abrir(ax, 'Paciente Balança Axe E2E', 'axe');
        // a página recarregada mostra o relatório pendente ("Há um relatório importado em …"): "Retomar" e então os valores
        await ax.getByRole('button', { name: 'Retomar' }).click();
        await ax.getByRole('button', { name: 'Ver valores lidos' }).click();
        await expect(ax.getByRole('heading', { name: 'Valores lidos do relatório' })).toBeVisible();
      },
    },
  ];
  const falhas: string[] = [];
  try {
    for (const estado of estados) {
      await estado.preparar?.();
      const page = estado.page;
      for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
        await escolherTema(page, tema);
        await page.emulateMedia({ colorScheme: aparelho });
        for (const largura of [1280, 360]) {
          await page.setViewportSize({ width: largura, height: largura === 360 ? 780 : 720 });
          await estado.pronta();
          await page.waitForLoadState('networkidle');
          for (const v of await violacoes(page, undefined, { ignorarForaDaTela: largura < 1280, refazer: estado.pronta })) falhas.push(`${tema} ${largura} px ${estado.nome} — ${v}`);
          if (largura === 360 && !(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${tema} 360 px ${estado.nome} — rola na horizontal`);
        }
      }
    }
  } finally {
    // o relatório pendente da paciente do axe sai (a leitura-bia.spec não o usa, mas o seed é novo a cada execução e o limite é um por paciente)
    try {
      await ax.setViewportSize({ width: 1280, height: 720 });
      await ax.emulateMedia({ colorScheme: 'light' });
      await nutri.setViewportSize({ width: 1280, height: 720 });
      await nutri.emulateMedia({ colorScheme: 'light' });
      await escolherTema(nutri, 'Igual ao aparelho');
      await abrir(ax, 'Paciente Balança Axe E2E', 'axe');
      ax.once('dialog', (d) => void d.accept());
      await ax.getByRole('button', { name: 'Remover o relatório' }).click({ timeout: 10_000 });
    } catch {
      // sem relatório pendente (o teste falhou antes de enviar): nada a remover
    }
    await escolherTema(ax, 'Igual ao aparelho');
    await ax.context().close();
  }
  expect(falhas).toEqual([]);
});

/**
 * Composição corporal (entrega 1, 14/12/2026): a aba com duas avaliações de bioimpedância (mesma fase e método) — cartões,
 * tabela de diferenças e os gráficos —, nos três modos de tema, a 1280 e 360 px, sem rolagem lateral da página a 360 px.
 * Usa a nutricionista do arquivo (10.9.13.84); a paciente é nova (e2e do avaliacao-fisica.spec faz o mesmo no 10.9.21.x).
 */
test('Composição corporal: cartões, diferença e gráficos com 2 avaliações de bioimpedância, claro e escuro, 1280 e 360 px', async () => {
  test.setTimeout(240_000);
  const sufixo = Date.now().toString(36);
  const prontuario = await criarPacientePeloFormulario(nutri, { nome: `Composição Axe ${sufixo}`, email: `comp-${sufixo}@nutridebby.test`, nascimento: '1988-06-15' });
  const bia = async (data: string, peso: string, gordura: string, kgGorda: string, kgMagra: string) => {
    await nutri.goto(`${prontuario}/antropometria`);
    await nutri.getByLabel('Data da avaliação').fill(data);
    await nutri.getByLabel('Peso (kg)').fill(peso);
    await nutri.getByLabel('Altura (cm)').fill('165');
    await nutri.locator('summary', { hasText: 'Composição corporal' }).click();
    await nutri.getByRole('radio', { name: 'Bioimpedância', exact: true }).check();
    await nutri.getByLabel('% de gordura', { exact: true }).fill(gordura);
    await nutri.getByLabel('Massa gorda (kg)').fill(kgGorda);
    await nutri.getByLabel('Massa magra (kg)').fill(kgMagra);
    await nutri.getByLabel('Equipamento', { exact: true }).fill('InBody 270');
    await nutri.getByRole('button', { name: 'Salvar avaliação' }).click();
    await expect(nutri.getByRole('status').filter({ hasText: /^Avaliação salva\./ })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
  };
  await bia('2026-06-01', '70', '30', '21', '49');
  await bia('2026-09-01', '68', '27,5', '18,7', '49,3');
  const url = `${prontuario}/composicao`;
  const falhas: string[] = [];
  try {
    for (const [tema, aparelho] of [['Claro', 'light'], ['Escuro', 'light'], ['Igual ao aparelho', 'dark']] as const) {
      await escolherTema(nutri, tema);
      await nutri.emulateMedia({ colorScheme: aparelho });
      for (const largura of [1280, 360]) {
        await nutri.setViewportSize({ width: largura, height: largura === 360 ? 780 : 720 });
        const abrir = async () => {
          await nutri.goto(url);
          await expect(nutri.getByRole('heading', { level: 2, name: 'Última avaliação com bioimpedância' })).toBeVisible();
          await expect(nutri.getByRole('table', { name: 'Diferença para a avaliação anterior e para a primeira' })).toBeVisible();
        };
        await abrir();
        await nutri.waitForLoadState('networkidle');
        for (const v of await violacoes(nutri, undefined, { ignorarForaDaTela: largura < 1280, tema, refazer: abrir })) falhas.push(`${tema} ${largura} px — ${v}`);
        if (largura === 360 && !(await nutri.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))) falhas.push(`${tema} 360 px — rola na horizontal`);
      }
    }
  } finally {
    await nutri.setViewportSize({ width: 1280, height: 720 });
    await nutri.emulateMedia({ colorScheme: 'light' });
    await escolherTema(nutri, 'Igual ao aparelho');
  }
  expect(falhas).toEqual([]);
});
