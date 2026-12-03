import { MSG_ENVIO as M } from '@/modules/questionarios/constantes';
import { dataEHora, type EnvioNaLista } from '@/modules/questionarios/envios';

/**
 * Plano 27 (§6.2): as mensagens das ações "Enviar", "Cancelar envio" e "Reenviar" vão pela URL como códigos curtos (nunca o
 * texto, nem nome de modelo — RN-551) e voltam aqui para o texto da spec. Sucesso: `enviado` (o envio e o reenvio, "o mesmo
 * do envio") e `cancelado`; o resto é erro (a recusa do módulo, `EnvioError`).
 */
const ERROS = {
  respondido: M.jaRespondido,
  fechado: M.naoAberto,
  arquivado: M.arquivado,
  bloqueado: M.bloqueado,
  sem_email: M.semEmail,
  modelo: M.modeloNaoEncontrado,
  consulta: M.consultaJaTem,
  consulta_invalida: M.consultaInvalida,
} as const;
export type CodigoDeErro = keyof typeof ERROS;

/** O código do primeiro erro conhecido (`EnvioError.erros`); desconhecido → `fechado`. */
export function codigoDoErro(erros: Record<string, string>): CodigoDeErro {
  for (const texto of Object.values(erros)) {
    const achado = (Object.keys(ERROS) as CodigoDeErro[]).find((c) => ERROS[c] === texto);
    if (achado) return achado;
  }
  return 'fechado';
}

/** O aviso do topo para o código da URL (só os conhecidos); `primeiroNome` = quem recebe ("Ana recebe o link…"). */
export function avisoDoQuestionario(codigo: unknown, primeiroNome: string): { tipo: 'ok' | 'erro'; texto: string } | null {
  if (codigo === 'enviado') return { tipo: 'ok', texto: M.enviado(primeiroNome) };
  if (codigo === 'cancelado') return { tipo: 'ok', texto: M.cancelado };
  if (typeof codigo === 'string' && Object.hasOwn(ERROS, codigo)) return { tipo: 'erro', texto: ERROS[codigo as CodigoDeErro] };
  return null;
}

/** §6.2: a situação do envio em texto (nunca só cor) — a lista e a tela do envio. */
export function situacaoNaLista(e: Pick<EnvioNaLista, 'situacao' | 'expiraEm' | 'respondidoEm'>, fuso: string): string {
  if (e.situacao === 'enviado') {
    const v = dataEHora(e.expiraEm, fuso);
    return M.situacao.enviado(v.data, v.hora);
  }
  if (e.situacao === 'respondido') return M.situacao.respondido(dataEHora(e.respondidoEm ?? e.expiraEm, fuso).data);
  return e.situacao === 'expirado' ? M.situacao.expirado : M.situacao.cancelado;
}
