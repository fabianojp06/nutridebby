import { RecursoBloqueado } from '@/components/recurso-bloqueado';
import { planoEfetivo, podeUsar } from '@/modules/planos/recursos';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { Aviso } from '@/components/ui/aviso';
import { classeDoBotao } from '@/components/ui/botao';
import { getEnv } from '@/env';
import { signFileUrl } from '@/lib/signed-url';
import { requireNutri } from '@/lib/tenant-session';
import { urlDoApp } from '@/lib/url-do-app';
import { formatarDataNoFuso } from '@/modules/pacientes/datas';
import { MSG_SITE, RETORNOS_DO_SITE, type RetornoDoSite as Retorno } from '@/modules/site/constantes';
import { carregarSite, perfilIncompleto } from '@/modules/site/site';
import { iniciais } from '../navegacao';
import { AbasDoSite } from './abas';
import { tirarDoArAction } from './actions';
import { EditorDoSite } from './editor-form';
import { EnderecoDoSite } from './endereco';
import { FotoDoSite } from './foto-form';
import { BotaoPublicar, ProvedorDoEditor } from './publicar';
import { RetornoDoSite } from './retorno';

export const dynamic = 'force-dynamic';

const MSG_RETORNO: Record<Exclude<Retorno, 'salvo'>, string> = {
  publicado: MSG_SITE.publicado,
  retirado: MSG_SITE.retirado,
};

/**
 * Plano 28 (US-560 a US-562, §7.1): o editor do site profissional. Só a sessão `nutri` (`requireNutri`, RN-560). A linha
 * não nasce na abertura (RN-561): sem ela, o editor mostra os padrões. A foto tem formulário próprio, fora do editor
 * (RN-568); "Publicar site" é um botão do formulário do editor (salva e publica, SP-D45), no topo com `form=` (o id vem de
 * `ids.ts`, nunca de um módulo `'use client'`); "Tirar do ar" pede confirmação.
 */
export default async function SitePage({ searchParams }: PageProps<'/painel/site'>) {
  const { tenant, ctx } = await requireNutri('/painel/site');
  if (!podeUsar(tenant, 'site_profissional')) {
    return (
      <main className="mx-auto w-full max-w-[1360px] space-y-6 p-4 md:p-6">
        <RecursoBloqueado recurso="site_profissional" planoAtual={planoEfetivo(tenant)} nivel={1} />
      </main>
    );
  }
  const sp = await searchParams;
  const ok = RETORNOS_DO_SITE.find((r) => r === sp.ok) ?? null;
  const envio = typeof sp.envio === 'string' ? sp.envio : '';
  // "Tirar do ar" marca o retorno com `n=` (não com `envio=`, que remontaria o editor e perderia o que não foi salvo)
  const n = typeof sp.n === 'string' ? sp.n : '';
  const { site, opinioesNovas } = await carregarSite(ctx);
  const publicado = site.publicadoEm !== null;
  const retorno = ok === null ? '' : ok === 'salvo' ? (publicado ? MSG_SITE.salvoNoAr : MSG_SITE.salvo) : MSG_RETORNO[ok];
  const url = urlDoApp(getEnv().APP_URL, `/n/${tenant.slug}`);
  const nome = tenant.nomeProfissional ?? tenant.nomeExibicao;

  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-6 p-4 md:p-6">
      <AbasDoSite novas={opinioesNovas} />
      <h1 className="font-titulo text-2xl font-semibold">{MSG_SITE.titulo}</h1>
      <RetornoDoSite texto={retorno} marcador={`${ok ?? ''}|${envio}|${n}`} />
      <ProvedorDoEditor>
        <section aria-label={MSG_SITE.secaoSituacao} data-guia="site-situacao" className="space-y-3 rounded-3xl border border-borda bg-cartao p-5">
          <p className="font-semibold">{publicado ? MSG_SITE.publicadoEm(formatarDataNoFuso(site.publicadoEm!, tenant.fuso)) : MSG_SITE.naoPublicado}</p>
          {perfilIncompleto(site, tenant) && (
            <Aviso tipo="aviso" papel="nenhum">
              {MSG_SITE.perfilIncompleto}
            </Aviso>
          )}
          {!publicado && (
            <p className="text-suave">{tenant.agendamentoPublicoAtivo ? MSG_SITE.naoPublicadoComAgendamento(tenant.slug) : MSG_SITE.naoPublicadoSemAgendamento(tenant.slug)}</p>
          )}
          <EnderecoDoSite url={url} />
          <div data-guia="site-publicar" className="flex flex-wrap items-center gap-3">
            <a href="/painel/site/previa" target="_blank" rel="noopener" aria-label={MSG_SITE.verPreviaNovaAba} aria-describedby="previa-ajuda" className={classeDoBotao('secundario')}>
              {MSG_SITE.verPrevia}
            </a>
            <BotaoPublicar />
            {publicado && (
              <form action={tirarDoArAction}>
                <ConfirmarBotao className={classeDoBotao('secundario')} mensagem={MSG_SITE.confirmarTirarDoAr}>
                  {MSG_SITE.tirarDoAr}
                </ConfirmarBotao>
              </form>
            )}
            <p id="previa-ajuda" className="w-full text-sm text-suave">
              {MSG_SITE.previaMostraSalvo}
            </p>
          </div>
        </section>
        <FotoDoSite url={site.fotoPath ? signFileUrl(site.fotoPath) : null} alt={MSG_SITE.fotoAlt(nome)} iniciais={iniciais(nome)} />
        <EditorDoSite
          envio={envio}
          inicial={{
            chamada: site.chamada,
            apresentacao: site.apresentacao,
            areas: site.areas,
            formacao: site.formacao,
            links: site.links,
            estilo: site.estilo,
            indexavel: site.indexavel,
            mostrarEmail: site.mostrarEmail,
            mostrarTelefone: site.mostrarTelefone,
            mostrarWhatsapp: site.mostrarWhatsapp,
            mostrarLocais: site.mostrarLocais,
          }}
          contatos={{ email: !!tenant.contatoEmail, telefone: !!tenant.contatoTelefoneE164 }}
        />
      </ProvedorDoEditor>
    </main>
  );
}
