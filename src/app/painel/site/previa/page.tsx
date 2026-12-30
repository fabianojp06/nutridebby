import type { Metadata } from 'next';
import Link from 'next/link';
import { RecursoBloqueado } from '@/components/recurso-bloqueado';
import { SiteProfissional } from '@/components/site/site-profissional';
import { Aviso } from '@/components/ui/aviso';
import { requireNutri } from '@/lib/tenant-session';
import { planoEfetivo, podeUsar } from '@/modules/planos/recursos';
import { MSG_SITE, MSG_SITE_PUBLICO } from '@/modules/site/constantes';
import { carregarPreviaDoSite } from '@/modules/site/publico';

export const dynamic = 'force-dynamic';
// RN-571: a prévia nunca é indexada
export const metadata: Metadata = { title: MSG_SITE.titulo, robots: { index: false } };

/**
 * Plano 28 (US-562, RN-570): a prévia do site — o que está salvo, publicado ou não —, só para a sessão `nutri`
 * (`requireNutri`, RN-560). Fica dentro do layout do painel (segue o tema da usuária, RN-567). No lugar do formulário de
 * agendamento, um texto: nada de pedido nem e-mail com código vindo da prévia. Sem CRN ou nome profissional, o aviso de
 * publicar (o site não iria ao ar assim).
 */
export default async function PreviaDoSitePage() {
  const { ctx, tenant } = await requireNutri('/painel/site/previa');
  if (!podeUsar(tenant, 'site_profissional')) {
    return (
      <main className="mx-auto w-full max-w-[1360px] space-y-6 p-4 md:p-6">
        <RecursoBloqueado recurso="site_profissional" planoAtual={planoEfetivo(tenant)} nivel={1} />
      </main>
    );
  }
  const { site, perfilCompleto, agendamento } = await carregarPreviaDoSite(ctx);
  const faixa = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-aviso bg-aviso-fundo p-3 text-aviso">
        <p className="font-semibold">{MSG_SITE_PUBLICO.previaFaixa}</p>
        <Link href="/painel/site" className="inline-flex min-h-11 items-center underline underline-offset-2">
          {MSG_SITE_PUBLICO.voltarAoEditor}
        </Link>
      </div>
      {!perfilCompleto && (
        <Aviso tipo="aviso" papel="nenhum">
          {MSG_SITE.publicarSemPerfil}
        </Aviso>
      )}
    </div>
  );
  return <SiteProfissional site={site} previa topo={faixa} agendar={agendamento ? <p className="text-suave">{MSG_SITE_PUBLICO.previaFormulario}</p> : null} />;
}
