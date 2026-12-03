import type { Metadata } from 'next';
import Link from 'next/link';
import { BotaoLink } from '@/components/ui/botao';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_RECADOS } from '@/modules/mensagens/constantes';
import { listarRecados, type ItemDoRecado } from '@/modules/mensagens/recados';
import { formatarDataHora } from '@/modules/pacientes/datas';
import { AbasDeMensagens, contagensDasAbas } from '../abas';
import { paginaDaUrl } from '../lista';
import { RetornoDeRecados } from './retorno';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: MSG_RECADOS.titulo };

const R = MSG_RECADOS;

/** `?ok=enviado&n=` (1 a 500) → "Recado enviado para {n} pacientes."; fora do formato, nada. */
function retorno(sp: Record<string, string | string[] | undefined>): string {
  if (sp.ok !== 'enviado' || typeof sp.n !== 'string' || !/^\d{1,3}$/.test(sp.n)) return '';
  const n = Number(sp.n);
  return n >= 1 && n <= 500 ? R.novo.enviadoPara(n) : '';
}

const Data = ({ i, fuso }: { i: ItemDoRecado; fuso: string }) => <time dateTime={i.criadoEm.toISOString()}>{formatarDataHora(i.criadoEm, fuso)}</time>;

/**
 * US-448 "Histórico" (§6.2 "Recados", §7 item 4): as abas de Mensagens com "Recados" marcada, "Novo recado", a região viva
 * do retorno e a lista — tabela com `<caption>` e cabeçalhos `scope="col"` (Data, Recado, Para, Lido por); no celular, a
 * mesma lista em cartões. Só data, o começo do texto, o rótulo do filtro e contagens (RN-453: sem auditRead).
 */
export default async function Recados({ searchParams }: PageProps<'/painel/mensagens/recados'>) {
  const { ctx, tenant } = await requireNutri('/painel/mensagens/recados');
  const sp = await searchParams;
  const pagina = paginaDaUrl(sp.pagina);
  const [{ itens, haMais }, contagens] = await Promise.all([listarRecados(ctx, { pagina }), contagensDasAbas(ctx, tenant)]);
  const marcador = typeof sp.r === 'string' && /^[0-9a-f]{8}$/.test(sp.r) ? sp.r : '';
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-titulo text-2xl font-semibold">{R.titulo}</h1>
        <BotaoLink href="/painel/mensagens/recados/novo" prefetch={false} data-guia="novo-recado">
          {R.novoRecado}
        </BotaoLink>
      </div>
      <AbasDeMensagens atual="recados" contagens={contagens} />
      <RetornoDeRecados texto={retorno(sp)} marcador={marcador} />
      {itens.length === 0 ? (
        <p data-guia="recados-lista">{R.vazio}</p>
      ) : (
        <div data-guia="recados-lista">
          <table className="hidden w-full border-collapse overflow-hidden rounded-3xl bg-cartao text-left md:table">
            <caption className="sr-only">{R.legenda}</caption>
            <thead>
              <tr className="border-b border-borda">
                <th scope="col" className="p-3">{R.colunas.data}</th>
                <th scope="col" className="p-3">{R.colunas.recado}</th>
                <th scope="col" className="p-3">{R.colunas.para}</th>
                <th scope="col" className="p-3">{R.colunas.lidoPor}</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((i) => (
                <tr key={i.id} className="border-b border-linha align-top">
                  <td className="p-3 whitespace-nowrap"><Data i={i} fuso={tenant.fuso} /></td>
                  {/* rodada da T10 (M5): na tabela, só wrap-anywhere quebra a palavra longa (o link, a lista de etiquetas) */}
                  <td className="p-3 wrap-anywhere">{i.resumo}</td>
                  <td className="p-3 wrap-anywhere">{i.para}</td>
                  <td className="p-3 whitespace-nowrap">{R.lidoPorDe(i.lidos, i.destinatarios)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="space-y-3 md:hidden" aria-label={R.legenda}>
            {itens.map((i) => (
              <li key={i.id} className="space-y-1 rounded-2xl border border-borda bg-cartao p-3">
                <p className="text-sm text-suave"><Data i={i} fuso={tenant.fuso} /></p>
                <p className="wrap-break-word">{i.resumo}</p>
                <p className="text-sm wrap-anywhere">{i.para}</p>
                <p className="text-sm">{R.lidoPorDe(i.lidos, i.destinatarios)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {haMais && (
        <p>
          <Link href={`/painel/mensagens/recados?pagina=${pagina + 1}`} prefetch={false} className="inline-flex min-h-11 items-center text-link underline">
            {R.mostrarMais}
          </Link>
        </p>
      )}
    </main>
  );
}
