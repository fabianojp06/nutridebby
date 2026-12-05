import type { ComponentType } from 'react';
import { CartaoAgendaDoDia } from './agenda-dia';
import { CartaoAgendaResumo } from './agenda-resumo';
import { CartaoAniversariantes } from './aniversariantes';
import { CartaoAppSemana } from './app-semana';
import { CartaoAtalhos } from './atalhos';
import { CartaoCriterios } from './criterios';
import { CartaoDiarios } from './diarios';
import { CartaoDocumentosAguardando } from './documentos-aguardando';
import { CartaoHoje } from './hoje';
import { CartaoMensagens } from './mensagens';
import { CartaoOpinioesNovas } from './opinioes-novas';
import { CartaoPedidosDoTitular } from './pedidos-titular';
import { CartaoProxima } from './proxima';
import { CartaoSolicitacoes } from './solicitacoes';
import { CartaoTarefas } from './tarefas';

/**
 * Plano 28 (T1, RN-583): o componente de cada cartão do registro (`CARTOES_DO_INICIO`), pelo `id`. Plano novo acrescenta a
 * linha dele aqui e no registro; `cartoes.test.ts` confere que os dois têm os mesmos ids.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- cada cartão tipa os próprios dados; o registro devolve `unknown`
export const MAPA_DE_CARTOES: Record<string, ComponentType<{ dados: any; fuso: string }>> = {
  proxima: CartaoProxima,
  hoje: CartaoHoje,
  diarios: CartaoDiarios,
  'agenda-dia': CartaoAgendaDoDia,
  'app-semana': CartaoAppSemana,
  'agenda-resumo': CartaoAgendaResumo,
  criterios: CartaoCriterios,
  solicitacoes: CartaoSolicitacoes,
  aniversariantes: CartaoAniversariantes,
  tarefas: CartaoTarefas,
  mensagens: CartaoMensagens,
  'opinioes-novas': CartaoOpinioesNovas,
  'pedidos-titular': CartaoPedidosDoTitular,
  'documentos-aguardando': CartaoDocumentosAguardando,
  atalhos: CartaoAtalhos,
};
