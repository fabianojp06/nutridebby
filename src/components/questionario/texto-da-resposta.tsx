import type { Pergunta, Resposta } from '@/modules/pacientes/anamnese-tipos';
import { formatarData } from '@/modules/pacientes/datas';
import { MSG_ENVIO } from '@/modules/questionarios/constantes';

/** Texto livre (§7): quebras de linha mantidas e palavra longa (URL) quebrada, sem rolagem lateral. */
export const TEXTO_LIVRE = 'whitespace-pre-line wrap-break-word';

/**
 * Plano 27 (US-523, US-525): a resposta gravada em texto — número com vírgula e unidade, sim/não, data dd/mm/aaaa;
 * múltipla escolha em lista. Usada nas respostas do painel e em "Suas respostas" do portal.
 */
export function TextoDaResposta({ p, r }: { p: Pergunta; r: Resposta | undefined }) {
  if (r === undefined || r === '' || (Array.isArray(r) && r.length === 0)) return <span className="text-suave">{MSG_ENVIO.respostas.semResposta}</span>;
  if (Array.isArray(r))
    return (
      <ul className="list-disc pl-5">
        {r.map((x) => <li key={x} className={TEXTO_LIVRE}>{x}</li>)}
      </ul>
    );
  if (typeof r === 'boolean') return <>{r ? 'Sim' : 'Não'}</>;
  if (typeof r === 'number') return <>{`${String(r).replace('.', ',')}${p.unidade ? ` ${p.unidade}` : ''}`}</>;
  if (p.tipo === 'data' && /^\d{4}-\d{2}-\d{2}$/.test(r)) return <>{formatarData(r)}</>;
  return <span className={TEXTO_LIVRE}>{r}</span>;
}

/** As respostas em `dl` (pergunta → resposta), no painel e no portal. */
export function ListaDeRespostas({ perguntas, respostas }: { perguntas: Pergunta[]; respostas: Record<string, Resposta> | null }) {
  return (
    <dl className="space-y-3">
      {perguntas.map((p) => (
        <div key={p.id} className="space-y-0.5">
          <dt className={`font-medium ${TEXTO_LIVRE}`}>{p.rotulo}</dt>
          <dd className={TEXTO_LIVRE}><TextoDaResposta p={p} r={respostas?.[p.id]} /></dd>
        </div>
      ))}
    </dl>
  );
}
