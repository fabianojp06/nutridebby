import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FocoNaAncora } from '@/components/foco-na-ancora';
import { Aviso } from '@/components/ui/aviso';
import { Cartao } from '@/components/ui/cartao';
import { DIAS_INICIO_MAX, MSG_METAS, ROTULO_CATEGORIA } from '@/modules/metas/constantes';
import { detalheDaMeta } from '@/modules/metas/equipe';
import { somarDias } from '@/modules/pacientes/datas';
import { carregarProntuario } from '../../../prontuario';
import { editarMetaAction } from '../actions';
import { avisoDaMeta } from '../avisos';
import { FormularioDaMeta } from '../nova-meta';
import { DiasDaMeta, EncerrarMeta, periodoDaMeta, textoDaAdesao } from '../secao';

export const dynamic = 'force-dynamic';

/** RN-551: o título da aba nunca leva o título da meta. */
export const metadata: Metadata = { title: MSG_METAS.detalhe.tituloDaPagina };

const P = MSG_METAS.painel;
const D = MSG_METAS.detalhe;
const TEXTO_LIVRE = 'whitespace-pre-line wrap-break-word';

/**
 * Plano 27, Tarefa 7b (US-528, RN-548; spec §6.2, §7): o registro de uma meta — o título (dentro da ficha; o `h1` da ficha
 * é o nome do paciente, então aqui é `h2`), "Últimos 30 dias" em lista `ol` com o estado de cada dia em texto, a adesão e,
 * na meta ativa, "Editar" (`#editar-meta`) e "Encerrar". A abertura grava um `auditRead` com o id (`detalheDaMeta`).
 * Paciente bloqueado ou anonimizado: só leitura.
 */
export default async function RegistroDaMetaPage({ params, searchParams }: PageProps<'/painel/pacientes/[id]/plano-alimentar/metas/[metaId]'>) {
  const { id, metaId } = await params;
  const sp = await searchParams;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const m = await detalheDaMeta(ctx, paciente.id, metaId, tenant);
  if (!m) notFound();
  const somenteLeitura = paciente.status === 'bloqueado' || paciente.anonimizadoEm !== null;
  const editavel = m.situacao === 'ativa' && !somenteLeitura;
  const aviso = avisoDaMeta(sp.ok ?? sp.erro);
  return (
    <div className="space-y-6">
      <FocoNaAncora />
      <p className="text-sm"><Link href={`/painel/pacientes/${paciente.id}/plano-alimentar#metas-titulo`} className="text-link underline">{D.voltar}</Link></p>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      <section aria-labelledby="meta-titulo" className="space-y-3">
        <h2 id="meta-titulo" className={`text-xl font-semibold ${TEXTO_LIVRE}`}>{m.titulo}</h2>
        {m.comoFazer && <p className={TEXTO_LIVRE}>{m.comoFazer}</p>}
        <p className="text-sm">{`${periodoDaMeta(m, tenant.fuso)} · ${ROTULO_CATEGORIA[m.categoria]}`}</p>
        {somenteLeitura && <Aviso tipo="aviso" papel="nenhum">{P.bloqueado}</Aviso>}
        <h3 className="font-semibold">{D.subtitulo}</h3>
        <p>{textoDaAdesao(m.adesao)}</p>
        <DiasDaMeta dias={m.dias} rotulo={D.subtitulo} />
        {editavel && <EncerrarMeta patientId={paciente.id} metaId={m.id} volta="registro" />}
      </section>
      {editavel && (
        <Cartao id="editar-meta" titulo={P.editarTitulo} tituloFocavel className="max-w-3xl">
          <FormularioDaMeta
            acao={editarMetaAction.bind(null, paciente.id, m.id)}
            prefixo="editar-meta"
            inicial={{ titulo: m.titulo, comoFazer: m.comoFazer ?? '', categoria: m.categoria, inicio: m.inicio, fim: m.fim ?? '' }}
            hoje={m.dias.at(-1)!.dia}
            limiteInicio={somarDias(m.dias.at(-1)!.dia, DIAS_INICIO_MAX)}
            inicioFixo={m.temRegistro}
            rotuloBotao={P.salvar}
          />
        </Cartao>
      )}
    </div>
  );
}
