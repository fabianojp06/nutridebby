'use client';

import { FormularioQuestionario } from '@/components/questionario/formulario-questionario';
import type { Pergunta } from '@/modules/pacientes/anamnese-tipos';

/** US-524: o formulário da página do link — a mesma rota de API para o token (POST, `mesmaOrigem`), sem sessão (QP-D49). */
export function FormularioLink({ token, perguntas }: { token: string; perguntas: Pergunta[] }) {
  return <FormularioQuestionario perguntas={perguntas} endpoint={`/api/questionario/${encodeURIComponent(token)}`} volta={null} />;
}
