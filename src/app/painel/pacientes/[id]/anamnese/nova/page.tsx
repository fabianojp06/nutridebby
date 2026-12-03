import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Aviso } from '@/components/ui/aviso';
import { buscarModeloUsavel, copiarDoQuestionario } from '@/modules/pacientes/anamnese';
import { formatarData, formatarDataNoFuso } from '@/modules/pacientes/datas';
import { MSG_ENVIO } from '@/modules/questionarios/constantes';
import { carregarProntuario } from '../../prontuario';
import { preencherAnamneseAction, preencherDoQuestionarioAction } from '../actions';
import { AnamneseForm } from '../anamnese-form';

export const dynamic = 'force-dynamic';

/**
 * A anamnese nova: pelo modelo (`?modelo=`, US-012) ou copiada de um questionário respondido (`?questionario=`, Plano 27,
 * RN-531) — o formulário de sempre, com as perguntas do snapshot do envio e as respostas do paciente para corrigir e
 * completar, e a faixa "Veio do questionário de {data}…". A abertura da cópia devolve as respostas e grava um `auditRead`
 * do envio (`copiarDoQuestionario`). Já copiado: "Copiado para a anamnese de {data}", com o link, no lugar do formulário.
 */
export default async function NovaAnamnesePage({ params, searchParams }: PageProps<'/painel/pacientes/[id]/anamnese/nova'>) {
  const { id } = await params;
  const { modelo: modeloId, questionario: envioId } = await searchParams;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const somenteLeitura = paciente.status === 'bloqueado';
  if (typeof envioId === 'string') {
    const c = await copiarDoQuestionario(ctx, paciente.id, envioId);
    if (!c) notFound();
    if (c.estado === 'copiado') {
      return (
        <section aria-labelledby="nova-anamnese" className="max-w-3xl space-y-3">
          <h2 id="nova-anamnese" className="text-lg font-semibold">{MSG_ENVIO.respostas.copiar}</h2>
          <p>
            <Link href={`/painel/pacientes/${paciente.id}/anamnese/${c.anamneseId}`} className="text-link underline">
              {MSG_ENVIO.respostas.copiado(formatarData(c.anamneseData))}
            </Link>
          </p>
        </section>
      );
    }
    return (
      <section aria-labelledby="nova-anamnese" className="max-w-3xl space-y-3">
        <h2 id="nova-anamnese" className="wrap-break-word text-lg font-semibold">{`${c.nome}${MSG_ENVIO.copia.sufixoNome}`}</h2>
        <Aviso tipo="aviso" papel="nenhum">{MSG_ENVIO.copia.faixa(formatarDataNoFuso(c.respondidoEm, tenant.fuso))}</Aviso>
        <AnamneseForm
          acao={preencherDoQuestionarioAction.bind(null, paciente.id, c.envioId)}
          perguntas={c.perguntas}
          inicial={c.inicial}
          botao="Salvar anamnese"
          somenteLeitura={somenteLeitura}
        />
      </section>
    );
  }
  const modelo = typeof modeloId === 'string' ? await buscarModeloUsavel(ctx, modeloId) : null;
  if (!modelo) notFound();
  return (
    <section aria-labelledby="nova-anamnese" className="max-w-3xl space-y-3">
      <h2 id="nova-anamnese" className="text-lg font-semibold">{modelo.nome}</h2>
      <AnamneseForm acao={preencherAnamneseAction.bind(null, paciente.id, modelo.id)} perguntas={modelo.schema.perguntas} inicial={{}} botao="Salvar anamnese" somenteLeitura={somenteLeitura} />
    </section>
  );
}
