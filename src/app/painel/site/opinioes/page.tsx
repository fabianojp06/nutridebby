import Link from 'next/link';
import { RecursoBloqueado } from '@/components/recurso-bloqueado';
import { Aviso } from '@/components/ui/aviso';
import { requireNutri } from '@/lib/tenant-session';
import { planoEfetivo, podeUsar } from '@/modules/planos/recursos';
import { FILTROS_DAS_OPINIOES, MSG_OPINIOES, OPINIOES_POR_PAGINA, RETORNOS_DAS_OPINIOES } from '@/modules/site/constantes';
import { carregarTelaDasOpinioes } from '@/modules/site/opinioes';
import { AbasDoSite } from '../abas';
import { RetornoDoSite } from '../retorno';
import { ConfigDasOpinioes } from './config-form';
import { FocoDaLista } from './foco';
import { ListaDeOpinioes } from './lista';

export const dynamic = 'force-dynamic';

const M = MSG_OPINIOES;
const um = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
const uuid = (s: string) => (/^[0-9a-f-]{36}$/i.test(s) ? s : '');
const href = (filtro: string, mais = 1) => `/painel/site/opinioes?situacao=${filtro}${mais > 1 ? `&mais=${mais}` : ''}`;

/**
 * Plano 28 (US-564, US-567, US-568, §7.3): "Opiniões dos pacientes". Só a sessão `nutri` (`requireNutri`, RN-560). Chaves no
 * topo, estatísticas, filtros e a lista (50 por página, "Mostrar mais"). Nenhuma leitura grava no Histórico de acessos
 * (RN-598). A mensagem do retorno vai ao `role="status"` abaixo do h1 e o foco vai para a próxima opinião (ou para o h1).
 */
export default async function OpinioesPage({ searchParams }: PageProps<'/painel/site/opinioes'>) {
  const { tenant, ctx } = await requireNutri('/painel/site/opinioes');
  if (!podeUsar(tenant, 'site_profissional')) {
    return (
      <main className="mx-auto w-full max-w-[1360px] space-y-6 p-4 md:p-6">
        <RecursoBloqueado recurso="site_profissional" planoAtual={planoEfetivo(tenant)} nivel={1} />
      </main>
    );
  }
  const sp = await searchParams;
  const filtro = FILTROS_DAS_OPINIOES.find((f) => f === um(sp.situacao)) ?? 'nova';
  const mais = Math.min(Math.max(Number(um(sp.mais)) || 1, 1), 20);
  const tela = await carregarTelaDasOpinioes(ctx, filtro, { limite: OPINIOES_POR_PAGINA * mais });
  const { config, estatisticas: e, itens, temMais, novas } = tela;

  const ok = RETORNOS_DAS_OPINIOES.find((r) => r === um(sp.ok)) ?? null;
  const erro = um(sp.erro);
  const marcador = `${ok ?? erro}|${um(sp.n)}`;
  const foco = uuid(um(sp.foco));
  const refNome = itens.find((o) => o.id === uuid(um(sp.ref)))?.nomeNoSite ?? '';
  const avisos = um(sp.aviso).split(',');
  const retorno =
    ok === 'config'
      ? M.config.salva
      : ok === 'publicada'
        ? `${M.publicada}${um(sp.fora) === '1' ? ` ${M.publicadaForaDoSite}` : ''}`
        : ok === 'nao-publicada'
          ? M.naoPublicada
          : ok === 'resposta'
            ? M.respostaSalva
            : ok === 'resposta-apagada'
              ? M.respostaApagada
              : ok === 'apagada-a-pedido'
                ? M.apagarAPedido.apagada
                : '';
  const vazio =
    itens.length > 0 ? null : !config.ativas && e.totalGeral === 0 && novas === 0 ? M.vazioDesligado : filtro === 'nova' && e.totalGeral > 0 ? M.vazioNovas : M.vazio;
  const maior = Math.max(1, ...Object.values(e.porNota));

  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-6 p-4 md:p-6">
      <AbasDoSite novas={novas} />
      <h1 id="opinioes-titulo" tabIndex={-1} className="font-titulo text-2xl font-semibold">
        {M.titulo}
      </h1>
      <RetornoDoSite texto={retorno} marcador={marcador} />
      {ok === 'resposta' && avisos.includes('saude') && <Aviso tipo="aviso" papel="status">{M.avisoTermoDeSaude}</Aviso>}
      {ok === 'resposta' && avisos.includes('nome') && <Aviso tipo="aviso" papel="status">{M.respostaComNome(refNome || 'o nome que o paciente escolheu')}</Aviso>}
      {erro === 'mudou' && (
        <Aviso tipo="erro">
          {M.mudou} <Link href={href(filtro, mais)} className="underline">{M.atualizarLista}</Link>
        </Aviso>
      )}
      {erro === 'sem_autorizacao' && <Aviso tipo="erro">{M.semAutorizacao}</Aviso>}
      {erro === 'sinal' && <Aviso tipo="erro">{M.sinalDeResultado}</Aviso>}
      {(erro === 'falhou' || erro === 'canal') && <Aviso tipo="erro">{M.falhou}</Aviso>}
      {erro === 'aviso' && <Aviso tipo="erro">{M.config.marqueLiAviso}</Aviso>}
      <FocoDaLista alvo={foco} marcador={ok && ok !== 'config' ? marcador : ''} />

      <ConfigDasOpinioes config={config} filtro={filtro} {...(erro === 'aviso' ? { valores: { pedir: um(sp.pedir) === '1', noSite: um(sp.noSite) === '1' } } : {})} />

      <section aria-labelledby="opinioes-estatisticas" data-guia="opinioes-estatisticas" className="space-y-3 rounded-3xl border border-borda bg-cartao p-5">
        <h2 id="opinioes-estatisticas" className="sr-only">
          Estatísticas das opiniões
        </h2>
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <div className="space-y-1">
            <p className="font-semibold">{e.media === null ? M.semMedia : M.media(e.media, e.total24)}</p>
            <p>{M.total(e.totalGeral)}</p>
            <p className="max-w-md text-sm text-suave">{M.noSite}</p>
          </div>
          <ul className="space-y-1">
            {([5, 4, 3, 2, 1] as const).map((k) => (
              <li key={k} className="flex items-center gap-2">
                <span className="w-40">{M.distribuicao(k, e.porNota[k])}</span>
                <span aria-hidden="true" className="block h-3 rounded-full bg-marca" style={{ width: `${(e.porNota[k] / maior) * 8}rem`, minWidth: e.porNota[k] ? '0.5rem' : 0 }} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      <nav aria-label={M.rotuloFiltros} data-guia="opinioes-filtros">
        <ul className="flex flex-wrap border-b border-borda">
          {FILTROS_DAS_OPINIOES.map((f) => (
            <li key={f}>
              <Link
                href={href(f)}
                aria-current={f === filtro ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center whitespace-nowrap px-3 ${f === filtro ? 'border-b-2 border-marca font-semibold' : 'text-suave hover:text-texto'}`}
              >
                {M.filtros[f]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {vazio ? <p className="text-suave">{vazio}</p> : <ListaDeOpinioes itens={itens} filtro={filtro} mais={String(mais)} fuso={tenant.fuso} />}
      {temMais && (
        <p>
          <Link href={href(filtro, mais + 1)} className="inline-flex min-h-11 items-center underline">
            {M.mostrarMais}
          </Link>
        </p>
      )}
    </main>
  );
}
