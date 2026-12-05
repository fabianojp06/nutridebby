import Link from 'next/link';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { Botao, classeDoBotao } from '@/components/ui/botao';
import { Selo } from '@/components/ui/selo';
import { formatarDataNoFuso } from '@/modules/pacientes/datas';
import { CANAIS_DO_PEDIDO, MSG_OPINIOES, ROTULO_DA_NOTA, type FiltroDasOpinioes } from '@/modules/site/constantes';
import type { OpiniaoDaLista } from '@/modules/site/opinioes';
import { apagarAPedidoAction, apagarRespostaAction, naoPublicarAction, publicarAction } from './actions';
import { ResponderForm } from './responder-form';

const M = MSG_OPINIOES;

/** Os campos que todo formulário da lista leva: o `id` e a `versao` da opinião (RN-579), o foco seguinte e o filtro. */
function Campos({ o, proxima, filtro, mais }: { o: OpiniaoDaLista; proxima: string; filtro: string; mais: string }) {
  return (
    <>
      <input type="hidden" name="id" value={o.id} />
      <input type="hidden" name="versao" value={o.versao} />
      <input type="hidden" name="proxima" value={proxima} />
      <input type="hidden" name="situacao" value={filtro} />
      <input type="hidden" name="mais" value={mais} />
    </>
  );
}

/**
 * Plano 28 (US-567, §7.3, RN-579 a RN-581): a lista das opiniões. A nutricionista não edita nem apaga a opinião: só publica,
 * não publica e responde (SP-D18, SP-D19). Sem `auditRead` (RN-598).
 */
export function ListaDeOpinioes({ itens, filtro, mais, fuso }: { itens: OpiniaoDaLista[]; filtro: FiltroDasOpinioes; mais: string; fuso: string }) {
  return (
    <ul data-guia="opinioes-lista" className="space-y-4">
      {itens.map((o, i) => {
        const proxima = itens[i + 1]?.id ?? '';
        const campos = { o, proxima, filtro, mais };
        const publicavel = o.autorizou && !o.sinal;
        return (
          <li key={o.id} id={`opiniao-${o.id}`} tabIndex={-1} className="space-y-3 rounded-3xl border border-borda bg-cartao p-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Selo>{M.selos[o.situacao]}</Selo>
              <span className="font-semibold">
                {M.nota(o.nota)} <span className="sr-only">— {ROTULO_DA_NOTA[o.nota as 1 | 2 | 3 | 4 | 5]}</span>
              </span>
              <span>{o.nomePaciente}</span>
              <span className="text-suave">{M.apareceComo(o.nomeNoSite)}</span>
              <span className="text-suave">{formatarDataNoFuso(o.criadaEm, fuso)}</span>
              <span className="text-suave">{o.autorizou ? M.autorizou : M.naoAutorizou}</span>
            </div>
            {o.foraDoSite && <Selo variante="alerta">{o.foraDoSite === 'menor' ? M.foraDoSiteMenor : M.foraDoSiteSemData}</Selo>}
            {o.comentario && <p className="whitespace-pre-line">{o.comentario}</p>}
            {o.resposta && (
              <p className="rounded-2xl bg-linha p-3">
                <span className="font-semibold">{M.respostaDeNutri}: </span>
                <span className="whitespace-pre-line">{o.resposta}</span>
              </p>
            )}
            {!o.autorizou && <p className="text-suave">{M.semAutorizacao}</p>}
            {o.autorizou && o.sinal && <p className="text-suave">{M.sinalDeResultado}</p>}
            <div className="flex flex-wrap items-center gap-3">
              {o.situacao !== 'publicada' && publicavel && (
                <form action={publicarAction}>
                  <Campos {...campos} />
                  <Botao type="submit">{M.publicar}</Botao>
                </form>
              )}
              {o.situacao !== 'nao_publicada' && (
                <form action={naoPublicarAction}>
                  <Campos {...campos} />
                  <Botao type="submit" variante="secundario">
                    {M.naoPublicar}
                  </Botao>
                </form>
              )}
              <Link href={`/painel/pacientes/${o.patientId}`} className="inline-flex min-h-11 items-center underline">
                {M.abrirFicha}
              </Link>
            </div>
            <div className="flex flex-wrap items-start gap-3">
              <ResponderForm id={o.id} versao={o.versao} proxima={proxima} filtro={filtro} mais={mais} resposta={o.resposta} />
              {o.resposta && (
                <form action={apagarRespostaAction}>
                  <Campos {...campos} />
                  <ConfirmarBotao className={classeDoBotao('secundario')} mensagem={M.confirmarApagarResposta}>
                    {M.apagarResposta}
                  </ConfirmarBotao>
                </form>
              )}
            </div>
            {o.semAcesso && (
              <details className="rounded-2xl border border-borda p-3">
                <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">{M.apagarAPedido.botao}</summary>
                <form action={apagarAPedidoAction} className="mt-2 space-y-2">
                  <Campos {...campos} />
                  <p className="text-sm text-suave">{M.apagarAPedido.explicacao}</p>
                  <p className="font-medium">{M.apagarAPedido.pergunta}</p>
                  <label htmlFor={`canal-${o.id}`} className="block">
                    {M.apagarAPedido.canal}
                  </label>
                  <select id={`canal-${o.id}`} name="canal" required defaultValue="" className="min-h-11 rounded-xl border border-campo bg-cartao px-2">
                    <option value="" disabled>
                      —
                    </option>
                    {CANAIS_DO_PEDIDO.map((c) => (
                      <option key={c} value={c}>
                        {M.apagarAPedido.canais[c]}
                      </option>
                    ))}
                  </select>
                  <ConfirmarBotao className={classeDoBotao('secundario')} mensagem={M.apagarAPedido.pergunta}>
                    {M.apagarAPedido.confirmar}
                  </ConfirmarBotao>
                </form>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
