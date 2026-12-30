import { SECURITY_PATH } from '@/lib/caminhos-da-conta';

export type AcessoDoConsultorio = 'aberto' | 'so_exportar' | 'fechado';

/** Fora do layout do painel (o layout redirecionaria a página para ela mesma). */
export const EXPORTACAO_COMPLETA_PATH = '/conta/exportacao-completa';

/** E3-03: a tela "Plano e cobrança" (pagar, trocar de plano, histórico), também fora do layout do painel. */
export const PAGAMENTO_PATH = '/conta/pagamento';

/** Caminhos (por prefixo) que a nutricionista ainda acessa com a conta em "só exportar" (E3-03: e a tela de pagamento). */
export const ROTAS_DO_SO_EXPORTAR = [EXPORTACAO_COMPLETA_PATH, '/api/painel/exportacao-completa', SECURITY_PATH, PAGAMENTO_PATH] as const;

/** A suspensão manual vence sobre a assinatura (spec §6). */
export function acessoDoConsultorio(t: {
  status: string;
  assinaturaEstado: string;
  dadosEliminadosEm?: Date | null;
}): AcessoDoConsultorio {
  if (t.status === 'suspensa' || t.assinaturaEstado === 'encerrada' || t.dadosEliminadosEm) return 'fechado';
  if (t.assinaturaEstado === 'so_exportar') return 'so_exportar';
  return 'aberto';
}

/**
 * (integração, UC-11) A conta `encerrada` que ainda tem os dados (sem eliminação) e não foi suspensa pela admin: o acesso
 * segue `fechado`, mas a nutricionista abre a tela de pagamento (e a Segurança, para o 2FA) — paga, ela volta a `ativa`.
 */
export function soPagamento(t: { status: string; assinaturaEstado: string; dadosEliminadosEm?: Date | null }): boolean {
  return t.status !== 'suspensa' && t.assinaturaEstado === 'encerrada' && !t.dadosEliminadosEm;
}
