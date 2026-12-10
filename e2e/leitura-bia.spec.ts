import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { entrarComo } from './helpers';

// Plano 21B (T9, US-640 a US-644, CS-641 a CS-643): a leitura do relatório da balança pela IA de ponta a ponta, com o provedor
// `sandbox` (nenhuma chamada à API real). IPs: bloco 10.9.212.x é o do 21B, NÃO o do 21 (10.9.21.x) — m17.
// PR 4: a função está ligada no código (`LEITURA_BIOIMPEDANCIA.liberada = true`); o spec roda SEMPRE, sem `E2E_LIBERAR_BIA` (a
// variável segue existindo, recusada em produção, mas nada aqui depende dela). O provedor é o `sandbox` (IA_PROVEDOR no `next
// start` e no `pnpm worker`, playwright.config.ts e CI): nenhuma chave nem chamada à API real.
// O consultório, a nutricionista e os pacientes (um com a autorização 1.2 e outro com a 1.1) são os do seed do 21B
// (`E2E_BIA_*` em scripts/e2e-seed.ts); credenciais copiadas (importar o seed roda o seed). Só arquivos sintéticos (C-644).
// Para rodar à mão: `pnpm e2e:seed && pnpm build && pnpm test:e2e e2e/leitura-bia.spec.ts`.
const NUTRI = { email: 'bia-nutri-e2e@nutridebby.test', senha: 'Nutri2026segura' };
const PACIENTE = 'Paciente Balança E2E';
const PACIENTE_ANTIGO = 'Paciente Autorização Antiga E2E';
test.describe.configure({ mode: 'serial' });

async function abrirNovaAvaliacao(page: Page, nome: string): Promise<void> {
  await page.goto('/painel/pacientes');
  await page.getByRole('link', { name: nome, exact: true }).first().click();
  // a aba da ficha é "Antropometria" (abas.tsx); "Nova avaliação" é o h2 dela
  await page.getByRole('link', { name: 'Antropometria', exact: true }).first().click();
  await expect(page).toHaveURL(/\/antropometria$/);
  await expect(page.getByRole('heading', { name: 'Nova avaliação' })).toBeVisible();
  await page.getByRole('heading', { name: 'Composição corporal' }).click(); // a seção (details) abre
  await page.getByRole('radio', { name: 'Bioimpedância' }).check();
}

const relatorioPng = async () => sharp({ create: { width: 600, height: 800, channels: 3, background: '#e8eef4' } }).png().toBuffer();
const relatorioPdf = async (paginas = 1) => {
  const d = await PDFDocument.create();
  for (let i = 0; i < paginas; i++) d.addPage([595, 842]);
  return Buffer.from(await d.save());
};

test('importar, ler, conferir, preencher 3, editar 1 e salvar: duas marcas "IA" e o laudo em "Fotos e anexos"', async ({ browser }) => {
  test.setTimeout(180_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.212.11', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  const pedidos: string[] = [];
  nutri.on('request', (r) => {
    if (r.url().includes('/avaliacoes/importacoes')) pedidos.push(r.url());
  });
  await abrirNovaAvaliacao(nutri, PACIENTE);

  // US-640: a prévia e a conferência do paciente, e NADA enviado antes do botão
  await expect(nutri.getByRole('heading', { name: 'Ler o relatório da balança com IA' })).toBeVisible();
  await nutri.getByLabel('Relatório da balança', { exact: true }).setInputFiles({ name: 'relatorio.png', mimeType: 'image/png', buffer: await relatorioPng() });
  await expect(nutri.getByAltText('Prévia do arquivo escolhido')).toBeVisible();
  await expect(nutri.getByText(`Confira se este é o relatório de ${PACIENTE}.`)).toBeVisible();
  expect(pedidos).toEqual([]);

  // enviar → "Lendo…" → "Leitura concluída…" (o worker com o sandbox)
  await nutri.getByRole('button', { name: 'Enviar e ler com IA' }).click();
  await expect(nutri.getByText('Leitura concluída. Toque em "Ver valores lidos" para conferir.')).toBeVisible({ timeout: 90_000 });

  // US-641: "Ver valores lidos" leva o foco ao título; as caixas começam desmarcadas; o ambíguo é bloqueado
  await nutri.getByRole('button', { name: 'Ver valores lidos' }).click();
  await expect(nutri.getByRole('heading', { name: 'Valores lidos do relatório' })).toBeFocused();
  await expect(nutri.getByText(/^Sugestão gerada por inteligência artificial\. Ela pode errar/)).toBeVisible();
  await expect(nutri.getByRole('checkbox', { name: 'Usar % de gordura' })).not.toBeChecked();
  await expect(nutri.getByRole('checkbox', { name: 'Usar Peso residual (kg)' })).toHaveCount(0);

  // "Preencher": 3 campos, o foco na região de status com a contagem; "Preencher" sem marcar não preenche nada
  await nutri.getByRole('checkbox', { name: 'Usar % de gordura' }).check();
  await nutri.getByRole('checkbox', { name: 'Usar Massa gorda (kg)' }).check();
  await nutri.getByRole('checkbox', { name: 'Usar % de água' }).check();
  await nutri.getByRole('button', { name: 'Preencher os campos marcados' }).click();
  const status = nutri.getByRole('status').filter({ hasText: '3 campos preenchidos. Confira e salve a avaliação.' });
  await expect(status).toBeVisible();
  await expect(status).toBeFocused();
  await expect(nutri.getByLabel('% de gordura', { exact: true })).toHaveValue('24,4');

  // medidas básicas e a edição de UM valor depois de preencher (a marca "IA" sai desse valor)
  await nutri.getByLabel('Peso (kg)').fill('81,2');
  await nutri.getByLabel('Altura (cm)').fill('170');
  await nutri.getByLabel('% de água', { exact: true }).fill('55,3');
  // com a Bioimpedância, o equipamento é obrigatório (Plano 21); digitado à mão, fora dos 3 campos da IA
  await nutri.getByLabel('Equipamento', { exact: true }).fill('Balança E2E');
  await nutri.getByRole('button', { name: 'Salvar avaliação' }).click();
  await expect(nutri.getByText(/O relatório foi anexado como "Laudo do equipamento"\./)).toBeVisible({ timeout: 30_000 });

  // US-644: no detalhe, as duas marcas e o laudo em "Fotos e anexos"
  await nutri.getByRole('link', { name: /^Abrir/ }).first().click();
  await expect(nutri.getByText(/IA · conferido em \d{2}\/\d{2}\/\d{4}/)).toHaveCount(2);
  await expect(nutri.getByText(/^Laudo do equipamento · PNG · /)).toBeVisible(); // o anexo (o guia da página cita o mesmo nome)
});

test('"Remover o relatório" e o paciente com a autorização 1.1 (CS-643: a avaliação à mão segue possível)', async ({ browser }) => {
  test.setTimeout(120_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.212.12', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  // a autorização 1.1 (sem o uso novo): o texto, sem o campo de envio
  await abrirNovaAvaliacao(nutri, PACIENTE_ANTIGO);
  await expect(nutri.getByText(/^Este paciente ainda não autorizou a leitura do relatório da balança pela IA\./)).toBeVisible();
  await expect(nutri.getByLabel('Relatório da balança', { exact: true })).toHaveCount(0);
  await expect(nutri.getByLabel('Equipamento', { exact: true })).toBeVisible(); // os campos para digitar continuam

  // "Remover o relatório" depois de enviar, com a confirmação
  await abrirNovaAvaliacao(nutri, PACIENTE);
  await nutri.getByLabel('Relatório da balança', { exact: true }).setInputFiles({ name: 'relatorio.pdf', mimeType: 'application/pdf', buffer: await relatorioPdf() });
  await nutri.getByRole('button', { name: 'Enviar e ler com IA' }).click();
  await expect(nutri.getByRole('button', { name: 'Ver valores lidos' })).toBeVisible({ timeout: 90_000 });
  nutri.once('dialog', (d) => void d.accept());
  await nutri.getByRole('button', { name: 'Remover o relatório' }).click();
  await expect(nutri.getByRole('status').filter({ hasText: 'Relatório removido.' })).toBeVisible();
  await expect(nutri.getByRole('button', { name: 'Enviar e ler com IA' })).toBeVisible();
});

test('Enter num campo numérico salva a avaliação e não importa (o arquivo escolhido não vai no FormData)', async ({ browser }) => {
  test.setTimeout(120_000);
  const nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.212.13', { viewport: { width: 1280, height: 900 } });
  await expect(nutri).toHaveURL(/\/painel$/);
  const importacoes: string[] = [];
  nutri.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/avaliacoes/importacoes')) importacoes.push(r.url());
  });
  await abrirNovaAvaliacao(nutri, PACIENTE);
  await nutri.getByLabel('Relatório da balança', { exact: true }).setInputFiles({ name: 'relatorio.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(5 * 1024 * 1024, 0x20) });
  await nutri.getByLabel('Peso (kg)').fill('70');
  await nutri.getByLabel('Altura (cm)').fill('170');
  // com a Bioimpedância, o % de gordura e o equipamento são obrigatórios (Plano 21): digitados à mão, sem a IA
  await nutri.getByLabel('% de gordura', { exact: true }).fill('25');
  await nutri.getByLabel('Equipamento', { exact: true }).fill('Balança E2E');
  await nutri.getByLabel('Altura (cm)').press('Enter');
  await expect(nutri.getByRole('status').filter({ hasText: 'Avaliação salva' })).toBeVisible({ timeout: 30_000 });
  expect(importacoes).toEqual([]);
});
