import { BotaoLink } from '@/components/ui/botao';
import { MSG_RESPOSTA as M } from '@/modules/questionarios/constantes';
import type { QuestionarioAberto } from '@/modules/questionarios/paciente';
import { quandoDoQuestionario } from '../questionarios/quando';

/**
 * §4.7 / QP-D41 (US-523): o card "Questionário para responder", um só, no topo de Hoje. Com um envio aberto, a data da
 * consulta e "Responder agora"; com mais de um, a contagem e "Ver questionários". Só id e datas (sem `auditRead`, RN-530);
 * os links levam a telas que gravam a leitura: sem prefetch. Borda da marca (§7).
 */
export function CardQuestionario({ abertos, fuso }: { abertos: QuestionarioAberto[]; fuso: string }) {
  if (abertos.length === 0) return null;
  const [um] = abertos;
  return (
    <section aria-labelledby="card-questionario" className="space-y-3 rounded-2xl border-2 border-marca bg-cartao p-4">
      <h2 id="card-questionario" className="font-portal-titulo text-lg font-bold">{M.card.titulo}</h2>
      {abertos.length === 1 ? (
        <>
          <p>{quandoDoQuestionario(um, fuso)}</p>
          <BotaoLink href={`/p/questionarios/${um.id}`} prefetch={false}>{M.card.responder}</BotaoLink>
        </>
      ) : (
        <>
          <p>{M.card.varios(abertos.length)}</p>
          <BotaoLink href="/p/questionarios" prefetch={false}>{M.card.verTodos}</BotaoLink>
        </>
      )}
    </section>
  );
}
