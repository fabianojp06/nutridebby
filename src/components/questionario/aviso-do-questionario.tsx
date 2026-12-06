import { TERMO_PACIENTE_TITULO } from '@/modules/pacientes/termo-paciente';
import { TERMO_PACIENTE_PARAGRAFOS } from '@/modules/pacientes/termo-paciente-textos';
import { MSG_RESPOSTA as M } from '@/modules/questionarios/constantes';
import { TEXTO_LIVRE } from './texto-da-resposta';

/**
 * §6.2 / RN-528 (app e link): o aviso antes das perguntas — sigilo, obrigatórias, responder de uma vez, sem alteração
 * depois, não é urgência (192) — e, no fim, quem cuida dos dados e o termo do paciente em vigor num `details` (LGPD,
 * art. 9º: o paciente sem conta nunca viu o termo, QP-D40). Componente de servidor (o texto do termo não vai ao bundle).
 */
export function AvisoDoQuestionario({ consultorio }: { consultorio: string }) {
  return (
    <div className="space-y-2 rounded-2xl border border-borda bg-cartao p-4 text-sm">
      <p>{M.aviso}</p>
      <p className={TEXTO_LIVRE}>{M.quemCuida(consultorio)}</p>
      <details>
        {/* sem utilitário de display no summary (block, flex, grid…): ele perde o display: list-item e o marcador ▶/▼ que diz que o termo abre (molde ajuda-seguranca.tsx) */}
        <summary className="min-h-11 cursor-pointer py-2 font-semibold text-link underline">{M.vejaComo}</summary>
        <div className="mt-2 space-y-2">
          <h2 className="font-semibold">{TERMO_PACIENTE_TITULO}</h2>
          {TERMO_PACIENTE_PARAGRAFOS.map((p) => <p key={p}>{p}</p>)}
        </div>
      </details>
    </div>
  );
}
