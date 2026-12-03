import Link from 'next/link';
import { Suspense } from 'react';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { FocoNaAncora } from '@/components/foco-na-ancora';
import { IconeDoDia } from '@/components/metas/icone-do-dia';
import { Aviso } from '@/components/ui/aviso';
import { Cartao } from '@/components/ui/cartao';
import { classeDoBotao } from '@/components/ui/botao';
import type { PatientRow } from '@/db/schema';
import type { TenantContext } from '@/db/tenant';
import { DIAS_INICIO_MAX, LIMITE_METAS_ATIVAS, MSG_METAS, ROTULO_CATEGORIA, ROTULO_DIA } from '@/modules/metas/constantes';
import { metasDoPaciente, type MetaNaEquipe } from '@/modules/metas/equipe';
import { listarModelosMeta } from '@/modules/metas/modelos';
import { formatarData, formatarDataNoFuso, somarDias } from '@/modules/pacientes/datas';
import { AbrirPeloHash } from './abrir-pelo-hash';
import { encerrarMetaAction, atribuirMetaAction } from './actions';
import { AvisoDaMeta } from './aviso-da-meta';
import { NovaMeta } from './nova-meta';

const P = MSG_METAS.painel;
export const TITULO_ID = 'metas-titulo';
const TEXTO_LIVRE = 'whitespace-pre-line wrap-break-word';

/** "Ativa · desde {data}" (e o fim), "Terminou em", "Alcançada em" ou "Encerrada em" (§6.2). */
export function periodoDaMeta(m: Pick<MetaNaEquipe, 'situacao' | 'inicio' | 'fim' | 'encerradaEm' | 'terminada'>, fuso: string): string {
  if (m.situacao === 'alcancada') return P.alcancadaEm(formatarDataNoFuso(m.encerradaEm!, fuso));
  if (m.situacao === 'encerrada') return P.encerradaEm(formatarDataNoFuso(m.encerradaEm!, fuso));
  if (m.terminada) return P.terminouEm(formatarData(m.fim!));
  return `${P.ativaDesde(formatarData(m.inicio))}${m.fim ? ` · ${P.termina(formatarData(m.fim))}` : ''}`;
}

/** Os dias da meta em lista ordenada: o dia e o estado em texto, com o ícone escondido do leitor de tela. */
export function DiasDaMeta({ dias, rotulo, curto = false }: { dias: MetaNaEquipe['dias']; rotulo: string; curto?: boolean }) {
  return (
    <ol aria-label={rotulo} className={curto ? 'flex flex-wrap gap-2' : 'grid gap-1 sm:grid-cols-2'}>
      {dias.map((d) => (
        <li key={d.dia} className={curto ? 'rounded-xl border border-borda px-2 py-1 text-sm' : 'text-sm'}>
          <IconeDoDia estado={d.estado} />
          {`${formatarData(d.dia).slice(0, curto ? 5 : 10)}: ${ROTULO_DIA[d.estado]}`}
        </li>
      ))}
    </ol>
  );
}

/** RN-548: "Últimos 30 dias: cumpriu em {a} de {b} dias registrados" ou "Nenhum registro nos últimos 30 dias.". */
export const textoDaAdesao = (a: MetaNaEquipe['adesao']) => (a.registrados ? P.adesao(a.cumpriu, a.registrados) : P.semRegistro30);

/**
 * "Encerrar" com as duas opções da §6.2, cada uma com a confirmação ("Encerrar esta meta? …"). `volta`: a seção ou o
 * registro da meta.
 */
export function EncerrarMeta({ patientId, metaId, volta }: { patientId: string; metaId: string; volta: 'secao' | 'registro' }) {
  return (
    <details className="w-full">
      <summary className="min-h-11 cursor-pointer content-center text-link underline">{P.encerrar}</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        {(['alcancada', 'encerrada'] as const).map((como) => (
          <form key={como} action={encerrarMetaAction.bind(null, patientId, metaId, como, volta)}>
            <ConfirmarBotao mensagem={P.confirmarEncerrar} className={classeDoBotao('secundario')}>{P.opcoesEncerrar[como]}</ConfirmarBotao>
          </form>
        ))}
      </div>
    </details>
  );
}

function CartaoDaMeta({ m, patientId, fuso, somenteLeitura }: { m: MetaNaEquipe; patientId: string; fuso: string; somenteLeitura: boolean }) {
  const tituloId = `meta-${m.id}`;
  const base = `/painel/pacientes/${patientId}/plano-alimentar/metas/${m.id}`;
  const ativa = m.situacao === 'ativa';
  return (
    <li className="space-y-2 rounded-2xl border border-borda p-4">
      <h3 id={tituloId} className={`font-semibold ${TEXTO_LIVRE}`}>{m.titulo}</h3>
      {m.comoFazer && <p className={`text-sm ${TEXTO_LIVRE}`}>{m.comoFazer}</p>}
      <p className="text-sm">{`${periodoDaMeta(m, fuso)} · ${ROTULO_CATEGORIA[m.categoria]}`}</p>
      {ativa && <DiasDaMeta dias={m.dias} rotulo={P.ultimos7} curto />}
      <p className="text-sm">{textoDaAdesao(m.adesao)}</p>
      {ativa && !somenteLeitura && m.criarLembrete && (
        <p className="text-sm"><a href="#lembretes-app-titulo" className="text-link underline">{P.criarLembrete(m.criarLembrete)}</a></p>
      )}
      <div className="flex flex-wrap items-center gap-x-4">
        <Link href={base} prefetch={false} className="inline-flex min-h-11 items-center text-link underline">{P.verRegistro}</Link>
        {ativa && !somenteLeitura && <Link href={`${base}#editar-meta`} prefetch={false} className="inline-flex min-h-11 items-center text-link underline">{P.editar}</Link>}
        {ativa && !somenteLeitura && <EncerrarMeta patientId={patientId} metaId={m.id} volta="secao" />}
      </div>
    </li>
  );
}

/**
 * Plano 27, Tarefa 7b (US-528, RN-546, RN-548, RN-549; spec §6.2, §7): a seção "Metas" da aba Plano alimentar, antes de
 * "Lembretes no app". Lê pela sessão da equipe (`metasDoPaciente`, um `auditRead` quando há metas). Paciente arquivado: sem
 * "Nova meta" (o "Encerrar" continua); bloqueado ou anonimizado: só leitura. As encerradas e alcançadas ficam em "Mostrar
 * metas encerradas". O título da seção (`#metas-titulo`) recebe o foco na volta das ações (`FocoNaAncora`).
 */
export async function SecaoMetas({ ctx, tenant, paciente }: { ctx: TenantContext; tenant: { fuso: string }; paciente: Pick<PatientRow, 'id' | 'status' | 'anonimizadoEm'> }) {
  const v = await metasDoPaciente(ctx, paciente.id, tenant);
  const somenteLeitura = paciente.status === 'bloqueado' || paciente.anonimizadoEm !== null;
  const podeDar = !somenteLeitura && paciente.status === 'ativo';
  const modelos = podeDar ? (await listarModelosMeta(ctx)).modelos : [];
  const abertas = v.metas.filter((m) => m.situacao === 'ativa');
  const fechadas = v.metas.filter((m) => m.situacao !== 'ativa');
  const lista = (ms: MetaNaEquipe[]) => (
    <ul className="space-y-3">
      {ms.map((m) => <CartaoDaMeta key={m.id} m={m} patientId={paciente.id} fuso={tenant.fuso} somenteLeitura={somenteLeitura} />)}
    </ul>
  );
  return (
    <Cartao id={TITULO_ID} titulo={P.titulo} tituloFocavel data-guia="metas">
      <FocoNaAncora />
      <AbrirPeloHash id="nova-meta" />
      <div className="space-y-4">
        <Suspense fallback={null}>
          <AvisoDaMeta />
        </Suspense>
        {somenteLeitura && <Aviso tipo="aviso" papel="nenhum">{P.bloqueado}</Aviso>}
        {paciente.status === 'arquivado' && !somenteLeitura && <Aviso tipo="aviso" papel="nenhum">{P.arquivado}</Aviso>}
        {v.semApp && !somenteLeitura && <Aviso tipo="aviso" papel="nenhum">{P.semApp}</Aviso>}
        {podeDar && (
          // A chave muda a cada meta adicionada (a lista traz todas, encerradas também, e nada sai dela): o `redirect` da action
          // volta à mesma rota, e sem a troca o `details` ficaria aberto com o formulário controlado ainda preenchido (um
          // segundo clique duplicaria a meta). Não o id da primeira: a ordem é por início, e a nova pode não vir primeiro.
          <NovaMeta
            key={v.metas.length}
            acao={atribuirMetaAction.bind(null, paciente.id)}
            modelos={modelos.map((m) => ({ id: m.id, titulo: m.titulo, comoFazer: m.comoFazer, categoria: m.categoria }))}
            hoje={v.hoje}
            limiteInicio={somarDias(v.hoje, DIAS_INICIO_MAX)}
            noLimite={v.vigentes >= LIMITE_METAS_ATIVAS}
          />
        )}
        {v.metas.length === 0 ? <p>{P.vazio}</p> : abertas.length > 0 && lista(abertas)}
        {fechadas.length > 0 && (
          <details>
            <summary className="min-h-11 cursor-pointer content-center text-link underline">{P.mostrarEncerradas}</summary>
            <div className="mt-3">{lista(fechadas)}</div>
          </details>
        )}
      </div>
    </Cartao>
  );
}
