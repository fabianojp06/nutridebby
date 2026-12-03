/**
 * Rodada da T8a (I2, I5, M2): o envio com arquivo pelo script, comum ao painel (anexo da nutricionista) e ao app (foto do
 * paciente). Puro (cliente; o `fetch` entra como parâmetro nos testes).
 * - I2: o tamanho é conferido no aparelho antes de subir até 10 MB; um 413 sem JSON (o proxy cortou antes da rota) dá o
 *   mesmo texto de tamanho.
 * - M2: o `erro` da rota só é mostrado se estiver na lista fechada (`permitidos`, os textos da §6.2); fora dela, o genérico.
 * - A rede caída rejeita: quem chama embrulha em `seguraFalhaDeRede` (o texto volta).
 */
import { ANEXO_MAX_BYTES, type CodigoTextoFixo } from '@/modules/mensagens/constantes';

export type RespostaDoArquivo = { ok: true; textoFixo: CodigoTextoFixo | null } | { ok: false; erro: string; textoFixo: CodigoTextoFixo | null };

export async function enviarArquivo(o: {
  url: string;
  /** O nome do campo do arquivo na rota (`arquivo` no painel, `foto` no app). */
  campo: string;
  arquivo: File;
  texto: string;
  permitidos: readonly string[];
  textos: { tamanho: string; falha: string };
  buscar?: (url: string, init?: RequestInit) => Promise<Response>;
}): Promise<RespostaDoArquivo> {
  if (o.arquivo.size > ANEXO_MAX_BYTES) return { ok: false, erro: o.textos.tamanho, textoFixo: null };
  const corpo = new FormData();
  corpo.set('texto', o.texto);
  corpo.set(o.campo, o.arquivo, o.arquivo.name);
  corpo.set('js', '1');
  // `?js=1`: a rota responde JSON também no erro de tamanho, antes de ler o corpo
  const r = await (o.buscar ?? fetch)(`${o.url}?js=1`, { method: 'POST', body: corpo });
  const json = (await r.json().catch(() => null)) as { ok?: boolean; erro?: unknown; textoFixo?: CodigoTextoFixo | null } | null;
  const textoFixo = json?.textoFixo ?? null;
  if (r.ok && json?.ok) return { ok: true, textoFixo };
  if (r.status === 413 && !json) return { ok: false, erro: o.textos.tamanho, textoFixo: null };
  const erro = typeof json?.erro === 'string' && o.permitidos.includes(json.erro) ? json.erro : o.textos.falha;
  return { ok: false, erro, textoFixo };
}

/** I5: o arquivo do campo do formulário (o escolhido antes da hidratação, que o estado do campo não viu), se tiver conteúdo. */
export function arquivoDoFormulario(dados: FormData, campo: string): File | null {
  const f = dados.get(campo);
  return f instanceof File && f.size > 0 ? f : null;
}

/**
 * Onda final do PR 3 (revisor-interface M1): depois do upload que deu certo, a conversa refaz pela Server Action aguardada
 * (rodada da T8a, I3). Se ela falhar (a rede caiu nesse meio-tempo), o envio continua sendo sucesso: a mensagem já foi
 * gravada e aparece na próxima consulta da conversa — nunca "Não foi possível enviar" (que levaria a mandar de novo).
 */
export async function revalidarSemDerrubar(revalidar: () => Promise<unknown>): Promise<void> {
  try {
    await revalidar();
  } catch {
    // o envio já saiu; a lista chega na próxima consulta (ou ao recarregar)
  }
}
