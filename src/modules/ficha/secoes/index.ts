import type { SecaoDaFicha } from '../tipos';
import { secaoAnamneses } from './anamneses';
import { secaoAntropometria } from './antropometria';
import { secaoAtendimentos } from './atendimentos';
import { secaoConsultas } from './consultas';
import { secaoDocumentos } from './documentos';
import { secaoExames } from './exames';
import { secaoExamesEnviados } from './exames-enviados';
import { secaoFinanceiro } from './financeiro';
import { secaoGastoEnergetico } from './gasto-energetico';
import { secaoMensagens } from './mensagens';
import { secaoMetas } from './metas';
import { secaoPlanoAlimentar } from './plano-alimentar';
import { secaoQuestionarios } from './questionarios';
import { secaoRecordatorios } from './recordatorios';
import { secaoTarefas } from './tarefas';

/**
 * RN-277/RN-278: as seções do Início, na ordem da tela. Um plano novo pendura a sua com um arquivo em `secoes/` e UMA linha
 * no fim desta lista, sem reordenar as outras (spec §11).
 */
export const SECOES_DA_FICHA: readonly SecaoDaFicha[] = [
  secaoPlanoAlimentar,
  secaoAntropometria,
  secaoGastoEnergetico,
  secaoAnamneses,
  secaoAtendimentos,
  secaoExames,
  secaoExamesEnviados,
  secaoDocumentos,
  secaoFinanceiro, // Plano 20 (US-308)
  secaoMensagens, // Plano 25 (§4.4)
  secaoTarefas, // Plano 29 (RN-608)
  secaoQuestionarios,
  secaoRecordatorios, // Plano 27 PR 4: na ordem da spec (Questionários, Recordatórios, Metas)
  secaoMetas,
  secaoConsultas,
];
