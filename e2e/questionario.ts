import { expect, type Page } from '@playwright/test';
import { esperarEmail, primeiroLink } from './mailpit';

/**
 * Plano 27 (T6): os passos do questionário pré-consulta que mais de um spec usa (questionario.spec, acessibilidade.spec e
 * acessibilidade-painel.spec). Paciente novo a cada execução (QP-D61): o envio aberto não se apaga, e um que sobrasse
 * mudaria a ficha e o card de Hoje da execução seguinte.
 */
export const ASSUNTO = 'Questionário antes da sua consulta';
const UUID = '[0-9a-f-]{36}';

/** "Enviar questionário" pela ficha (Anamnese › Questionários), sem consulta ligada e com o padrão (RN-522); devolve o id do envio. */
export async function enviarPelaFicha(nutri: Page, prontuario: string): Promise<string> {
  await nutri.goto(`${prontuario}/anamnese/questionarios`);
  await nutri.getByLabel('Consulta', { exact: true }).selectOption({ label: 'Sem consulta ligada' });
  await nutri.getByRole('button', { name: 'Enviar questionário' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Questionário enviado.' })).toBeVisible();
  // a lista vem do mais recente ao mais antigo (a tabela a 1280 px e os cartões a 360 px levam o mesmo link)
  const padrao = new RegExp(`/anamnese/questionarios/(${UUID})$`);
  const hrefs = await nutri.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  const id = hrefs.map((h) => padrao.exec(h.split('?')[0])?.[1]).find(Boolean);
  expect(id, 'o envio na lista da ficha').toBeTruthy();
  return id!;
}

/** O link do questionário no e-mail (RN-526), o mais recente para o endereço. */
export async function linkDoEmail(email: string, depoisDe: Date): Promise<string> {
  const m = await esperarEmail(email, { assunto: ASSUNTO, depoisDe });
  return primeiroLink(m.texto, '/questionario/');
}

/** O motivo (a única obrigatória) e as outras 11 perguntas do "Questionário pré-consulta" (spec §6.3). */
export async function responderPadrao(page: Page, motivo: string): Promise<void> {
  await page.getByLabel('Qual é o principal motivo da consulta? (obrigatória)').fill(motivo);
  await page.getByLabel('Você tem algum problema de saúde diagnosticado? Qual?').fill('Gastrite');
  await page.getByLabel('Usa algum medicamento, vitamina ou suplemento? Quais?').fill('Vitamina D');
  await page.getByLabel('Tem alergia ou intolerância a algum alimento?').fill('Lactose');
  await page.getByLabel('Quantas refeições você faz por dia, em média?').fill('4');
  await page.getByLabel('Quantos copos de água bebe por dia, em média? (copos)').fill('6');
  await page.getByRole('group', { name: 'Pratica atividade física?' }).getByLabel('Sim', { exact: true }).check();
  await page.getByLabel('Se pratica, qual e quantas vezes por semana?').fill('Caminhada, 3 vezes');
  await page.getByRole('group', { name: 'Com que frequência seu intestino funciona?' }).getByLabel('Todos os dias').check();
  await page.getByLabel('Quantas horas dorme por noite, em média? (horas)').fill('7,5');
  await page.getByLabel('Há alimentos que você não come ou não gosta? Quais?').fill('Fígado');
  await page.getByLabel('Quer contar mais alguma coisa à sua nutricionista?').fill('Trabalho à noite.');
}

/** "Enviar respostas" (o botão nasce desabilitado até a hidratação) e o aviso de sucesso. */
export async function enviarRespostas(page: Page): Promise<void> {
  const botao = page.getByRole('button', { name: 'Enviar respostas' });
  await expect(botao).toBeEnabled();
  await botao.click();
  await expect(page.getByRole('status').filter({ hasText: 'Respostas enviadas. Elas ficam disponíveis para a sua nutricionista antes da consulta.' })).toBeVisible();
}
