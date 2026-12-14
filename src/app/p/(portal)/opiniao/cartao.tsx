import { CARTAO } from '@/components/portal/estilos';
import { formatarDataNoFuso } from '@/modules/pacientes/datas';
import { MSG_OPINIAO_PACIENTE as MSG, NOTAS_DA_OPINIAO, ROTULO_DA_NOTA } from '@/modules/site/constantes';
import type { MinhaOpiniao } from '@/modules/site/opinioes';

export const CARTAO_DA_OPINIAO = `${CARTAO} wrap-anywhere`;

/**
 * A opinião enviada (US-566): data, nota, comentário e a situação no site. Comum a `/p/opiniao` e à visão mínima com o
 * termo do app pendente (`/p/termo/opiniao`, normas I-2 da T7).
 */
export function CartaoDaOpiniao({ opiniao: o, noSite, fuso }: { opiniao: NonNullable<MinhaOpiniao['opiniao']>; noSite: boolean; fuso: string }) {
  const nota = NOTAS_DA_OPINIAO.find((k) => k === o.nota);
  return (
    <div className={CARTAO_DA_OPINIAO}>
      <p className="text-sm text-suave">{MSG.enviadaEm(formatarDataNoFuso(o.enviadaEm, fuso))}</p>
      {nota && <p className="font-semibold">{MSG.nota(nota, ROTULO_DA_NOTA[nota])}</p>}
      {o.comentario && <p className="whitespace-pre-line">{o.comentario}</p>}
      {/* "No site" só com o site no ar mostrando opiniões; "Ainda não…" só quando ela pode publicar (autorizada) */}
      {noSite && o.situacao === 'publicada' && <p className="font-semibold">{MSG.noSite}</p>}
      {noSite && o.situacao !== 'publicada' && o.autorizacaoVersao && <p>{MSG.aindaNaoNoSite}</p>}
    </div>
  );
}

/** O retorno das ações (`?ok=` da lista fechada, nunca o texto da URL) e a marca da ação (`&t=`, interface I1/M6). */
export function retornoDaBusca(busca: Record<string, string | string[] | undefined>, lista: readonly string[], msg: Readonly<Record<string, string>>): { texto: string; marca: string } {
  const ok = busca.ok;
  const t = busca.t;
  return {
    texto: typeof ok === 'string' && lista.includes(ok) ? (msg[ok] ?? '') : '',
    marca: typeof t === 'string' && /^[0-9a-z]{1,32}$/.test(t) ? t : '',
  };
}
