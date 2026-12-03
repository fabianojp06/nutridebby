import { MSG_METAS } from '@/modules/metas/constantes';

/**
 * Plano 27 (§6.2): as mensagens das ações das metas vão pela URL como códigos curtos (nunca o texto nem o título da meta,
 * RN-551) e voltam aqui para o texto da spec — `?meta=` na seção Metas, `?ok=`/`?erro=` no registro da meta.
 */
const P = MSG_METAS.painel;
const OK = { adicionada: P.adicionada, salva: P.salva, encerrada: P.encerrada } as const;
const ERRO = { nao_ativa: MSG_METAS.portal.naoAtiva, bloqueado: P.bloqueado } as const;

export function avisoDaMeta(codigo: unknown): { tipo: 'ok' | 'erro'; texto: string } | null {
  if (typeof codigo !== 'string') return null;
  if (Object.hasOwn(OK, codigo)) return { tipo: 'ok', texto: OK[codigo as keyof typeof OK] };
  if (Object.hasOwn(ERRO, codigo)) return { tipo: 'erro', texto: ERRO[codigo as keyof typeof ERRO] };
  return null;
}
