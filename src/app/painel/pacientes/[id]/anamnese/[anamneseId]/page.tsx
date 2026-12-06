import { notFound } from 'next/navigation';
import { Aviso } from '@/components/ui/aviso';
import { buscarAnamnese } from '@/modules/pacientes/anamnese';
import { respostaParaCampo } from '@/modules/pacientes/anamnese-tipos';
import { formatarData, formatarDataNoFuso } from '@/modules/pacientes/datas';
import { MSG_ENVIO } from '@/modules/questionarios/constantes';
import { carregarProntuario } from '../../prontuario';
import { atualizarAnamneseAction } from '../actions';
import { AnamneseForm } from '../anamnese-form';

export const dynamic = 'force-dynamic';

/**
 * A anamnese preenchida (leitura e edição). Plano 27 (RN-531; Res. CFN 594/2017, art. 3º, III): a copiada de um questionário
 * mostra a nota SIC, lida pelo vínculo do envio — editar a anamnese não a tira.
 */
export default async function AnamnesePage({ params }: PageProps<'/painel/pacientes/[id]/anamnese/[anamneseId]'>) {
  const { id, anamneseId } = await params;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const a = await buscarAnamnese(ctx, paciente.id, anamneseId);
  if (!a) notFound();
  const inicial = Object.fromEntries(a.templateSnapshot.perguntas.map((p) => [p.id, respostaParaCampo(a.respostas[p.id])]));
  return (
    <section aria-labelledby="anamnese-titulo" className="max-w-3xl space-y-3">
      <h2 id="anamnese-titulo" className="wrap-break-word text-lg font-semibold">{`${a.templateSnapshot.nome} · ${formatarData(a.data)}`}</h2>
      {a.origemQuestionario && (
        <Aviso tipo="aviso" papel="nenhum">{MSG_ENVIO.copia.notaSic(formatarDataNoFuso(a.origemQuestionario.respondidoEm, tenant.fuso))}</Aviso>
      )}
      <AnamneseForm
        acao={atualizarAnamneseAction.bind(null, paciente.id, a.id)}
        perguntas={a.templateSnapshot.perguntas}
        inicial={inicial}
        botao="Salvar alterações"
        somenteLeitura={paciente.status === 'bloqueado'}
      />
    </section>
  );
}
