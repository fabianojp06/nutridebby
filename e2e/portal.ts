import { expect, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { abrirPainel } from './editor-plano';
import { ESPERA_DO_SERVIDOR } from './helpers';
import { esperarEmail, primeiroLink } from './mailpit';
import { criarPacientePeloFormulario } from './pacientes-form';

let seq = 0;
/**
 * Cadastra pelo painel, aceita o convite pelo Mailpit e devolve o paciente logado no portal. R6: `ip` só deste paciente
 * (bloco 10.9.10.x do portal.spec; o limite de login é por IP).
 */
export async function pacienteNoPortal(
  browser: Browser,
  nutri: Page,
  ip: string,
  aoAbrir?: (page: Page) => void,
  opcoes: BrowserContextOptions = {}, // ex.: { hasTouch: true } para o toque do Chrome no celular (revisão da T11 do Plano 16)
): Promise<{ page: Page; nome: string; email: string; senha: string; prontuario: string }> {
  // SUS-125: com o índice do worker — o `seq` recomeça em cada worker, e dois no mesmo ms dariam o mesmo e-mail
  const sufixo = `${Date.now().toString(36)}w${process.env.TEST_WORKER_INDEX ?? 0}s${++seq}`;
  const nome = `Paula Portal ${sufixo}`;
  const email = `paula-${sufixo}@nutridebby.test`;
  const senha = `Paula${sufixo}2026`;
  // Plano 18: o cadastro pelo helper único do formulário (o PR 2 troca os rótulos só lá)
  const prontuario = await criarPacientePeloFormulario(nutri, { nome, email, nascimento: '1990-05-20', sexo: 'Feminino' });
  const convite = await esperarEmail(email, { assunto: 'Convite de Consultório E2E no NutriDeby' });
  const ctx = await browser.newContext({ ...opcoes, extraHTTPHeaders: { 'x-forwarded-for': ip } });
  const page = await ctx.newPage();
  aoAbrir?.(page); // antes da primeira navegação (ex.: o vigia de CSP do csp.spec cobre o aceite do convite)
  await page.goto(primeiroLink(convite.texto, '/convite/paciente/'));
  await page.getByLabel('Nova senha').fill(senha);
  await page.getByLabel('Repita a senha').fill(senha);
  await page.getByLabel(/^Li e aceito o Termo de Uso e Privacidade \(versão /).check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page).toHaveURL(/\/p\/inicio$/, { timeout: ESPERA_DO_SERVIDOR });
  return { page, nome, email, senha, prontuario };
}

/**
 * O alimento com medida caseira entra no editor em "1 medida" (BB-04 deu medidas ao chuchu, entre outros): volta para
 * gramas antes de preencher "Gramas de …".
 */
export async function emGramas(escopo: Page | Locator, alimento: string) {
  await escopo.getByLabel(`Medida de ${alimento}`).selectOption('');
}

/** Rascunho com "Almoço 12:00 · Chuchu, cozido 100 g" publicado pela nutricionista (US-022, US-025). */
export async function publicarPlanoSimples(nutri: Page, prontuario: string) {
  await nutri.goto(`${prontuario}/plano-alimentar`);
  await nutri.getByRole('button', { name: 'Criar plano' }).click();
  await expect(nutri.getByRole('heading', { name: /Plano alimentar — versão \d+/ })).toBeVisible();
  await nutri.getByRole('button', { name: 'Adicionar refeição' }).click();
  await nutri.getByLabel('Refeição', { exact: true }).fill('Almoço');
  await nutri.getByLabel('Horário de Almoço').fill('12:00');
  await nutri.getByLabel('Adicionar alimento em Almoço').fill('chuchu cozido');
  await nutri.getByRole('option', { name: /Chuchu, cozido/ }).click();
  await emGramas(nutri, 'Chuchu, cozido');
  await nutri.getByLabel('Gramas de Chuchu, cozido').fill('100');
  await expect(nutri.getByRole('status').filter({ hasText: 'Salvo' })).toBeVisible({ timeout: 10_000 });
  nutri.once('dialog', (d) => void d.accept());
  await nutri.getByRole('button', { name: 'Publicar' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Plano publicado.' })).toBeVisible();
}
/** HH:MM de daqui a 30 min em São Paulo (o fuso do consultório do E2E); perto da meia-noite, 23:59 (sempre hoje, já na janela de 90 min). */
export function horarioDaquiAMeiaHora(agora = new Date()): string {
  // en-CA com hora: "AAAA-MM-DD, HH:MM" (conferido no Node 24)
  const f = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  const [hoje, depois] = [f(agora), f(new Date(agora.getTime() + 30 * 60_000))];
  return hoje.slice(0, 10) === depois.slice(0, 10) ? depois.slice(12, 17) : '23:59';
}

/**
 * Como publicarPlanoSimples, com o "Almoço" no horário pedido (padrão: daqui a 30 min) — para o mural de Hoje (RN-196).
 * `textos`: a observação do Almoço e as orientações gerais (texto livre da nutricionista, ex.: um link longo para o teste de 320 px).
 */
export async function publicarPlanoDoDia(nutri: Page, prontuario: string, horario = horarioDaquiAMeiaHora(), textos: { observacao?: string; orientacoes?: string } = {}) {
  await nutri.goto(`${prontuario}/plano-alimentar`);
  await nutri.getByRole('button', { name: 'Criar plano' }).click();
  await expect(nutri.getByRole('heading', { name: /Plano alimentar — versão \d+/ })).toBeVisible();
  await nutri.getByRole('button', { name: 'Adicionar refeição' }).click();
  await nutri.getByLabel('Refeição', { exact: true }).fill('Almoço');
  await nutri.getByLabel('Horário de Almoço').fill(horario);
  // antes do alimento: a última edição (as gramas) leva tudo no mesmo salvamento, e o "Salvo" abaixo cobre os textos
  if (textos.observacao) {
    await abrirPainel(nutri, 'Almoço', 'Observação');
    await nutri.getByLabel('Observação', { exact: true }).fill(textos.observacao);
  }
  if (textos.orientacoes) await nutri.getByLabel('Orientações gerais').fill(textos.orientacoes);
  await nutri.getByLabel('Adicionar alimento em Almoço').fill('chuchu cozido');
  await nutri.getByRole('option', { name: /Chuchu, cozido/ }).click();
  await emGramas(nutri, 'Chuchu, cozido');
  await nutri.getByLabel('Gramas de Chuchu, cozido').fill('100');
  await expect(nutri.getByRole('status').filter({ hasText: 'Salvo' })).toBeVisible({ timeout: 10_000 });
  nutri.once('dialog', (d) => void d.accept());
  await nutri.getByRole('button', { name: 'Publicar' }).click();
  // na suíte inteira (workers em paralelo) a publicação passou dos 5 s padrão com o "Publicar" ainda desabilitado
  await expect(nutri.getByRole('status').filter({ hasText: 'Plano publicado.' })).toBeVisible({ timeout: 15_000 });
  return horario;
}

/** Avaliação pela aba Antropometria (mesmos passos de e2e/pacientes.spec.ts), com JP3 para gerar o % de gordura. */
export async function avaliar(nutri: Page, prontuario: string, data: string, peso: string) {
  await nutri.goto(`${prontuario}/antropometria`);
  await nutri.getByLabel('Data da avaliação').fill(data);
  await nutri.getByLabel('Peso (kg)').fill(peso);
  await nutri.getByLabel('Altura (cm)').fill('170');
  // Plano 21: o método e o protocolo ficam na seção "Composição corporal" (fechada ao abrir a página)
  await nutri.locator('summary', { hasText: 'Composição corporal' }).click();
  await nutri.getByRole('radio', { name: 'Dobras cutâneas', exact: true }).check();
  await nutri.getByRole('radio', { name: 'Jackson, Pollock e Ward, 3 dobras (1980)', exact: true }).check();
  await nutri.getByLabel('Tríceps').fill('20');
  await nutri.getByLabel('Supra-ilíaca').fill('20');
  await nutri.getByLabel('Coxa', { exact: true }).fill('20');
  await nutri.getByRole('button', { name: 'Salvar avaliação' }).click();
  // a página tem outras regiões role="status" (a da lista e a do método); a do formulário pode trazer avisos depois do texto
  await expect(nutri.getByRole('status').filter({ hasText: /^Avaliação salva\./ })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
}

/** Liga ou desliga "Mostrar % de gordura ao paciente" em Perfil e marca (o tenant do E2E é compartilhado: sempre voltar a desligar). */
export async function mostrarPercGordura(nutri: Page, ligar: boolean) {
  await nutri.goto('/painel/configuracoes/perfil');
  await nutri.getByLabel('Mostrar % de gordura ao paciente').setChecked(ligar);
  await nutri.getByRole('button', { name: 'Salvar perfil' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Perfil salvo.' })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
}

let seqHora = 0;
/**
 * A nutricionista marca uma consulta para o paciente numa quarta-feira a ~7 semanas daqui, num horário que não repete na
 * mesma execução. R11 (rodada 1 da revisão da T12): cada spec usa uma `semana` só sua — portal.spec 0, acessibilidade.spec
 * 1, painel.ts 2 a 51, nada-some.spec −1 (Plano 16), questionario.spec −2 a −6 (Plano 27) — e a quarta é a primeira depois de hoje + 49 dias, mais 7 dias por `semana`: dois specs nunca caem no mesmo dia,
 * qualquer que seja o dia da execução (com "dias à frente" 50 e 54, o arredondamento para a quarta juntava os dois em
 * 3 de cada 7 dias). Dentro de um spec, a hora sai de um contador do módulo — ou de `hora` ("HH:MM"), quando o spec
 * escolhe o horário por execução (questionario.spec: o seed não roda a cada `playwright test` e não apaga consultas
 * com envio de questionário, e repetir dia e hora da execução anterior dava "Conflito com a consulta de …").
 */
export async function marcarParaPaciente(nutri: Page, nome: string, email: string, semana: number, hora?: string): Promise<void> {
  const d = new Date(Date.now() + 49 * 86_400_000);
  d.setUTCDate(d.getUTCDate() + ((10 - d.getUTCDay()) % 7 || 7) + 7 * semana); // a quarta-feira seguinte, + `semana` semanas
  hora ??= `${String(8 + (++seqHora % 9)).padStart(2, '0')}:00`;
  await nutri.goto(`/painel/agenda/nova?data=${d.toISOString().slice(0, 10)}`);
  await nutri.getByLabel('Paciente').selectOption({ label: `${nome} (${email})` });
  await nutri.getByLabel('Hora').fill(hora);
  await nutri.getByRole('button', { name: 'Marcar consulta' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Consulta marcada.' })).toBeVisible({ timeout: ESPERA_DO_SERVIDOR });
}

/** Quantas páginas há no cache do "Meu plano" no aparelho (0 se o cache nem existe). */
export const entradasDoPlano = (page: Page) =>
  page.evaluate(async () => ((await caches.keys()).includes('nd-plano-v1') ? (await (await caches.open('nd-plano-v1')).keys()).length : 0));
