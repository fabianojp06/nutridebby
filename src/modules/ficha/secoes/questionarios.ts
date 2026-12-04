import { and, desc, eq } from 'drizzle-orm';
import { patients, questionarioEnvios } from '@/db/schema';
import { ENVIO_VISIVEL, impedimentoDoPaciente, MSG_ENVIO } from '@/modules/questionarios/constantes';
import type { SecaoDaFicha } from '../tipos';
import { diaNoFuso, LIMITE_DA_SECAO, noAppPor, resumoDasLinhas, totalJunto } from './comum';

const S = MSG_ENVIO.secao;

/**
 * Plano 27 (RN-555, §4.6): Questionários — "Questionário", o dia do envio e a situação; nunca o nome do modelo
 * ("Questionário gestante" diz uma condição, D14 do 18), nem as respostas. O item abre o envio na aba Anamnese ›
 * Questionários (a abertura, lá, é auditada); esta seção não grava trilha de leitura (RN-530). `podeAdicionar: false` com o
 * paciente arquivado, bloqueado, anonimizado ou sem e-mail (contrato de `ficha/tipos.ts`). O "No app" conta os envios
 * abertos com o mesmo filtro do portal (`ENVIO_VISIVEL`, RN-556).
 */
export const secaoQuestionarios: SecaoDaFicha = {
  id: 'questionarios',
  titulo: S.titulo,
  aba: 'anamnese/questionarios',
  disponivel: () => true,
  async resumo(tx, patientId, fuso) {
    const linhas = await tx
      .select({ id: questionarioEnvios.id, situacao: questionarioEnvios.situacao, enviadoEm: questionarioEnvios.enviadoEm, total: totalJunto() })
      .from(questionarioEnvios)
      .where(eq(questionarioEnvios.patientId, patientId))
      .orderBy(desc(questionarioEnvios.enviadoEm), desc(questionarioEnvios.createdAt))
      .limit(LIMITE_DA_SECAO);
    const [p] = await tx.select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm, email: patients.email }).from(patients).where(eq(patients.id, patientId));
    return {
      ...resumoDasLinhas(linhas, (e) => ({
        id: e.id,
        rotulo: S.rotulo,
        data: diaNoFuso(e.enviadoEm, fuso),
        situacao: S.situacao[e.situacao],
        href: `anamnese/questionarios/${e.id}`,
      })),
      podeAdicionar: !!p && impedimentoDoPaciente(p) === null,
    };
  },
  adicionar: [{ grupo: 'avaliacoes', rotulo: S.adicionar, destino: { href: 'anamnese/questionarios#enviar' } }],
  // RN-556: o que `questionariosAbertosDoPaciente` devolve — os envios abertos (ENVIO_VISIVEL), sem teto (a lista é toda)
  noApp: noAppPor(questionarioEnvios, questionarioEnvios.id, (patientId) => and(eq(questionarioEnvios.patientId, patientId), ENVIO_VISIVEL(new Date()))),
};
