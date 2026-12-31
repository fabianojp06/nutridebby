import Link from 'next/link';
import { criarDeModeloAction } from '@/app/painel/planos/modelos/actions';
import { BotaoLink } from '@/components/ui/botao';
import { bibliotecaAberta } from '@/modules/biblioteca/consulta';
import { MSG_RASCUNHO_IA } from '@/modules/ia/constantes';
import { formatarDataNoFuso } from '@/modules/pacientes/datas';
import { listarPlanosDoPaciente } from '@/modules/plano-alimentar/carregar';
import { listarModelosUsaveis } from '@/modules/plano-alimentar/modelos';
import { iaDoAssistente } from '../ia-assistente';
import { carregarProntuario } from '../prontuario';
import { BotaoAcao } from './botao-acao';
import { CriarDeModelo } from './criar-de-modelo';
import { MSG_CRIANDO } from '@/modules/plano-alimentar/constantes';
import { SecaoLembretes } from './lembretes/secao';
import { SecaoMetas } from './metas/secao';
import { criarRascunhoAction, editarPublicadoAction } from './actions';

export const dynamic = 'force-dynamic';

const STATUS = { rascunho: 'Rascunho', publicado: 'Publicado', arquivado: 'Arquivado' } as const;

export default async function PlanoAlimentarPage({ params }: PageProps<'/painel/pacientes/[id]/plano-alimentar'>) {
  const { id } = await params;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const planos = await listarPlanosDoPaciente(ctx, paciente.id);
  const rascunho = planos.find((p) => p.status === 'rascunho');
  const publicado = planos.find((p) => p.status === 'publicado');
  const bloqueado = paciente.status === 'bloqueado'; // US-018: só consulta, sem criar nem editar versões
  const modelos = rascunho || bloqueado ? [] : await listarModelosUsaveis(ctx); // "Criar a partir de modelo" só aparece sem rascunho; sugestão da IA só aprovada (US-123)
  const comBiblioteca = !bloqueado && (await bibliotecaAberta()); // com rascunho também: a prévia explica e leva a ele
  // US-121 (Plano 14B): com a IA presente e o paciente ativo; sem poder pedir, o motivo (texto da aba Exames, uso rascunho_plano)
  const ia = await iaDoAssistente(ctx, tenant, paciente, 'rascunho_plano');
  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Plano alimentar</h2>
        {!bloqueado && (
          <div className="flex flex-wrap gap-3">
            {rascunho ? (
              <Link href={`/painel/pacientes/${paciente.id}/plano-alimentar/${rascunho.id}`} className="inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95">Continuar o rascunho (versão {rascunho.versao})</Link>
            ) : publicado ? (
              <BotaoAcao acao={editarPublicadoAction.bind(null, paciente.id, publicado.id)} rotulo="Editar o plano publicado" emAndamento={MSG_CRIANDO.abrindo} />
            ) : (
              <BotaoAcao acao={criarRascunhoAction.bind(null, paciente.id)} rotulo="Criar plano" emAndamento={MSG_CRIANDO.plano} />
            )}
            {!rascunho && modelos.length > 0 && <CriarDeModelo acao={criarDeModeloAction.bind(null, paciente.id)} modelos={modelos} />}
            {comBiblioteca && <BotaoLink href={`/painel/pacientes/${paciente.id}/plano-alimentar/biblioteca`} variante="secundario">Usar plano da biblioteca</BotaoLink>}
            {ia?.podePedir && <BotaoLink href={`/painel/pacientes/${paciente.id}/plano-alimentar/rascunho-ia`} variante="secundario">{MSG_RASCUNHO_IA.botao}</BotaoLink>}
          </div>
        )}
        {ia && !ia.podePedir && <p className="text-sm text-suave">{ia.aviso}</p>}
        {planos.length === 0 ? (
          <p>Nenhum plano ainda.</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">Versões do plano</caption>
            <thead className="text-sm text-suave">
              <tr><th scope="col">Versão</th><th scope="col">Título</th><th scope="col">Situação</th><th scope="col">Publicado em</th></tr>
            </thead>
            <tbody>
              {planos.map((p) => (
                <tr key={p.id}>
                  <td><Link href={`/painel/pacientes/${paciente.id}/plano-alimentar/${p.id}`} className="text-link underline">Versão {p.versao}</Link></td>
                  <td>{p.titulo}</td>
                  <td>{STATUS[p.status]}</td>
                  <td>{p.publicadoEm ? formatarDataNoFuso(p.publicadoEm, tenant.fuso) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <SecaoMetas ctx={ctx} tenant={tenant} paciente={paciente} />
      {/* Plano 17 (Tarefa 5): os lembretes de rotina por push, abaixo da lista de planos */}
      <SecaoLembretes ctx={ctx} tenant={tenant} patientId={paciente.id} status={paciente.status} />
    </div>
  );
}
