import { and, desc, eq } from 'drizzle-orm';
import { metasPaciente, patients } from '@/db/schema';
import { META_VISIVEL, metaTerminada, MSG_METAS } from '@/modules/metas/constantes';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import type { SecaoDaFicha } from '../tipos';
import { LIMITE_DA_SECAO, noAppPor, resumoDasLinhas, totalJunto } from './comum';

const S = MSG_METAS.inicio;

/**
 * Plano 27 (RN-555, §4.6, US-530): Metas — "Meta", o dia do início e a situação ("Ativa", "Terminou", "Alcançada",
 * "Encerrada"); nunca o título da meta ("Perder 5 kg" diz uma condição, D14 do 18). O item abre o registro da meta (a
 * abertura, lá, é auditada); esta seção não grava trilha de leitura (RN-548, QP-D57). "Ver todos" vai à seção Metas da aba
 * Plano alimentar. `podeAdicionar: false` com o paciente arquivado, bloqueado ou anonimizado (contrato de `ficha/tipos.ts`).
 * O "No app" conta as metas que o app mostra, com o mesmo filtro do portal (`META_VISIVEL`, RN-556).
 */
export const secaoMetas: SecaoDaFicha = {
  id: 'metas',
  titulo: S.titulo,
  aba: 'plano-alimentar',
  verTodos: (patientId) => `/painel/pacientes/${patientId}/plano-alimentar#metas-titulo`,
  disponivel: () => true,
  async resumo(tx, patientId, fuso) {
    const linhas = await tx
      .select({ id: metasPaciente.id, situacao: metasPaciente.situacao, inicio: metasPaciente.inicio, fim: metasPaciente.fim, total: totalJunto() })
      .from(metasPaciente)
      .where(eq(metasPaciente.patientId, patientId))
      .orderBy(desc(metasPaciente.inicio), desc(metasPaciente.createdAt), desc(metasPaciente.id))
      .limit(LIMITE_DA_SECAO);
    const [p] = await tx.select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm }).from(patients).where(eq(patients.id, patientId));
    const hoje = hojeNoFuso(fuso);
    return {
      ...resumoDasLinhas(linhas, (m) => ({
        id: m.id,
        rotulo: S.rotulo,
        data: m.inicio,
        situacao: metaTerminada(m, hoje) ? S.situacoes.terminou : S.situacoes[m.situacao],
        href: `plano-alimentar/metas/${m.id}`,
      })),
      podeAdicionar: !!p && p.status === 'ativo' && p.anonimizadoEm === null,
    };
  },
  adicionar: [{ grupo: 'prescricoes', rotulo: S.rotulo, destino: { href: 'plano-alimentar#nova-meta' } }],
  // RN-556: o que o card "Metas de hoje" e /p/metas mostram — as metas `ativa` dentro do período (META_VISIVEL)
  noApp: noAppPor(metasPaciente, metasPaciente.id, (patientId) => and(eq(metasPaciente.patientId, patientId), META_VISIVEL())),
};
