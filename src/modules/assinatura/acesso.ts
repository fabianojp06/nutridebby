import { SECURITY_PATH } from '@/lib/caminhos-da-conta';

export type AcessoDoConsultorio = 'aberto' | 'so_exportar' | 'fechado';

/** Fora do layout do painel (o layout redirecionaria a página para ela mesma). */
export const EXPORTACAO_COMPLETA_PATH = '/conta/exportacao-completa';

/** Caminhos (por prefixo) que a nutricionista ainda acessa com a conta em "só exportar". */
export const ROTAS_DO_SO_EXPORTAR = [EXPORTACAO_COMPLETA_PATH, '/api/painel/exportacao-completa', SECURITY_PATH] as const;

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
