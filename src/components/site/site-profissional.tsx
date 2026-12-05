import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { iniciais } from '@/app/painel/navegacao';
import { FocoNaAncora } from '@/components/foco-na-ancora';
import { classeDoBotao } from '@/components/ui/botao';
import { signFileUrl } from '@/lib/signed-url';
import { corNoEscuro } from '@/lib/tema/marca-tema';
import { formatarTelefone } from '@/modules/pacientes/telefone';
import { telaDoPortal } from '@/modules/portal/link-portal';
import { MSG_SITE, MSG_SITE_PUBLICO } from '@/modules/site/constantes';
import { corDoLinkNoSite } from '@/modules/site/estilos';
import type { SitePublico } from '@/modules/site/publico';

// RN-570: alvo de 44 px nos contatos e nas redes; RN-562: overflow-wrap: anywhere (um e-mail ou endereço longo não rola a 320 px)
const LINK = 'inline-flex min-h-11 max-w-full items-center wrap-anywhere text-link underline underline-offset-2';
const CARTAO = 'space-y-3 rounded-3xl border border-borda bg-cartao p-5';
const TITULO = 'font-titulo text-xl font-semibold';

/** "AAAA-MM" → "novembro de 2026" (a data exata da opinião nunca sai do banco; só o mês). */
const mesEAno = (mes: string) => {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, 1)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

/** O endereço sem o esquema (o texto visível do "Outro site"). */
const semEsquema = (url: string) => url.replace(/^https:\/\//, '').replace(/\/$/, '');

function Secao({ id, titulo, children }: { id: string; titulo: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={CARTAO}>
      <h2 id={id} className={TITULO}>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

function Lista({ itens }: { itens: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {itens.map((item) => (
        <li key={item} className="wrap-anywhere">
          {item}
        </li>
      ))}
    </ul>
  );
}

/**
 * Plano 28 (US-563, RN-562, RN-565, RN-567, RN-570, RN-573, §7.2): o site profissional — o mesmo componente na página
 * pública e na prévia. Um `h1` (nome), um `h2` por seção, `main` e `footer`. A seção "Agendar consulta" (`#agendar`,
 * `tabIndex={-1}`: o botão "Escolher um horário" leva o foco a ela) só com `agendar` (o formulário, ou o texto da prévia).
 * Na página pública, o wrapper leva `data-tema="sistema"` (segue o aparelho) e a cor do consultório; na prévia, fica dentro
 * do layout do painel, que já põe o tema da usuária e a cor. A foto é assinada no render (`signFileUrl`, 5 min, regra 9).
 * Sem preço, desconto, resultado nem foto de paciente (RN-573): o objeto do site não tem campo para isso.
 */
export function SiteProfissional({ site, agendar, previa = false, topo }: { site: SitePublico; agendar: ReactNode | null; previa?: boolean; topo?: ReactNode }) {
  const links = corDoLinkNoSite(site.cor, site.estilo);
  const cores = { '--nd-site-link-claro': links.claro, '--nd-site-link-escuro': links.escuro } as CSSProperties;
  const { email, telefone, whatsapp } = site.contatos;
  const temContato = !!(email || telefone || whatsapp || site.redes.length);

  const pagina = (
    <div data-estilo-site={site.estilo} style={cores} className={`${previa ? '' : 'min-h-dvh '}bg-fundo font-sans text-texto`}>
      <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:px-6">
        {topo}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          {site.fotoPath ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL assinada de 5 min (rota própria), sem o otimizador do Next
            <img src={signFileUrl(site.fotoPath)} alt={MSG_SITE.fotoAlt(site.nome)} width={128} height={128} className="size-32 shrink-0 rounded-full border border-borda object-cover" />
          ) : (
            <div aria-hidden="true" className="flex size-32 shrink-0 items-center justify-center rounded-full border border-borda bg-cartao font-titulo text-4xl font-semibold text-suave">
              {iniciais(site.nome)}
            </div>
          )}
          <div className="min-w-0 space-y-1">
            <h1 className="wrap-anywhere font-titulo text-3xl font-semibold">{site.nome}</h1>
            <p className="text-suave">{site.crn ? MSG_SITE_PUBLICO.nutricionistaCrn(site.crn) : MSG_SITE_PUBLICO.nutricionista}</p>
            {site.chamada && <p className="wrap-anywhere text-lg">{site.chamada}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {agendar && (
            <a href="#agendar" className={classeDoBotao('primario')}>
              {MSG_SITE_PUBLICO.escolherHorario}
            </a>
          )}
          <Link href={telaDoPortal('/p/agenda', site.tenantId)} className={classeDoBotao('secundario')}>
            {MSG_SITE_PUBLICO.entrar}
          </Link>
        </div>
        {site.apresentacao && (
          <Secao id="sobre-titulo" titulo={MSG_SITE_PUBLICO.sobre}>
            <p className="whitespace-pre-line wrap-anywhere">{site.apresentacao}</p>
          </Secao>
        )}
        {site.areas.length > 0 && (
          <Secao id="areas-titulo" titulo={MSG_SITE_PUBLICO.areas}>
            <Lista itens={site.areas} />
          </Secao>
        )}
        {site.formacao.length > 0 && (
          <Secao id="formacao-titulo" titulo={MSG_SITE_PUBLICO.formacao}>
            <Lista itens={site.formacao} />
          </Secao>
        )}
        {site.locais.length > 0 && (
          <Secao id="onde-titulo" titulo={MSG_SITE_PUBLICO.ondeAtendo}>
            <ul className="space-y-2">
              {site.locais.map((l, i) => (
                <li key={`${i}-${l.nome}`} className="wrap-anywhere">
                  <span className="font-semibold">{l.nome}</span>
                  {l.cidade && <span> · {l.cidade}</span>}
                  {l.endereco && <span className="block text-suave">{l.endereco}</span>}
                </li>
              ))}
            </ul>
          </Secao>
        )}
        {(site.opinioes.itens.length > 0 || site.opinioes.media !== null) && (
          <Secao id="opinioes-titulo" titulo={MSG_SITE_PUBLICO.opinioes}>
            {site.opinioes.media !== null && site.opinioes.total !== null && <p className="font-semibold">{MSG_SITE_PUBLICO.opinioesResumo(site.opinioes.media, site.opinioes.total)}</p>}
            {site.opinioes.itens.length > 0 && (
              <ul className="space-y-3">
                {site.opinioes.itens.map((o, i) => (
                  <li key={`${o.mes}-${i}`} className="space-y-1 rounded-2xl border border-borda p-3">
                    <p className="flex flex-wrap items-center gap-x-2">
                      {/* as estrelas são texto ("4 de 5"); os ícones são só enfeite */}
                      <span aria-hidden="true" className="inline-flex gap-0.5 text-texto">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <svg key={n} viewBox="0 0 20 20" className="size-4" fill={n <= o.nota ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5">
                            <path d="M10 1.8l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L10 14.2l-5 2.8 1.2-5.6L2 7.6l5.6-.6z" strokeLinejoin="round" />
                          </svg>
                        ))}
                      </span>
                      <span className="font-semibold">{MSG_SITE_PUBLICO.opiniaoNota(o.nota)}</span>
                      <span className="wrap-anywhere">{o.nome}</span>
                      <span className="text-suave">{mesEAno(o.mes)}</span>
                    </p>
                    {o.comentario && <p className="whitespace-pre-line wrap-anywhere">{o.comentario}</p>}
                    {o.resposta && (
                      <div className="rounded-2xl bg-linha p-3">
                        <p className="font-semibold">{MSG_SITE_PUBLICO.respostaDe(site.nome)}</p>
                        <p className="whitespace-pre-line wrap-anywhere">{o.resposta}</p>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-sm text-suave">{MSG_SITE_PUBLICO.opinioesAviso}</p>
          </Secao>
        )}
        {agendar && (
          <section id="agendar" tabIndex={-1} aria-labelledby="agendar-titulo" className={`scroll-mt-4 ${CARTAO}`}>
            <h2 id="agendar-titulo" className={TITULO}>
              {MSG_SITE_PUBLICO.agendar}
            </h2>
            {agendar}
          </section>
        )}
        {temContato && (
          <Secao id="contato-titulo" titulo={MSG_SITE_PUBLICO.contato}>
            <ul className="space-y-1">
              {email && (
                <li>
                  <a href={`mailto:${email}`} className={LINK}>
                    {email}
                  </a>
                </li>
              )}
              {telefone && (
                <li>
                  <a href={`tel:${telefone}`} className={LINK}>
                    {formatarTelefone(telefone)}
                  </a>
                </li>
              )}
              {whatsapp && (
                <li>
                  {/* o aviso visível, ligado ao link por aria-describedby (provisório, para a Debby) */}
                  <a href={whatsapp} aria-describedby="whatsapp-aviso" className={LINK}>
                    {MSG_SITE_PUBLICO.whatsapp}
                  </a>
                  <p id="whatsapp-aviso" className="text-sm text-suave">
                    {MSG_SITE_PUBLICO.whatsappAviso}
                  </p>
                </li>
              )}
              {site.redes.map((r) => {
                const visivel = r.campo === 'linkSite' ? semEsquema(r.url) : r.rotulo;
                return (
                  <li key={r.campo}>
                    <a href={r.url} target="_blank" rel="noopener noreferrer" aria-label={MSG_SITE_PUBLICO.rede(visivel, site.nome)} className={LINK}>
                      {visivel}
                    </a>
                  </li>
                );
              })}
            </ul>
          </Secao>
        )}
      </main>
      <footer className="mx-auto w-full max-w-3xl space-y-1 px-4 pb-8 text-sm text-suave sm:px-6">
        <p className="wrap-anywhere">{site.crn ? MSG_SITE_PUBLICO.rodape(site.nome, site.crn) : `${site.nome} · ${MSG_SITE_PUBLICO.nutricionista}`}</p>
        <p>{MSG_SITE_PUBLICO.criadoCom}</p>
      </footer>
      {/* "Escolher um horário" e as semanas do formulário (#agendar): o foco vai à seção, não fica no topo */}
      {agendar && !previa && <FocoNaAncora />}
    </div>
  );
  if (previa) return pagina;
  const marca = { '--nd-marca-base': site.cor, '--nd-marca-clara': corNoEscuro(site.cor) } as CSSProperties;
  return (
    <div data-tema="sistema" style={marca}>
      {pagina}
    </div>
  );
}
