import { expect, test, type Page } from '@playwright/test';
import { entrarComo } from './helpers';
import { esperarEmail } from './mailpit';
import { criarPacientePeloFormulario } from './pacientes-form';

// Plano 29 (US-606 a US-611, RN-614, RN-615, RN-619, RN-620, RN-621, TN-D54, TN-D65): o Google Agenda de ponta a ponta contra
// o Google FALSO (e2e/google-falso.ts; o app e o worker sobem com GOOGLE_BASE_TESTE, ver playwright.config.ts). Nenhuma
// credencial nem chamada ao Google de verdade. Conta própria (E2E_GOOGLE, consultório NOVO a cada `pnpm e2e:seed`, com o
// "Consultório" e os horários 07:00–19:00): o `/teste/estado` do falso é do consultório desta spec.
// Bloco de IP do Plano 29 para o Google: 10.9.29.130–.149 (TN-D60) — esta spec usa o .130 (o axe, o .131).
const GOOGLE = { email: 'google-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const PORTA = process.env.GOOGLE_FALSO_PORTA ?? '4599';
const FALSO = `http://127.0.0.1:${PORTA}`;
test.describe.configure({ mode: 'serial', timeout: 120_000 });

type Estado = { revogado: boolean; agendas: { id: string; summary: string; eventos: { id: string; summary: string; location?: string; description: string }[] }[] };
const estadoDoFalso = async (): Promise<Estado> => (await fetch(`${FALSO}/teste/estado`)).json() as Promise<Estado>;
const eventos = async () => (await estadoDoFalso()).agendas.flatMap((a) => a.eventos);
const sufixo = Date.now().toString(36);
const inicioDaSpec = new Date();

/** Uma segunda-feira daqui a 37 a 43 dias (dentro da janela de um ano, sempre dentro dos horários 07:00–19:00). */
const SEGUNDA = (() => {
  const d = new Date(Date.now() + 40 * 86_400_000);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
})();

let nutri: Page;
const tela = '/painel/configuracoes/google-agenda';
const mensagem = (texto: string) => nutri.getByRole('status').filter({ hasText: texto });

/** "Enviar agora" e espera o falso refletir o que o worker enviou (a varredura roda no worker desta execução). */
async function enviarAgora(): Promise<void> {
  await nutri.goto(tela);
  await nutri.getByRole('button', { name: 'Enviar agora' }).click();
  await expect(mensagem('Enviando os horários ao Google.')).toBeVisible();
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(90_000);
  await fetch(`${FALSO}/teste/reiniciar`);
  nutri = await entrarComo(browser, GOOGLE.email, GOOGLE.senha, '10.9.29.130', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  // retry do grupo serial: a tentativa anterior pode ter deixado o consultório conectado; começa sempre desconectado
  await nutri.goto(tela);
  const desconectar = nutri.getByRole('button', { name: 'Desconectar' });
  if (await desconectar.isVisible()) {
    nutri.once('dialog', (d) => void d.accept());
    await desconectar.click();
    await expect(mensagem('Google Agenda desconectado.')).toBeVisible({ timeout: 45_000 });
  }
});
test.afterAll(async () => {
  await nutri?.context().close();
});

test('consultório novo: "Como funciona" e o link "Conectar com o Google" (um <a>, sem nome de paciente por padrão)', async () => {
  await nutri.goto(tela);
  await expect(nutri.getByRole('heading', { name: 'Google Agenda', level: 1 })).toBeVisible();
  await expect(nutri.getByText('Por padrão, os eventos não levam o nome do paciente')).toBeVisible();
  const conectar = nutri.getByRole('link', { name: 'Conectar com o Google' });
  await expect(conectar).toHaveAttribute('href', '/api/painel/google-agenda/conectar');
});

test('conectar: passa pelo Google falso e volta com "Google Agenda conectado."; o cookie __Host- foi gravado em http://localhost', async () => {
  const cookies: string[] = [];
  nutri.on('response', (r) => {
    if (r.url().includes('/api/painel/google-agenda/conectar')) void r.headerValue('set-cookie').then((c) => c && cookies.push(c));
  });
  await nutri.goto(tela);
  await nutri.getByRole('link', { name: 'Conectar com o Google' }).click();
  await expect(nutri).toHaveURL(new RegExp(`${tela}\\?ok=conectado`));
  await expect(mensagem('Google Agenda conectado.')).toBeFocused();
  // premissa do `Secure` em localhost: o navegador devolveu o cookie ao retorno (sem ele, o retorno daria ?erro=estado)
  expect(cookies.join('\n')).toMatch(/__Host-nd-google=.*Secure/);
  await expect(nutri.getByText(/Conectado como debby-e2e@gmail\.test desde \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
  await expect(nutri.getByText('Agenda no Google: NutriDebby — Consultas')).toBeVisible();
  const { agendas } = await estadoDoFalso();
  expect(agendas.map((a) => a.summary)).toEqual(['NutriDebby — Consultas']);
});

test('uma consulta marcada vai ao Google sem o nome do paciente, só com horário e local', async () => {
  const nome = `Carla Souza${sufixo}`;
  await criarPacientePeloFormulario(nutri, { nome, email: `carla-google-${sufixo}@nutridebby.test`, nascimento: '1990-05-10' });
  await nutri.goto(`/painel/agenda/nova?data=${SEGUNDA}`);
  await nutri.getByLabel('Paciente').selectOption({ label: `${nome} (carla-google-${sufixo}@nutridebby.test)` });
  await nutri.getByLabel('Hora').fill('10:00');
  await nutri.getByRole('button', { name: 'Marcar consulta' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Consulta marcada.' })).toBeVisible();
  await enviarAgora();
  await expect.poll(async () => (await eventos()).map((e) => e.summary), { timeout: 30_000 }).toEqual(['Consulta · Consultório']); // o título leva o nome do local (RN-614), nunca o do paciente
  const [e] = await eventos();
  expect(e.location).toBe('Rua do Google E2E, 29');
  expect(e.description).toMatch(/^Abra no NutriDebby: .*\/painel\/agenda\/consultas\//);
  expect(JSON.stringify(e)).not.toContain('Carla');
});

test('ligar o nome (com a confirmação conferida no servidor): "Consulta · {primeiro nome} {inicial}." na rodada seguinte', async () => {
  await nutri.goto(tela);
  const caixa = nutri.getByLabel('Mostrar o primeiro nome do paciente no Google Agenda');
  await caixa.check();
  // sem a confirmação, o servidor recusa e o foco vai à confirmação
  await nutri.getByRole('button', { name: 'Salvar' }).click();
  await expect(nutri.getByRole('alert').filter({ hasText: 'Marque a confirmação para mostrar o nome.' })).toBeVisible();
  await nutri.getByLabel('Entendi e quero mostrar o primeiro nome').check();
  await nutri.getByRole('button', { name: 'Salvar' }).click();
  await expect(mensagem('O primeiro nome vai aparecer nos eventos em até 3 minutos.')).toBeVisible();
  await enviarAgora();
  await expect.poll(async () => (await eventos()).map((e) => e.summary), { timeout: 30_000 }).toEqual([expect.stringMatching(/^Consulta · Carla S\. · Consultório$/)]);
});

test('"Precisa reconectar": o Google retira o acesso, a tela avisa, o e-mail chega e "Conectar de novo" volta a enviar', async () => {
  await fetch(`${FALSO}/teste/revogar`);
  // a varredura só renova o token quando há o que enviar (nada a mudar = nenhuma chamada, RNF-601): desligar o nome muda o
  // título do evento, então a rodada precisa do Google e descobre a recusa
  await nutri.goto(tela);
  await nutri.getByLabel('Mostrar o primeiro nome do paciente no Google Agenda').uncheck();
  await nutri.getByRole('button', { name: 'Salvar' }).click();
  await expect(mensagem('Os nomes saem dos eventos em até 3 minutos.')).toBeVisible();
  await enviarAgora();
  await expect(async () => {
    await nutri.goto(tela);
    await expect(nutri.getByText('Precisa reconectar', { exact: true })).toBeVisible();
  }).toPass({ timeout: 30_000 });
  await expect(nutri.getByText('O Google recusou o acesso. Conecte de novo para voltar a enviar os horários.')).toBeVisible();
  const email = await esperarEmail(GOOGLE.email, { assunto: 'Reconecte o Google Agenda', depoisDe: inicioDaSpec });
  expect(email.texto).toContain('Abrir as configurações do Google Agenda');
  await nutri.getByRole('link', { name: 'Conectar de novo' }).click();
  await expect(mensagem('Google Agenda conectado.')).toBeVisible();
  await expect(nutri.getByText('Precisa reconectar', { exact: true })).toHaveCount(0);
});

test('desconectar: a agenda sai do Google e a tela volta a "Google Agenda desconectado."', async () => {
  await nutri.goto(tela);
  nutri.once('dialog', (d) => void d.accept());
  await nutri.getByRole('button', { name: 'Desconectar' }).click();
  await expect(nutri.getByText(/Desconectando… A agenda some do Google em alguns minutos/).first()).toBeVisible(); // o aviso aparece no retorno da action e no status da tela
  // a tela consulta a situação (a cada 3 s) e recarrega quando a conexão some
  await expect(mensagem('Google Agenda desconectado.')).toBeVisible({ timeout: 30_000 });
  await expect(nutri.getByRole('link', { name: 'Conectar com o Google' })).toBeVisible();
  expect((await estadoDoFalso()).agendas).toEqual([]);
});
