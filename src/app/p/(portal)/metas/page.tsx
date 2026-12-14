import type { Metadata } from 'next';
import { CabecalhoDetalhe } from '@/components/portal/cabecalho-detalhe';
import { requirePaciente } from '@/lib/paciente-session';
import { chaveDoRegistro, MSG_METAS } from '@/modules/metas/constantes';
import { minhasMetas } from '@/modules/metas/paciente';
import { AtualizarAoVoltar } from '../inicio/atualizar-ao-voltar';
import { ListaDeMetas } from './lista-de-metas';

export const dynamic = 'force-dynamic';
// RN-551: o <title> é fixo — o título da meta nunca vai à aba
export const metadata: Metadata = { title: MSG_METAS.portal.pagina };

const M = MSG_METAS.portal;

/**
 * US-529 / RN-548 (§4.7): "Minhas metas" — as metas que o app mostra (`META_VISIVEL`), cada uma com hoje e ontem graváveis e
 * os 5 dias anteriores em leitura. A leitura grava **um** `auditRead` de `metas` só quando há metas (`minhasMetas`).
 * Aberta por "Ver minhas metas" do card de Hoje; "Voltar para Hoje". Marca a seção Plano (`tambem`).
 * T8d (revisão final do PR 3), como Hoje: `AtualizarAoVoltar` relê a tela quando o app volta ao primeiro plano, e a `key`
 * da lista (`chaveDoRegistro`: o dia e os registros lidos) a remonta quando o servidor muda o dia — sem isso, depois da
 * meia-noite, "Hoje" já marcado não enviaria nada e "Ontem" gravaria no dia que a tela mostrava como "Hoje". Com a tela
 * visível na virada, a guarda do servidor (o `hoje` lido vai em cada pedido) recusa com "O dia virou. …".
 */
export default async function MinhasMetas() {
  const { ctx } = await requirePaciente('/p/metas');
  const { hoje, metas } = await minhasMetas(ctx);
  return (
    <>
      <CabecalhoDetalhe titulo={M.pagina} voltar={{ href: '/p/inicio', secao: 'Hoje' }} />
      <main className="flex-1 space-y-4 px-4 pb-4 pt-2">
        {metas.length === 0 ? (
          <p className="rounded-2xl border border-borda bg-cartao p-4">{M.vazio}</p>
        ) : (
          <>
            <p className="text-sm text-suave">{M.dica}</p>
            <ListaDeMetas key={chaveDoRegistro(hoje, metas)} metas={metas} hoje={hoje} />
          </>
        )}
      </main>
      <AtualizarAoVoltar />
    </>
  );
}
