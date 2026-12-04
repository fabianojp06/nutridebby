import { dataEHora } from '@/modules/questionarios/envios';
import { MSG_RESPOSTA as M } from '@/modules/questionarios/constantes';

/**
 * §6.2 (Hoje e "Meus questionários"): "Para a consulta de {dd/mm} às {hora}" no fuso do consultório (RN-557); sem consulta,
 * "Responda até {dd/mm}" (o prazo do envio avulso).
 */
export function quandoDoQuestionario(q: { consultaInicio: Date | null; expiraEm: Date }, fuso: string): string {
  if (q.consultaInicio) {
    const c = dataEHora(q.consultaInicio, fuso);
    return M.card.consulta(c.data.slice(0, 5), c.hora);
  }
  return M.card.ate(dataEHora(q.expiraEm, fuso).data.slice(0, 5));
}
