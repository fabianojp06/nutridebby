import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CabecalhoDetalhe } from '@/components/portal/cabecalho-detalhe';
import { AvisoDoQuestionario } from '@/components/questionario/aviso-do-questionario';
import { FormularioQuestionario } from '@/components/questionario/formulario-questionario';
import { ListaDeRespostas, TEXTO_LIVRE } from '@/components/questionario/texto-da-resposta';
import { Aviso } from '@/components/ui/aviso';
import { requirePaciente } from '@/lib/paciente-session';
import { MSG_RESPOSTA as M } from '@/modules/questionarios/constantes';
import { dataEHora } from '@/modules/questionarios/envios';
import { abrirParaResponder, suasRespostas } from '@/modules/questionarios/paciente';
import { quandoDoQuestionario } from '../quando';

export const dynamic = 'force-dynamic';
// RN-528 (QP-D40): o <title> é fixo — o nome do modelo só aparece dentro da tela do titular (h1), nunca na aba
export const metadata: Metadata = { title: M.tituloDaPagina };

const VOLTAR = { href: '/p/questionarios', secao: M.meus };

/**
 * US-523: o questionário no app. Aberto → o formulário (nome do snapshot no h1, QP-D30; a abertura e o aviso; leitura
 * auditada por `abrirParaResponder`). Respondido → "Suas respostas" em leitura (auditada por `suasRespostas`). Fechado
 * (vencido, cancelado, consulta cancelada ou já começada, titular ou consultório indisponível) → o texto da RN-527. De outro
 * paciente → 404.
 */
export default async function QuestionarioNoApp({ params }: PageProps<'/p/questionarios/[envioId]'>) {
  const { envioId } = await params;
  const { ctx, tenant } = await requirePaciente(`/p/questionarios/${envioId}`);
  const abertura = await abrirParaResponder(ctx, envioId);
  if (!abertura) notFound();
  if (abertura.estado === 'respondido') {
    const r = await suasRespostas(ctx, envioId);
    if (!r) notFound();
    return (
      <>
        <CabecalhoDetalhe titulo={r.nome} voltar={VOLTAR} />
        <main className="flex-1 space-y-4 px-4 pb-4 pt-2">
          <h2 className="font-portal-titulo text-lg font-extrabold">{M.suasRespostas}</h2>
          <p className="text-sm text-suave">{M.respondidoEm(dataEHora(r.respondidoEm, tenant.fuso).data)}</p>
          <div className="rounded-2xl border border-borda bg-cartao p-4">
            <ListaDeRespostas perguntas={r.perguntas} respostas={r.respostas} />
          </div>
        </main>
      </>
    );
  }
  if (abertura.estado === 'fechado') {
    return (
      <>
        <CabecalhoDetalhe titulo={M.tituloDaPagina} voltar={VOLTAR} />
        <main className="flex-1 space-y-4 px-4 pb-4 pt-2">
          <Aviso tipo="aviso">{M.fechado}</Aviso>
        </main>
      </>
    );
  }
  const f = abertura.formulario;
  return (
    <>
      <CabecalhoDetalhe titulo={f.nome} voltar={VOLTAR} />
      <main className="flex-1 space-y-4 px-4 pb-4 pt-2">
        <p className="font-semibold">{quandoDoQuestionario(f, tenant.fuso)}</p>
        {f.introducao && <p className={TEXTO_LIVRE}>{f.introducao}</p>}
        <AvisoDoQuestionario consultorio={tenant.nomeExibicao} />
        <FormularioQuestionario perguntas={f.perguntas} endpoint={`/api/p/questionarios/${envioId}`} volta={`/p/questionarios/${envioId}`} />
      </main>
    </>
  );
}
