import { expect, type Locator, type Page } from '@playwright/test';

// Os caminhos do editor do plano (tela nova, 31/12/2026): a configuração, as refeições e os painéis abrem e fecham, e as ações
// menos usadas ficam nos menus "⋯". Cada helper deixa aberto, sem fechar o que já está.
type Escopo = Page | Locator;

async function deixarAberto(botao: Locator) {
  if ((await botao.getAttribute('aria-expanded')) !== 'true') await botao.click();
  await expect(botao).toHaveAttribute('aria-expanded', 'true');
}

/** "Configurar": modo, título, meta, macronutrientes e "Mostrar calorias ao paciente". */
export const abrirConfiguracao = (page: Page) => deixarAberto(page.getByRole('button', { name: 'Configurar', exact: true }));

/** O "⋯" do alto: "Salvar como modelo" e "Descartar rascunho". */
export const abrirMenuDoPlano = (page: Page) => deixarAberto(page.getByRole('button', { name: 'Mais ações do plano' }));

/** Abre a refeição pelo nome (o cabeçalho dela é o botão). */
export const abrirRefeicao = (page: Page, nome: string) => deixarAberto(page.getByRole('region', { name: nome, exact: true }).getByRole('heading', { level: 2 }).getByRole('button'));

/** Um painel do rodapé da refeição, já aberta. */
export const abrirPainel = (page: Page, nome: string, painel: 'Nome, horário e dias' | 'Receita' | 'Observação') =>
  deixarAberto(page.getByRole('region', { name: nome, exact: true }).getByRole('button', { name: new RegExp(`^${painel}`) }));

/** O "⋯" do alimento ou da refeição ("Mais ações de …"). */
export const abrirMenuDe = (escopo: Escopo, nome: string) => deixarAberto(escopo.getByRole('button', { name: `Mais ações de ${nome}`, exact: true }));
