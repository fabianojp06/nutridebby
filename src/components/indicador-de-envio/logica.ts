/**
 * Indicador de envio (26/12/2026): a lógica pura, sem DOM de verdade (testável com objetos de mentira). Toda ação de formulário
 * do sistema (salvar, criar, enviar, publicar…) mostra um indicador girando no botão que a disparou enquanto ela roda, em vez de
 * só deixar o botão apagado. O componente (`indicador-de-envio.tsx`) liga isto ao documento inteiro, então telas novas já nascem
 * com o indicador; o CSS (`globals.css`) desenha o arco a partir do atributo `data-enviando`.
 */
export const ENVIANDO = 'data-enviando';
/** Quem já desenha o próprio indicador (com texto, como "Criando o plano…") marca o botão com isto e fica de fora. */
export const CARGA_PROPRIA = 'data-carga-propria';
/** Rede de segurança: se nada avisar o fim do envio, o indicador some sozinho (uma ação do sistema não passa disso). */
export const LIMITE_MS = 90_000;
/** O `formdata` tem de vir logo depois do `submit` do mesmo formulário (é o mesmo clique). */
export const JANELA_MS = 2_000;

type Formulario = { method?: string; getAttribute(nome: string): string | null };
type Elemento = { hasAttribute(nome: string): boolean; setAttribute(nome: string, v: string): void; removeAttribute(nome: string): void };

/** Ação de formulário do React/Next (função ou server action), não busca nem filtro por GET. */
export function ehEnvioDeAcao(form: Formulario): boolean {
  const acao = form.getAttribute('action') ?? '';
  return acao.startsWith('javascript:') || (form.method ?? '').toLowerCase() === 'post';
}

/** O botão que mostra o indicador: o que disparou o envio; sem ele, o primeiro botão de enviar do formulário. */
export function botaoDoEnvio<B extends Elemento>(submitter: B | null, primeiroDoFormulario: B | null): B | null {
  const botao = submitter ?? primeiroDoFormulario;
  return botao && !botao.hasAttribute(CARGA_PROPRIA) ? botao : null;
}

export function marcar(botao: Elemento): void {
  botao.setAttribute(ENVIANDO, 'true');
  botao.setAttribute('aria-busy', 'true');
}
export function desmarcar(botao: Elemento): void {
  botao.removeAttribute(ENVIANDO);
  botao.removeAttribute('aria-busy');
}
