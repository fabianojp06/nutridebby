import { devices, expect, test } from '@playwright/test';
import { violacoesNoPainel } from './documentos';
import { entrarComo } from './helpers';
import { esperarEmail, primeiroLink } from './mailpit';
import { criarPacientePeloFormulario } from './pacientes-form';
import { marcarParaPaciente, pacienteNoPortal } from './portal';
import { ASSUNTO, enviarPelaFicha, enviarRespostas, responderPadrao } from './questionario';

// Plano 27, Tarefa 6 (CS-520, US-521 a US-525, RN-531): o questionário pré-consulta de ponta a ponta — envio pela ficha e pela
// consulta, resposta pelo link do e-mail (sem login) e pelo app (a 360 px), as respostas na ficha e a cópia para uma
// anamnese com a nota SIC. Paciente novo a cada execução (QP-D61). Bloco de IP deste spec (o limite de login e o do link são
// por IP): 10.9.127.1 a 10.9.127.9 (a nutricionista .1, .5, .6 e .7, um por teste; o link sem login .2; as pacientes do app
// .3 e .4);
// o acessibilidade.spec usa .20 e .21 e o acessibilidade-painel.spec .30.
const NUTRI = { email: 'nutri-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const sufixo = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
// um link longo sem espaço, maior que 360 px, numa resposta: a tela do app não pode rolar na horizontal
const LINK_LONGO = 'https://exemplo.com.br/receitas/lanche-integral-com-frutas-vermelhas-e-aveia-em-flocos-finos';
const UUID = '[0-9a-f-]{36}';

test('CS-520: enviar pela ficha → link do e-mail → responder as 12 perguntas sem login → a ficha mostra "Respondido" e as respostas → "Copiar para uma anamnese" com a nota SIC', async ({ browser }) => {
  test.setTimeout(180_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.127.1', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  const s = sufixo();
  const email = `questionario-${s}@nutridebby.test`;
  const prontuario = await criarPacientePeloFormulario(nutri, { nome: `Quésia Questionário ${s}`, email });
  const antes = new Date();
  const envioId = await enviarPelaFicha(nutri, prontuario);
  await expect(nutri.getByText(/^Aguardando resposta · vence em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}$/).first()).toBeVisible();

  // RN-526: o e-mail é neutro (sem o nome do modelo nem as perguntas) e leva o link pessoal
  const aviso = await esperarEmail(email, { assunto: ASSUNTO, depoisDe: antes });
  expect(aviso.texto).toContain('Não encaminhe este e-mail: o link é só seu.');
  expect(aviso.texto).not.toContain('Qual é o principal motivo da consulta?');
  const link = primeiroLink(aviso.texto, '/questionario/');

  // US-524: a página do link, sem login, com o nome do consultório; duas abas abertas antes de enviar (a segunda recebe 409)
  const anonimo = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '10.9.127.2' } });
  const [aba, outraAba] = [await anonimo.newPage(), await anonimo.newPage()];
  for (const p of [aba, outraAba]) {
    await p.goto(link);
    await expect(p).toHaveTitle('Questionário pré-consulta'); // RN-528: nunca o nome do modelo
    await expect(p.getByRole('heading', { level: 1, name: 'Questionário de Consultório E2E' })).toBeVisible();
  }
  // a obrigatória em branco: o resumo no topo, com o foco, e o erro junto do campo (nada vai à rede)
  await expect(aba.getByRole('button', { name: 'Enviar respostas' })).toBeEnabled();
  await aba.getByRole('button', { name: 'Enviar respostas' }).click();
  const resumo = aba.locator('[role="alert"][tabindex="-1"]');
  await expect(resumo).toContainText('Corrija 1 resposta para enviar.');
  await expect(resumo).toBeFocused();
  await expect(aba.getByLabel('Qual é o principal motivo da consulta? (obrigatória)')).toHaveAttribute('aria-invalid', 'true');
  await responderPadrao(aba, 'Emagrecer com saúde');
  await enviarRespostas(aba);
  await expect(aba.getByRole('button', { name: 'Enviar respostas' })).toHaveCount(0);

  // a segunda aba (aberta antes) tenta enviar: o envio já foi respondido — o texto final e o formulário some (sem o botão)
  await outraAba.getByLabel('Qual é o principal motivo da consulta? (obrigatória)').fill('Outra resposta');
  await expect(outraAba.getByRole('button', { name: 'Enviar respostas' })).toBeEnabled();
  await outraAba.getByRole('button', { name: 'Enviar respostas' }).click();
  await expect(outraAba.getByRole('status').filter({ hasText: 'Este questionário já foi respondido.' })).toBeVisible();
  await expect(outraAba.getByRole('button', { name: 'Enviar respostas' })).toHaveCount(0);
  // abrir o link de novo: já respondido, sem as respostas na página (QP-D6)
  await aba.goto(link);
  await expect(aba.getByText('Este questionário já foi respondido.')).toBeVisible();
  await expect(aba.getByText('Emagrecer com saúde')).toHaveCount(0);
  await anonimo.close();

  // a ficha: "Respondido em …" na lista e, no envio, "Respondido pelo paciente em … · pelo link do e-mail" e as respostas
  await nutri.goto(`${prontuario}/anamnese/questionarios`);
  await expect(nutri.getByText(/^Respondido em \d{2}\/\d{2}\/\d{4}$/).first()).toBeVisible();
  await nutri.goto(`${prontuario}/anamnese/questionarios/${envioId}`);
  await expect(nutri.getByText(/^Respondido pelo paciente em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2} · pelo link do e-mail$/)).toBeVisible();
  for (const r of ['Emagrecer com saúde', 'Gastrite', 'Vitamina D', 'Lactose', 'Caminhada, 3 vezes', 'Todos os dias', '6 copos', '7,5 horas', 'Fígado', 'Trabalho à noite.'])
    await expect(nutri.getByText(r, { exact: true }), r).toBeVisible();
  expect(await violacoesNoPainel(nutri), 'tela do envio respondido').toEqual([]);

  // RN-531: copiar abre a anamnese nova com as respostas, a faixa e o nome " (questionário)"; salvar → a nota SIC
  await nutri.getByRole('link', { name: 'Copiar para uma anamnese' }).click();
  await expect(nutri).toHaveURL(new RegExp(`${prontuario}/anamnese/nova\\?questionario=${envioId}$`));
  await expect(nutri.getByRole('heading', { name: 'Questionário pré-consulta (questionário)' })).toBeVisible();
  await expect(nutri.getByText(/^Veio do questionário de \d{2}\/\d{2}\/\d{4}\. Confira e complete antes de salvar\.$/)).toBeVisible();
  const motivo = nutri.getByLabel('Qual é o principal motivo da consulta? (obrigatória)');
  await expect(motivo).toHaveValue('Emagrecer com saúde');
  expect(await violacoesNoPainel(nutri), 'anamnese copiada (faixa)').toEqual([]);
  await motivo.fill('Emagrecer com saúde; confirmado na consulta');
  await nutri.getByRole('button', { name: 'Salvar anamnese' }).click();
  await expect(nutri).toHaveURL(new RegExp(`${prontuario}/anamnese/${UUID}$`));
  const nota = /^Contém respostas do questionário respondido pelo paciente em \d{2}\/\d{2}\/\d{4} \(SIC — segundo informações coletadas\)\.$/;
  await expect(nutri.getByText(nota)).toBeVisible();
  expect(await violacoesNoPainel(nutri), 'anamnese com a nota SIC').toEqual([]);
  // a nota não some com a edição (QP-D43)
  await nutri.getByLabel('Qual é o principal motivo da consulta? (obrigatória)').fill('Emagrecer; revisado');
  await nutri.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Anamnese salva.' })).toBeVisible();
  await nutri.reload();
  await expect(nutri.getByText(nota)).toBeVisible();
  // o envio mostra "Copiado para a anamnese de …" no lugar do botão; as respostas do paciente continuam como ele enviou
  await nutri.goto(`${prontuario}/anamnese/questionarios/${envioId}`);
  await expect(nutri.getByRole('link', { name: /^Copiado para a anamnese de \d{2}\/\d{2}\/\d{4}$/ })).toBeVisible();
  await expect(nutri.getByRole('link', { name: 'Copiar para uma anamnese' })).toHaveCount(0);
  await expect(nutri.getByText('Emagrecer com saúde', { exact: true })).toBeVisible();
  await nutri.context().close();
});

test('envio pela consulta: o bloco "Questionário pré-consulta" envia, mostra "Aguardando resposta" e o e-mail cita a consulta', async ({ browser }) => {
  test.setTimeout(120_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.127.5', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  const s = sufixo();
  const nome = `Quitéria Consulta ${s}`;
  const email = `questionario-consulta-${s}@nutridebby.test`;
  await criarPacientePeloFormulario(nutri, { nome, email });
  // semanas −2 a −6: só deste spec (R11 do portal.ts); dia e hora variam por execução (45 horários, pelo minuto), como o
  // painel.ts — o seed não roda a cada `playwright test`, e a consulta com envio fica (cancelada só pelo seed seguinte):
  // repetir o horário da execução anterior dava "Conflito com a consulta de …". Marcar leva à página da consulta.
  const vaga = Math.floor(Date.now() / 60_000) % 45;
  await marcarParaPaciente(nutri, nome, email, -2 - (vaga % 5), `${String(8 + Math.floor(vaga / 5)).padStart(2, '0')}:00`);
  await expect(nutri).toHaveURL(new RegExp(`/painel/agenda/consultas/${UUID}`));
  const bloco = nutri.getByRole('region', { name: 'Questionário pré-consulta' });
  await expect(bloco.getByText('Nenhum questionário enviado.')).toBeVisible();
  const antes = new Date();
  await bloco.getByRole('button', { name: 'Enviar questionário' }).click();
  await expect(bloco.getByText(/^Aguardando resposta · enviado em \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
  await expect(bloco.getByRole('button', { name: 'Cancelar envio' })).toBeVisible();
  const aviso = await esperarEmail(email, { assunto: ASSUNTO, depoisDe: antes });
  expect(aviso.texto).toMatch(/pediu que você responda algumas perguntas antes da consulta de \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}\./);
  expect(await violacoesNoPainel(nutri), 'página da consulta com o envio aguardando').toEqual([]);
  await nutri.context().close();
});

test('resposta no app a 360 px: Hoje → "Responder agora" → enviar (com uma URL longa numa resposta), sem rolagem lateral; "Suas respostas" depois', async ({ browser }) => {
  test.setTimeout(180_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.127.6', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  const paciente = await pacienteNoPortal(browser, nutri, '10.9.127.3', undefined, { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } });
  const envioId = await enviarPelaFicha(nutri, paciente.prontuario);
  const page = paciente.page;
  const semRolagem = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  await page.goto('/p/inicio');
  const card = page.getByRole('region', { name: 'Questionário para responder' });
  await expect(card).toBeVisible();
  await card.getByRole('link', { name: 'Responder agora' }).click();
  await expect(page).toHaveURL(new RegExp(`/p/questionarios/${envioId}$`));
  await expect(page).toHaveTitle('Questionário pré-consulta');
  await responderPadrao(page, `Emagrecer. Vi esta receita: ${LINK_LONGO}`);
  expect(await semRolagem(), '360 px com a resposta digitada').toBe(true);
  await enviarRespostas(page);
  expect(await semRolagem(), '360 px depois de enviar').toBe(true);

  // "Suas respostas" (leitura, com o link longo quebrando a linha) e o card de Hoje some
  await page.goto(`/p/questionarios/${envioId}`);
  await expect(page.getByRole('heading', { name: 'Suas respostas' })).toBeVisible();
  await expect(page.getByText(LINK_LONGO, { exact: false })).toBeVisible();
  expect(await semRolagem(), '360 px em "Suas respostas"').toBe(true);
  await page.goto('/p/inicio');
  await expect(page.getByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)(, |$)/ })).toBeVisible(); // a página de Hoje carregou
  await expect(page.getByRole('region', { name: 'Questionário para responder' })).toHaveCount(0);

  // a ficha mostra o canal do app
  await nutri.goto(`${paciente.prontuario}/anamnese/questionarios/${envioId}`);
  await expect(nutri.getByText(/^Respondido pelo paciente em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2} · pelo app$/)).toBeVisible();
  await page.context().close();
  await nutri.context().close();
});

test('QP-D42 e §6.2: com resposta digitada, sair por um link pede confirmação (foco em "Continuar respondendo"); sem internet, a falha mantém o digitado', async ({ browser }) => {
  test.setTimeout(180_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.127.7', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  const paciente = await pacienteNoPortal(browser, nutri, '10.9.127.4');
  const envioId = await enviarPelaFicha(nutri, paciente.prontuario);
  await nutri.context().close();
  const page = paciente.page;
  const noFormulario = new RegExp(`/p/questionarios/${envioId}$`);
  const motivo = page.getByLabel('Qual é o principal motivo da consulta? (obrigatória)');
  const enviar = page.getByRole('button', { name: 'Enviar respostas' });
  const voltar = page.getByRole('link', { name: 'Voltar para Meus questionários' });
  const dialogo = page.getByRole('dialog', { name: 'Sair sem enviar? O que você respondeu será perdido.' });
  const continuar = dialogo.getByRole('button', { name: 'Continuar respondendo' });
  const DIGITADO = 'Quero ter mais disposição';

  // chegando por link (navegação suave: o formulário nasce no cliente, sem o autofocus do HTML do servidor)
  await page.goto('/p/inicio');
  await page.getByRole('region', { name: 'Questionário para responder' }).getByRole('link', { name: 'Responder agora' }).click();
  await expect(page).toHaveURL(noFormulario);
  await expect(enviar).toBeEnabled();
  await motivo.fill(DIGITADO);

  // "Voltar" com resposta digitada: a confirmação própria, com o foco no botão que não descarta
  await voltar.click();
  await expect(dialogo).toBeVisible();
  await expect(continuar).toBeFocused();
  await expect(page).toHaveURL(noFormulario);
  // "Continuar respondendo": o diálogo fecha e o digitado continua
  await continuar.click();
  await expect(dialogo).toBeHidden();
  await expect(page).toHaveURL(noFormulario);
  await expect(motivo).toHaveValue(DIGITADO);
  // de novo, agora "Sair": vai para onde o link levava
  await voltar.click();
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole('button', { name: 'Sair', exact: true }).click();
  await expect(page).toHaveURL(/\/p\/questionarios$/);

  // de volta pela lista: sem internet no envio, a mensagem da §6.2 (alerta) e o digitado continua; com a rede, envia
  await page.getByRole('link', { name: 'Responder agora' }).click();
  await expect(page).toHaveURL(noFormulario);
  await expect(enviar).toBeEnabled();
  await expect(motivo).toHaveValue('');
  await motivo.fill(DIGITADO);
  await page.context().setOffline(true);
  await enviar.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Não foi possível enviar. Confira a internet e tente de novo; o que você respondeu continua aqui.' })).toBeVisible();
  await expect(motivo).toHaveValue(DIGITADO);
  await expect(page).toHaveURL(noFormulario);
  await page.context().setOffline(false);
  await enviarRespostas(page);
  await page.context().close();
});
