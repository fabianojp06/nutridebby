import { ModeloEditor } from '@/app/painel/anamnese/modelos/modelo-editor';
import { RecursoBloqueado } from '@/components/recurso-bloqueado';
import { planoEfetivo, podeUsar } from '@/modules/planos/recursos';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_QUESTIONARIO as M } from '@/modules/questionarios/constantes';
import { salvarQuestionarioAction } from '../actions';

export const dynamic = 'force-dynamic';

/** US-520 "Criar um questionário": o editor da anamnese com os textos do questionário e o "Texto de abertura". */
export default async function NovoQuestionarioPage() {
  const { tenant } = await requireNutri('/painel/questionarios/novo');
  if (!podeUsar(tenant, 'questionarios_pre_consulta')) return <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6"><RecursoBloqueado recurso="questionarios_pre_consulta" planoAtual={planoEfetivo(tenant)} nivel={1} /></main>;
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <h1 className="font-titulo text-2xl font-semibold">{M.novoTitulo}</h1>
      <ModeloEditor acao={salvarQuestionarioAction.bind(null, null)} inicial={{ nome: '', perguntas: [] }} finalidade="questionario" />
    </main>
  );
}
