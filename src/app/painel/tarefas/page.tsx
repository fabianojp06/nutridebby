import Link from 'next/link';
import { MensagemComFoco } from '@/components/mensagem-com-foco';
import { BotaoLink } from '@/components/ui/botao';
import { Selo } from '@/components/ui/selo';
import { requireNutri } from '@/lib/tenant-session';
import { formatarData, formatarDataNoFuso } from '@/modules/pacientes/datas';
import { FILTROS_DE_TAREFAS, MSG_TAREFAS } from '@/modules/tarefas/constantes';
import { listarTarefas, type TarefaNaLista } from '@/modules/tarefas/tarefas';
import { AbasDeTarefas } from './abas';
import { AcaoDaTarefa } from './acao-da-tarefa';
import { Paginacao } from './paginacao';
import { filtroDaUrl, hrefDaLista, marcadorDaUrl, pacienteDaUrl, paginaDaUrl, textoDoOk } from './url';

export const dynamic = 'force-dynamic';

const M = MSG_TAREFAS;
const LINK = 'text-link underline';

/** O selo da situação, em texto (RNF-605: não só cor). A concluída leva a data da conclusão no fuso do consultório. */
function selo(t: TarefaNaLista, fuso: string): string {
  return t.situacao === 'concluida' ? M.selos.concluida(formatarDataNoFuso(t.concluidaEm!, fuso)) : M.selos[t.situacao];
}

/**
 * US-600/US-601 (§4.1, §7, RN-605): a lista de Tarefas — abas, h1 com "Nova tarefa", filtros em pílulas-link, a linha da
 * ordem em "Abertas", o filtro por paciente (vindo da ficha), a região da mensagem (sempre montada, recebe o foco com
 * `?ok=`), a lista (`<ul>`) e a paginação de 50. Sem auditRead (RN-607): só título, prazo, situação e o nome do paciente.
 */
export default async function TarefasPage({ searchParams }: PageProps<'/painel/tarefas'>) {
  const { ctx, tenant } = await requireNutri('/painel/tarefas');
  const sp = await searchParams;
  const filtro = filtroDaUrl(sp.filtro);
  const r = await listarTarefas(ctx, { filtro, pacienteId: pacienteDaUrl(sp.paciente), pagina: paginaDaUrl(sp.pagina) });
  const paciente = r.paciente?.id;
  const volta = hrefDaLista({ filtro, pagina: r.pagina, paciente });
  return (
    <>
      <AbasDeTarefas atual="tarefas" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="titulo-tarefas" tabIndex={-1} className="font-titulo text-2xl font-semibold">
          {M.titulo}
        </h1>
        <BotaoLink href={paciente ? `/painel/tarefas/nova?paciente=${paciente}` : '/painel/tarefas/nova'} data-guia="tarefas-nova">
          {M.nova}
        </BotaoLink>
      </div>
      <nav aria-label="Filtros de tarefas" data-guia="tarefas-filtros">
        <ul className="flex flex-wrap gap-2">
          {FILTROS_DE_TAREFAS.map((f) => {
            const ativo = f === filtro;
            return (
              <li key={f}>
                <Link
                  href={hrefDaLista({ filtro: f, paciente })}
                  aria-current={ativo ? 'page' : undefined}
                  className={`inline-flex min-h-11 items-center rounded-full border px-4 ${ativo ? 'border-transparent bg-destaque font-semibold text-white underline decoration-2 underline-offset-4' : 'border-campo text-texto hover:bg-linha'}`}
                >
                  {M.filtros[f]}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {filtro === 'abertas' && <p className="text-sm text-suave">{M.ordemAbertas}</p>}
      {r.paciente && (
        <p className="break-words">
          {M.filtroPaciente(r.paciente.nome)} ·{' '}
          <Link href={hrefDaLista({ filtro })} className={`inline-flex min-h-11 items-center ${LINK}`}>
            {M.limparFiltro}
            <span className="sr-only"> o filtro do paciente</span>
          </Link>
        </p>
      )}
      <MensagemComFoco texto={textoDoOk(sp.ok)} marcador={marcadorDaUrl(sp.envio)} />
      <div data-guia="tarefas-lista">
        {r.itens.length === 0 ? (
          <p>{M.vazias[filtro]}</p>
        ) : (
          <ul className="divide-y divide-linha rounded-3xl border border-borda bg-cartao px-5">
            {r.itens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <Link href={`/painel/tarefas/${t.id}`} className={`font-semibold break-words ${LINK}`}>
                    {t.titulo}
                  </Link>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <Selo>{selo(t, tenant.fuso)}</Selo>
                    <span>{t.prazo ? M.prazo(formatarData(t.prazo)) : M.semPrazo}</span>
                    {t.paciente && (
                      <Link href={`/painel/pacientes/${t.paciente.id}`} className={`break-words ${LINK}`}>
                        {t.paciente.nome}
                      </Link>
                    )}
                  </p>
                </div>
                <AcaoDaTarefa key={`${t.id}-${t.situacao === 'concluida'}`} id={t.id} titulo={t.titulo} concluida={t.situacao === 'concluida'} volta={volta} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <Paginacao pagina={r.pagina} totalPaginas={r.totalPaginas} parametros={{ filtro, paciente }} />
    </>
  );
}
