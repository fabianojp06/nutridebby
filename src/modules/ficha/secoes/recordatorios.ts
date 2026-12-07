import { desc, eq } from 'drizzle-orm';
import { patients, recordatorios } from '@/db/schema';
import { MSG_RECORDATORIO } from '@/modules/recordatorio/constantes';
import type { SecaoDaFicha } from '../tipos';
import { LIMITE_DA_SECAO, resumoDasLinhas, totalJunto } from './comum';

const S = MSG_RECORDATORIO.inicio;

/**
 * Plano 27 (RN-555, §4.6, US-530): Recordatórios 24 h — "Recordatório" e o dia relatado; nunca um alimento nem a observação
 * (D14 do 18). O item abre o recordatório na aba Anamnese (a abertura, lá, é auditada); esta seção não grava trilha de
 * leitura (RN-544). Sem "No app": o paciente não vê o recordatório (QP-D16). `podeAdicionar: false` só com o paciente
 * bloqueado ou anonimizado — o arquivado grava (RN-540).
 */
export const secaoRecordatorios: SecaoDaFicha = {
  id: 'recordatorios',
  titulo: S.titulo,
  aba: 'anamnese/recordatorios',
  disponivel: () => true,
  async resumo(tx, patientId) {
    const linhas = await tx
      .select({ id: recordatorios.id, diaRelatado: recordatorios.diaRelatado, total: totalJunto() })
      .from(recordatorios)
      .where(eq(recordatorios.patientId, patientId))
      .orderBy(desc(recordatorios.diaRelatado), desc(recordatorios.createdAt), desc(recordatorios.id))
      .limit(LIMITE_DA_SECAO);
    const [p] = await tx.select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm }).from(patients).where(eq(patients.id, patientId));
    return {
      ...resumoDasLinhas(linhas, (r) => ({ id: r.id, rotulo: S.rotulo, data: r.diaRelatado, href: `anamnese/recordatorios/${r.id}` })),
      podeAdicionar: !!p && p.status !== 'bloqueado' && p.anonimizadoEm === null,
    };
  },
  adicionar: [{ grupo: 'avaliacoes', rotulo: MSG_RECORDATORIO.adicionar, destino: { href: 'anamnese/recordatorios/novo' } }],
};
