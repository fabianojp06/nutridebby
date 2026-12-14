import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { entrarComo } from './helpers';
import { criarPacientePeloFormulario } from './pacientes-form';

// Plano 21 (P21-08, US-330 a US-338, CS-330): a avaliação física de ponta a ponta no painel. Bloco de IP deste spec (o
// limite de login é por IP): 10.9.21.1 a 10.9.21.9 — a avaliação com dobras só com o teclado, do "Peso" ao "Salvar
// avaliação", a 1280 e a 360 px; 10.9.21.10 a 10.9.21.19 — bioimpedância com o laudo PDF sintético, a foto PNG sintética
// com a concordância, "Ver fotos", a edição com justificativa e "Versões anteriores", e a exclusão da avaliação com os
// arquivos. Só arquivos sintéticos (C-338): nenhuma foto de gente.
const NUTRI = { email: 'nutri-e2e@nutridebby.test', senha: 'Nutri2026segura' };
test.describe.configure({ mode: 'serial' });

const sufixo = Date.now().toString(36);

/** Tab até o alvo ter o foco (só o teclado; o limite evita laço infinito se o alvo sair da ordem de tabulação). */
async function tabAte(page: Page, alvo: Locator, max = 80): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (await alvo.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(alvo).toBeFocused();
}

test.describe('avaliação com dobras só com o teclado (CS-330)', () => {
  let nutri: Page;
  let prontuario = '';

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    // aquecimento: o 1º login contra o `next start` recém-subido ficou em /entrar ("destination stream closed early") nas
    // rodadas 1 e 2 da P21-08 — abre /entrar uma vez antes e tolera uma segunda tentativa do login
    const aquecer = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '10.9.21.2' } });
    const pagina = await aquecer.newPage();
    await pagina.goto('/entrar', { waitUntil: 'networkidle' });
    await expect(pagina.getByRole('button', { name: 'Entrar' })).toBeVisible();
    await aquecer.close();
    for (let tentativa = 1; ; tentativa++) {
      nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.21.1', { viewport: { width: 1280, height: 900 } });
      try {
        await expect(nutri).toHaveURL(/\/painel$/, { timeout: 15_000 });
        break;
      } catch (e) {
        await nutri.context().close();
        if (tentativa >= 2) throw e;
      }
    }
    // mulher de 35 anos na data da avaliação (JP 3 dobras com 20/20/20 mm = 24,44, como em pacientes.spec)
    prontuario = await criarPacientePeloFormulario(nutri, { nome: `Teclado ${sufixo}`, email: `teclado-${sufixo}@nutridebby.test`, nascimento: '1991-03-10' });
  });
  test.afterAll(async () => {
    await nutri?.context().close();
  });

  for (const [largura, data, dataNaTela] of [
    [1280, '2026-09-01', '01/09/2026'],
    [360, '2026-09-02', '02/09/2026'],
  ] as const) {
    test(`a ${largura} px: do "Peso" ao "Salvar avaliação" sem mouse — abre "Composição corporal", escolhe Dobras e o protocolo e preenche as 3 dobras`, async () => {
      await nutri.setViewportSize({ width: largura, height: 900 });
      await nutri.goto(`${prontuario}/antropometria`);
      await nutri.getByLabel('Data da avaliação').fill(data);

      const k = nutri.keyboard;
      await nutri.getByLabel('Peso (kg)').focus();
      await k.type('70');
      await tabAte(nutri, nutri.getByLabel('Altura (cm)'));
      await k.type('175');
      // a seção fechada abre pelo <summary> com o Enter
      const composicao = nutri.locator('summary', { hasText: 'Composição corporal' });
      await tabAte(nutri, composicao);
      await k.press('Enter');
      await expect(nutri.locator('#secao-composicao')).toHaveAttribute('open', '');
      // o grupo "Método": o Tab entra no radio marcado ("Nenhum") e a seta escolhe o próximo ("Dobras cutâneas")
      await tabAte(nutri, nutri.getByRole('radio', { name: 'Nenhum', exact: true }));
      await k.press('ArrowRight');
      await expect(nutri.getByRole('radio', { name: 'Dobras cutâneas', exact: true })).toBeChecked();
      // o protocolo: sem nenhum marcado, o Tab entra no primeiro; o espaço marca
      const jp3 = nutri.getByRole('radio', { name: 'Jackson, Pollock e Ward, 3 dobras (1980)', exact: true });
      await tabAte(nutri, jp3);
      await k.press('Space');
      await expect(jp3).toBeChecked();
      for (const dobra of ['Tríceps', 'Supra-ilíaca', 'Coxa']) {
        await tabAte(nutri, nutri.getByLabel(dobra, { exact: true }));
        await k.type('20');
      }
      await expect(nutri.getByText('% de gordura: 24,44')).toBeVisible();
      const salvar = nutri.getByRole('button', { name: 'Salvar avaliação' });
      await tabAte(nutri, salvar);
      await k.press('Enter');

      await expect(nutri.getByRole('status').filter({ hasText: /^Avaliação salva\./ })).toBeVisible();
      // o foco volta ao h2 "Nova avaliação" (spec §7)
      await expect(nutri.getByRole('heading', { name: 'Nova avaliação', level: 2 })).toBeFocused();
      const linha = nutri.getByRole('row', { name: new RegExp(dataNaTela) });
      await expect(linha).toContainText('22,86');
      await expect(linha).toContainText('24,44');
    });
  }
});

test.describe('bioimpedância, laudo, foto, edição com versão e exclusão (US-333, US-337, US-338)', () => {
  let nutri: Page;
  let prontuario = '';
  const DATA = '03/09/2026';
  const JUSTIFICATIVA = 'Peso corrigido após nova pesagem';
  // laudo PDF e foto PNG sintéticos (C-338)
  const LAUDO = Buffer.from('%PDF-1.4\n% laudo sintetico do equipamento\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1');
  const foto = () => sharp({ create: { width: 300, height: 450, channels: 3, background: '#8fa3b8' } }).png().toBuffer();

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.21.10', { viewport: { width: 1280, height: 900 } });
    await expect(nutri).toHaveURL(/\/painel$/);
    prontuario = await criarPacientePeloFormulario(nutri, { nome: `Bioimpedância ${sufixo}`, email: `bia-${sufixo}@nutridebby.test`, nascimento: '1988-06-15' });
  });
  test.afterAll(async () => {
    await nutri?.context().close();
  });

  const detalhe = () => nutri.getByRole('heading', { name: `Avaliação de ${DATA}`, level: 2 });
  async function abrirDetalhe() {
    await nutri.goto(`${prontuario}/antropometria`);
    await nutri.getByRole('link', { name: `Abrir a avaliação de ${DATA}` }).click();
    await expect(detalhe()).toBeVisible();
  }

  test('registra a bioimpedância com o equipamento e a observação', async () => {
    await nutri.goto(`${prontuario}/antropometria`);
    await nutri.getByLabel('Data da avaliação').fill('2026-09-03');
    await nutri.getByLabel('Peso (kg)').fill('70');
    await nutri.getByLabel('Altura (cm)').fill('165');
    await nutri.locator('summary', { hasText: 'Composição corporal' }).click();
    await nutri.getByRole('radio', { name: 'Bioimpedância', exact: true }).check();
    await nutri.getByLabel('% de gordura', { exact: true }).fill('25');
    await nutri.getByLabel('Massa gorda (kg)').fill('17,5');
    await nutri.getByLabel('Equipamento', { exact: true }).fill('InBody 270');
    await nutri.getByRole('radio', { name: 'Sim', exact: true }).check();
    await nutri.locator('summary', { hasText: 'Observação' }).click();
    await nutri.getByLabel('Observação (opcional)').fill('Avaliação feita pela manhã.');
    await nutri.getByRole('button', { name: 'Salvar avaliação' }).click();
    await expect(nutri.getByRole('status').filter({ hasText: /^Avaliação salva\./ })).toBeVisible();
    const linha = nutri.getByRole('row', { name: new RegExp(DATA) });
    await expect(linha).toContainText('25,00');
    await expect(linha).toContainText('Bioimpedância');

    await abrirDetalhe();
    await expect(nutri.getByText('InBody 270')).toBeVisible();
    await expect(nutri.getByText('Avaliação feita pela manhã.')).toBeVisible();
  });

  test('anexa o laudo PDF do equipamento e inclui a foto PNG com a concordância (sem ela, recusa)', async () => {
    await abrirDetalhe();
    // laudo do equipamento
    await nutri.getByRole('button', { name: 'Incluir anexo' }).click();
    await nutri.getByLabel('Arquivo (PDF, JPEG ou PNG)').setInputFiles({ name: 'laudo.pdf', mimeType: 'application/pdf', buffer: LAUDO });
    await nutri.getByLabel('Anexar laudo do equipamento').check();
    await nutri.getByRole('button', { name: 'Enviar' }).click();
    await expect(nutri.getByRole('status').filter({ hasText: 'Laudo anexado.' })).toBeVisible();
    await expect(nutri.getByText(/^Laudo do equipamento · PDF · /)).toBeVisible();
    await expect(nutri.getByRole('link', { name: 'Abrir o laudo do equipamento' })).toBeVisible();

    // foto: sem a concordância, recusada; com ela, incluída
    await nutri.getByRole('button', { name: 'Incluir foto' }).click();
    await nutri.getByLabel('Posição', { exact: true }).selectOption('frente');
    await nutri.getByLabel('Foto (JPEG ou PNG)').setInputFiles({ name: 'sintetica.png', mimeType: 'image/png', buffer: await foto() });
    await nutri.getByRole('button', { name: 'Enviar' }).click();
    await expect(nutri.getByText('Confirme que o paciente concordou com as fotos.')).toBeVisible();
    await nutri.getByLabel('O paciente concordou com as fotos desta avaliação.').check();
    await nutri.getByRole('button', { name: 'Enviar' }).click();
    await expect(nutri.getByRole('status').filter({ hasText: 'Foto incluída.' })).toBeVisible();
    // a foto foi convertida para JPEG (sem metadados): a linha diz Frente, nunca o nome do arquivo
    await expect(nutri.getByText(/^Foto — Frente · /)).toBeVisible();
    await expect(nutri.getByText('sintetica.png')).toHaveCount(0);

    // a lista mostra a contagem
    await nutri.goto(`${prontuario}/antropometria`);
    await expect(nutri.getByRole('row', { name: new RegExp(DATA) })).toContainText('1 foto, 1 anexo');
  });

  test('"Ver fotos" mostra a foto com o texto alternativo', async () => {
    await abrirDetalhe();
    await nutri.getByRole('link', { name: 'Ver fotos' }).click();
    await expect(nutri.getByRole('heading', { name: `Fotos da avaliação de ${DATA}`, level: 2 })).toBeVisible();
    const img = nutri.getByRole('img', { name: `Foto de frente, avaliação de ${DATA}` });
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  });

  test('edita o peso com justificativa; "Versões anteriores" mostra a versão 1 com a justificativa e a mudança', async () => {
    await abrirDetalhe();
    await nutri.getByRole('link', { name: 'Editar' }).click();
    await expect(nutri.getByRole('heading', { name: `Editar a avaliação de ${DATA}`, level: 2 })).toBeVisible();
    await nutri.getByLabel('Peso (kg)').fill('71');
    await nutri.getByLabel('Justificativa da alteração').fill(JUSTIFICATIVA);
    await nutri.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(detalhe()).toBeVisible();
    await expect(nutri.getByRole('status').filter({ hasText: 'Avaliação alterada. A versão anterior foi guardada.' })).toBeVisible();

    await nutri.getByRole('link', { name: 'Versões anteriores' }).click();
    await expect(nutri.getByRole('heading', { name: `Versões anteriores da avaliação de ${DATA}`, level: 2 })).toBeVisible();
    await expect(nutri.getByRole('heading', { name: /^Versão 1 · /, level: 3 })).toBeVisible();
    await expect(nutri.getByText(`Justificativa: ${JUSTIFICATIVA}`)).toBeVisible();
    await expect(nutri.getByText('Peso: 70,00 → 71,00')).toBeVisible();
  });

  test('exclui a avaliação com a foto e o laudo: some da lista, com "Avaliação excluída."', async () => {
    await abrirDetalhe();
    nutri.once('dialog', (d) => void d.accept()); // ConfirmarBotao usa window.confirm
    await nutri.getByRole('button', { name: 'Excluir avaliação' }).click();
    await expect(nutri).toHaveURL(new RegExp(`${prontuario}/antropometria\\?ok=excluida$`));
    await expect(nutri.getByRole('status').filter({ hasText: 'Avaliação excluída.' })).toBeVisible();
    await expect(nutri.getByRole('row', { name: new RegExp(DATA) })).toHaveCount(0);
    await expect(nutri.getByText('Nenhuma avaliação registrada.')).toBeVisible();
  });
});

// Plano 21 (T11/T12, RN-356 a RN-363): o gasto energético. IP 10.9.21.20. O caso feliz usa o Mifflin; as fórmulas ligadas em
// 13/12/2026 (Katch-McArdle, EER, Tinsley, atividades) não mudam estes passos, e o caso feliz delas entra em outro PR (AF-D67).
// NÃO rodado (sem runner de e2e na sessão): conferir no CI.
test.describe('gasto energético: Mifflin salvo com objetivo, filtro Atleta e "Cálculos salvos" (US-343, US-345)', () => {
  let nutri: Page;
  let prontuario = '';

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    nutri = await entrarComo(browser, NUTRI.email, NUTRI.senha, '10.9.21.20', { viewport: { width: 1280, height: 900 } });
    await expect(nutri).toHaveURL(/\/painel$/);
    prontuario = await criarPacientePeloFormulario(nutri, { nome: `Gasto ${sufixo}`, email: `gasto-${sufixo}@nutridebby.test`, nascimento: '1985-02-20' });
  });
  test.afterAll(async () => {
    await nutri?.context().close();
  });

  test('sem avaliação: o estado vazio tem o link "Registrar avaliação" e a tabela mostra as fórmulas liberadas', async () => {
    await nutri.goto(`${prontuario}/gasto-energetico`);
    await expect(nutri.getByRole('link', { name: 'Registrar avaliação' })).toBeVisible();
    await expect(nutri.getByRole('table', { name: 'Comparação das fórmulas' })).toBeVisible();
    await expect(nutri.getByRole('rowheader', { name: 'Mifflin-St Jeor (1990)' })).toBeVisible();
  });

  test('o filtro "Atleta" troca as linhas sem recarregar e sem perder o que foi digitado', async () => {
    await nutri.getByLabel('Peso (kg)').fill('76');
    await nutri.getByRole('radio', { name: 'Atleta', exact: true }).check();
    await expect(nutri.getByRole('rowheader', { name: 'Mifflin-St Jeor (1990)' })).toHaveCount(0);
    await expect(nutri.getByRole('status').filter({ hasText: 'A fórmula marcada não é desta lista e foi desmarcada.' })).toBeVisible();
    await expect(nutri.getByLabel('Peso (kg)')).toHaveValue('76');
    await nutri.getByRole('radio', { name: 'Adulto', exact: true }).check();
    await expect(nutri.getByRole('rowheader', { name: 'Mifflin-St Jeor (1990)' })).toBeVisible();
  });

  test('salva Mifflin com o objetivo: "Cálculos salvos" mostra o nome com o ano e o objetivo', async () => {
    await nutri.getByLabel('Altura (cm)').fill('172');
    await nutri.getByLabel('Fator de atividade').fill('1,40');
    await nutri.getByRole('radio', { name: 'Usar: Mifflin-St Jeor (1990)' }).check();
    await nutri.locator('summary', { hasText: 'Energia para o objetivo' }).click();
    await nutri.getByLabel('Peso desejado (kg)').fill('70');
    await nutri.getByLabel('Prazo (dias)').fill('90');
    await expect(nutri.getByText(/Energia para chegar a 70,00 kg em 90 dias: \d+ kcal\/dia \(estimativa\)/)).toBeVisible();
    await nutri.getByRole('button', { name: 'Salvar cálculo' }).click();
    await expect(nutri.getByRole('status').filter({ hasText: /^Cálculo salvo: TMB \d+ kcal, GET \d+ kcal\.$/ })).toBeVisible();
    const salvos = nutri.getByRole('region', { name: 'Cálculos salvos' });
    await expect(salvos.getByRole('cell', { name: 'Mifflin-St Jeor (1990)' })).toBeVisible();
    await expect(salvos.getByText(/Energia para chegar a 70,00 kg em 90 dias/)).toBeVisible();
  });
});
