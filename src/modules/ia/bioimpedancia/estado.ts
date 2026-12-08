import type { SituacaoAutorizacao } from '../autorizacao';
import { MSG_AUTORIZACAO, MSG_IA, type MotivoFalha } from '../constantes';
import type { SituacaoCotaIa } from '../cota';
import type { EstadoIaTenant } from '../modo';
import type { StatusTarefa } from '../constantes';
import { MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';

/**
 * Plano 21B (T8, US-640, §4.3): `iaNaLeituraBia` — o que o painel de leitura do relatório mostra, decidido na ordem da tabela
 * "Estado → o que a nutricionista vê" (a primeira linha que casa vence). Sem import de servidor; o servidor (`page.tsx`) a
 * calcula e passa o resultado por props (nenhum arquivo `'use client'` lê `LEITURA_BIOIMPEDANCIA`, LB-D39).
 */
export type PendenteDoPaciente = { tarefaId: string; criadoEm: string; status: StatusTarefa; motivo: MotivoFalha | null };
export type IaNaLeituraBia =
  | { tipo: 'nada' }
  | { tipo: 'aviso'; texto: string; /** o aviso do aditivo traz o link para Configurações */ linkConfiguracoes?: boolean }
  | { tipo: 'pendente'; pendente: PendenteDoPaciente }
  | { tipo: 'envio'; avisoDaCota: string | null };

export type EntradaDoEstado = {
  /** `leituraBiaLiberada()`, lida no servidor. */
  liberada: boolean;
  estadoIa: EstadoIaTenant;
  /** O aditivo do consultório atende `IA_BIA_ADITIVO_VERSAO_MIN` (1.3)? */
  aditivoBiaOk: boolean;
  pacienteBloqueadoOuAnonimizado: boolean;
  situacao: SituacaoAutorizacao;
  menorDeIdade: boolean;
  cota: SituacaoCotaIa | null;
  pendente: PendenteDoPaciente | null;
};

export function iaNaLeituraBia(p: EntradaDoEstado): IaNaLeituraBia {
  const aviso = (texto: string, extra: { linkConfiguracoes?: boolean } = {}): IaNaLeituraBia => ({ tipo: 'aviso', texto, ...extra });
  if (!p.liberada) return { tipo: 'nada' }; // 1
  if (p.estadoIa === 'ausente' || p.estadoIa === 'nao_ativada') return { tipo: 'nada' }; // 2
  if (p.estadoIa === 'suspensa') return { tipo: 'nada' }; // 3
  if (p.estadoIa === 'nao_liberada') return aviso(MSG_IA.naoLiberada); // 4
  if (p.estadoIa === 'emergencia' || p.estadoIa === 'sem_retencao') return aviso(MSG_IA.indisponivel); // 5
  if (p.estadoIa === 'aditivo_desatualizado') return aviso(MSG_IA.aditivoDesatualizado); // 6
  if (!p.aditivoBiaOk) return aviso(MSG_LEITURA_BIA.aditivoBia, { linkConfiguracoes: true }); // 7
  if (p.pacienteBloqueadoOuAnonimizado) return { tipo: 'nada' }; // 8
  const s = p.situacao;
  if (s.tipo === 'nunca') return aviso(MSG_IA.semAutorizacao); // 9
  if (s.tipo === 'retirada') return aviso(MSG_IA.retirouAutorizacao); // 10
  if (s.tipo === 'versao_antiga') return aviso(MSG_AUTORIZACAO.versaoAntiga(s.versao)); // 11
  if (s.tipo === 'outro_destino') return aviso(MSG_AUTORIZACAO.destinoTrocado(s.destino)); // 12
  if (!s.usos.includes('leitura_bioimpedancia')) return aviso(MSG_LEITURA_BIA.semUsoBia); // 13
  if (p.menorDeIdade) return aviso(MSG_LEITURA_BIA.menorDeIdade); // 14
  if (p.cota?.nivel === 'esgotada') return aviso(MSG_IA.cotaAcabou); // 15
  if (p.pendente) return { tipo: 'pendente', pendente: p.pendente }; // 16
  return { tipo: 'envio', avisoDaCota: p.cota?.nivel === 'aviso' ? MSG_IA.aviso80 : null }; // 17 e 18
}
