import Link from 'next/link';
import { MensagemComFoco } from '@/components/mensagem-com-foco';
import { Selo } from '@/components/ui/selo';
import { requireNutri } from '@/lib/tenant-session';
import { formatarDataNoFuso } from '@/modules/pacientes/datas';
import { MSG_TAREFAS } from '@/modules/tarefas/constantes';
import { abrirTarefa, pacientesParaTarefa } from '@/modules/tarefas/tarefas';
import { AcaoDaTarefa } from '../acao-da-tarefa';
import { ExcluirTarefa } from '../excluir-tarefa';
import { TarefaForm } from '../tarefa-form';
import { marcadorDaUrl, textoDoOk } from '../url';

export const dynamic = 'force-dynamic';

const M = MSG_TAREFAS;
const ID_DO_TITULO = 'titulo-tarefa';
const VOLTAR = 'inline-flex min-h-11 items-center text-link underline';

/**
 * US-600/US-601 (§7, RN-604, RN-607): a tela da tarefa — editar (título, detalhes, prazo, paciente), "Concluir"/"Reabrir" e
 * "Excluir tarefa". `abrirTarefa` grava o `auditRead` quando a tarefa tem paciente (TN-D42). Tarefa invisível (titular
 * bloqueado ou anonimizado), de outro consultório, inexistente ou id inválido: "Tarefa não encontrada." com o link, na
 * própria página (não a página padrão do `notFound()`).
 */
export default async function TarefaPage({ params, searchParams }: PageProps<'/painel/tarefas/[id]'>) {
  const { ctx, tenant } = await requireNutri('/painel/tarefas');
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const t = await abrirTarefa(ctx, id);
  if (!t) {
    return (
      <>
        <h1 id={ID_DO_TITULO} tabIndex={-1} className="font-titulo text-2xl font-semibold">
          {M.tituloTarefa}
        </h1>
        <p>{M.naoEncontrada}</p>
        <Link href="/painel/tarefas" className={VOLTAR}>
          {M.voltar}
        </Link>
      </>
    );
  }
  const pacientes = await pacientesParaTarefa(ctx);
  const concluida = t.situacao === 'concluida';
  return (
    <>
      <h1 id={ID_DO_TITULO} tabIndex={-1} className="font-titulo text-2xl font-semibold">
        {M.tituloTarefa}
      </h1>
      <MensagemComFoco texto={textoDoOk(sp.ok)} marcador={marcadorDaUrl(sp.envio)} />
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Selo>{concluida ? M.selos.concluida(formatarDataNoFuso(t.concluidaEm!, tenant.fuso)) : M.selos[t.situacao as Exclude<typeof t.situacao, 'concluida'>]}</Selo>
        <span>{M.criadaEm(formatarDataNoFuso(t.criadaEm, tenant.fuso))}</span>
      </p>
      <TarefaForm
        id={t.id}
        pacientes={pacientes}
        inicial={{ titulo: t.titulo, detalhes: t.detalhes ?? '', prazo: t.prazo ?? '', paciente: t.paciente?.id ?? '' }}
      />
      <div className="flex flex-wrap items-start gap-3">
        <AcaoDaTarefa key={String(concluida)} id={t.id} titulo={t.titulo} concluida={concluida} volta={`/painel/tarefas/${t.id}`} />
        <ExcluirTarefa id={t.id} idDoTitulo={ID_DO_TITULO} />
      </div>
      <Link href="/painel/tarefas" className={VOLTAR}>
        {M.voltar}
      </Link>
    </>
  );
}
