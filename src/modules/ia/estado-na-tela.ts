import type { SituacaoAutorizacao } from './autorizacao';
import { MSG_FALHA, MSG_IA, type MotivoFalha } from './constantes';
import type { SituacaoCotaIa } from './cota';
import type { EstadoIaTenant } from './modo';

/**
 * Plano 21B (T8, spec §4.3): a base do "o que a nutricionista vê" de cada estado do consultório, do paciente e da cota —
 * extraída de `exames/ia-exame.tsx` (que a reexporta) para o painel da balança (`bioimpedancia/estado.ts`) e a leitura de
 * exame não divergirem. Sem import de servidor: só tipos e as constantes de texto.
 */
/** O que a IA pode fazer em cada exame: pedir a leitura, ou não, com o aviso (texto da spec) ou sem nada. */
export type IaNoExame = { podePedir: true; aviso: null } | { podePedir: false; aviso: string | null };

/**
 * O motivo de não poder pedir a IA agora (consultório ou paciente). US-101: antes de ativar, os botões não aparecem e
 * nenhum aviso sai nos exames (revisão da T13: o "indisponível" é só do IA_DESLIGADA, §5.9). `nao_liberada` mantém o
 * aviso da R7 (decisão pendente do dono). Plano 14A (D8, D9): o motivo do paciente vem da autorização (US-105: sem
 * autorização vigente ou retirada) e a falta da retenção aceita (zero, ou 30 dias na Anthropic direta — A-D27) cai no "indisponível".
 */
export function iaNoExame(p: { estadoIa: EstadoIaTenant; motivo: MotivoFalha | null; situacao: SituacaoAutorizacao; cota: SituacaoCotaIa | null }): IaNoExame {
  if (p.estadoIa === 'nao_ativada') return { podePedir: false, aviso: null };
  const aviso =
    p.estadoIa === 'emergencia' || p.estadoIa === 'sem_retencao' ? MSG_IA.indisponivel
    : p.estadoIa === 'nao_liberada' ? MSG_IA.naoLiberada
    : p.estadoIa === 'aditivo_desatualizado' ? MSG_IA.aditivoDesatualizado
    : p.motivo === 'sem_autorizacao' ? (p.situacao.tipo === 'retirada' ? MSG_IA.retirouAutorizacao : MSG_IA.semAutorizacao)
    : p.motivo ? MSG_FALHA[p.motivo]
    : p.cota?.nivel === 'esgotada' ? MSG_IA.cotaAcabou
    : null;
  return aviso === null ? { podePedir: true, aviso: null } : { podePedir: false, aviso };
}
