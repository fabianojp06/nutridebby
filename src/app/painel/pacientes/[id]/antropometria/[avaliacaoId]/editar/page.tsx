import Link from 'next/link';
import { notFound } from 'next/navigation';
import { avaliacaoDetalhada } from '@/modules/pacientes/antropometria';
import { MSG_ANTROPO, MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import { MSG_BLOQUEADO } from '@/modules/pacientes/base';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import type { Sexo } from '@/modules/pacientes/formulas-composicao';
import { carregarProntuario } from '../../../prontuario';
import { editarAntropometriaAction } from '../../actions';
import { AntropometriaForm } from '../../antropometria-form';
import { legadosDaAvaliacao, valoresDaAvaliacao } from '../../valores-do-formulario';

export const dynamic = 'force-dynamic';

/**
 * Plano 21 (US-337, RN-342): a edição da avaliação, com o formulário em seções aberto nas que têm valor, a "Justificativa da
 * alteração" e o `updatedAt` oculto (concorrência otimista). Lê por `avaliacaoDetalhada` (auditada, RN-367). O sucesso
 * redireciona ao detalhe com `?ok=alterada`. Paciente bloqueado: só leitura, sem "Salvar alterações".
 */
export default async function EditarAvaliacaoPage({ params }: PageProps<'/painel/pacientes/[id]/antropometria/[avaliacaoId]/editar'>) {
  const { id, avaliacaoId } = await params;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const r = await avaliacaoDetalhada(ctx, paciente.id, avaliacaoId);
  if (!r) notFound();
  const bloqueado = paciente.status === 'bloqueado';
  const base = `/painel/pacientes/${paciente.id}`;
  return (
    <section aria-labelledby="editar-avaliacao-titulo" className="max-w-3xl space-y-3">
      <h2 id="editar-avaliacao-titulo" tabIndex={-1} className="text-lg font-semibold">
        {MSG_ANTROPO.tela.tituloEdicao(formatarData(r.avaliacao.data))}
      </h2>
      <p>
        <Link href={`${base}/antropometria`} className="inline-flex min-h-11 items-center text-link underline">
          {MSG_ANTROPO.voltar}
        </Link>
      </p>
      {bloqueado && <p>{MSG_BLOQUEADO}</p>}
      {r.origem && <p className="text-sm text-suave">{MSG_LEITURA_BIA.ajudaEdicao}</p>}
      <AntropometriaForm
        acao={editarAntropometriaAction.bind(null, paciente.id, r.avaliacao.id)}
        modo="edicao"
        hoje={hojeNoFuso(tenant.fuso)}
        sexo={(paciente.sexo as Sexo | null) ?? null}
        dataNascimento={paciente.dataNascimento}
        perfilHref={`${base}/perfil`}
        somenteLeitura={bloqueado}
        inicial={valoresDaAvaliacao(r.avaliacao, r.metodo, r.fase)}
        legados={legadosDaAvaliacao(r.avaliacao.circunferencias)}
      />
    </section>
  );
}
