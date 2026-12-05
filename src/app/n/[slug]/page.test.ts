import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

// S-5 (débitos pré-go-live): "Entrar (já sou paciente)" leva o consultório (?v=) — com 2+ vínculos, abre a agenda do
// consultório desta página, não o do cookie.
// Plano 28 (US-563, RN-562, RN-565, RN-570, RN-571, RN-573, §7.2): o site profissional no mesmo endereço.
const carregar = vi.hoisted(() => vi.fn());
const site = vi.hoisted(() => vi.fn());
vi.mock('@/modules/agenda/agendamento-publico', () => ({ carregarPaginaPublica: carregar }));
// Plano 23 (T4): o formulário de verdade (escolha do local e horários); só o widget do Turnstile fica de fora
vi.mock('@/components/turnstile-widget', () => ({ TurnstileWidget: () => null }));
vi.mock('@/env', () => ({ getEnv: () => ({ TURNSTILE_SITE_KEY: 'k', FILE_URL_SECRET: 's'.repeat(32) }) }));
vi.mock('@/modules/site/publico', async (orig) => ({ ...(await orig<typeof import('@/modules/site/publico')>()), sitePublicoDaRequisicao: site }));

const { default: PaginaPublica, generateMetadata } = await import('./page');
const { MSG_AGENDA, MSG_PUBLICO } = await import('@/modules/agenda/constantes');
const { MSG_SITE_PUBLICO } = await import('@/modules/site/constantes');

const CONSULTORIO = '11111111-1111-4111-8111-111111111111';
const CENTRO = '22222222-2222-4222-8222-222222222222';
const ATIVA = {
  estado: 'ativa',
  tenantId: '0b6f4a52-6c63-4a39-9d52-6a3b8a0e1f11',
  nome: 'Debby Silva',
  cabecalho: { nome: 'Debby Silva', crn: null as string | null },
  locais: [{ id: CONSULTORIO, nome: 'Consultório', tipo: 'presencial', cidade: 'Santos', endereco: null }],
  localInicial: CONSULTORIO as string | null,
  semana: '2026-10-12',
  primeira: '2026-10-12',
  ultima: '2026-12-01',
  horarios: [] as unknown[],
};
const horario = (hora: string, localId: string) => ({ inicio: `2026-10-15T${hora}:00.000Z`, dia: 'qui., 15/10', data: '2026-10-15', hora, modalidades: ['presencial'], localId });
const render = async (searchParams: Record<string, string> = {}) =>
  renderToStaticMarkup(await PaginaPublica({ params: Promise.resolve({ slug: 'debby' }), searchParams: Promise.resolve(searchParams) } as never));
/** A tag `<input …>` do rádio com este valor. */
const radio = (html: string, valor: string) => new RegExp(`<input[^>]*value="${valor}"[^>]*>`).exec(html)?.[0] ?? '';
const SITE = {
  tenantId: ATIVA.tenantId,
  nome: 'Débora Silva',
  crn: 'CRN-3 12345',
  cor: '#1d6b5a',
  estilo: 'verde',
  indexavel: true,
  fotoPath: null as string | null,
  chamada: 'Nutricionista clínica e esportiva' as string | null,
  apresentacao: 'Atendo adultos.\n\nNo consultório e on-line.' as string | null,
  areas: ['Nutrição esportiva', 'Saúde da mulher'],
  formacao: ['Graduação em Nutrição — Universidade X (2015)'],
  redes: [] as { campo: string; rotulo: string; url: string }[],
  contatos: {} as Record<string, string>,
  locais: [] as { nome: string; cidade: string | null; endereco: string | null; online: boolean }[], // Plano 28 (T10a)
  opinioes: { media: null as string | null, total: null as number | null, itens: [] as { nota: number; comentario: string | null; nome: string; mes: string; resposta: string | null }[] },
};
const props = { params: Promise.resolve({ slug: 'debby' }), searchParams: Promise.resolve({}) } as never;
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const titulos2 = (h: string) => [...h.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);

beforeEach(() => {
  carregar.mockReset();
  site.mockReset();
  site.mockResolvedValue(null);
});

describe('/n/[slug]: "Entrar (já sou paciente)"', () => {
  it('vai a /p/agenda com o consultório da página (?v=)', async () => {
    carregar.mockResolvedValue(ATIVA);
    const html = await render();
    expect(html).toContain(`href="/p/agenda?v=${ATIVA.tenantId}"`);
    expect(html).toContain('Entrar (já sou paciente)');
  });
});

describe('/n/[slug]: Plano 23 (US-403, I-13)', () => {
  it('dois locais: "Onde você quer ser atendido?" com "Nome · Cidade" e o endereço só quando a projeção o traz (Mostrar o endereço); os horários são do local escolhido', async () => {
    carregar.mockResolvedValue({
      ...ATIVA,
      locais: [ATIVA.locais[0], { id: CENTRO, nome: 'Clínica Centro', tipo: 'presencial', cidade: 'Campinas', endereco: 'Av. Central, 500' }],
      localInicial: CENTRO,
      horarios: [horario('08:00', CONSULTORIO), horario('09:00', CENTRO)],
    });
    const html = await render({ local: CENTRO });
    expect(html).toContain('Onde você quer ser atendido?');
    expect(html).toContain('Consultório · Santos');
    expect(html).toContain('Clínica Centro · Campinas');
    expect(html).toContain('Av. Central, 500');
    expect(radio(html, CENTRO)).toContain('checked');
    expect(radio(html, CONSULTORIO)).not.toContain('checked');
    expect(html).toContain('09:00');
    expect(html).not.toContain('08:00'); // o horário do outro local fica fora até trocar o local
    expect(carregar).toHaveBeenCalledWith('debby', expect.objectContaining({ local: CENTRO }));
  });

  it('um local só: sem a escolha (o local vai num campo escondido)', async () => {
    carregar.mockResolvedValue({ ...ATIVA, horarios: [horario('08:00', CONSULTORIO)] });
    const html = await render();
    expect(html).not.toContain('Onde você quer ser atendido?');
    expect(html).toMatch(new RegExp(`<input type="hidden" name="localId" value="${CONSULTORIO}"`));
    expect(html).toContain('08:00');
  });

  it('cabeçalho: "{nome} · Nutricionista · {CRN}"; sem CRN, "{nome} · Nutricionista"', async () => {
    carregar.mockResolvedValue({ ...ATIVA, cabecalho: { nome: 'Débora Silva Lima', crn: 'CRN-3 12345/P' } });
    expect(await render()).toContain('Débora Silva Lima · Nutricionista · CRN-3 12345/P');
    carregar.mockResolvedValue(ATIVA);
    const html = await render();
    expect(html).toContain('Debby Silva · Nutricionista');
    expect(html).not.toContain('Nutricionista ·');
  });
});

describe('/n/[slug]: Plano 23 (RN-429, AG-D21): ponto de coleta', () => {
  const FRASE =
    'Até a resposta, guardamos seu nome, e-mail, telefone e o número de rede (IP) do seu aparelho só para este pedido. Se ele não for aceito ou o horário passar, apagamos esses dados depois de 24 horas, na limpeza diária.';
  it('com a chave dos pedidos ligada, a frase aparece antes de enviar; desligada, não', async () => {
    carregar.mockResolvedValue({ ...ATIVA, confirmarPedidos: true, horarios: [horario('08:00', CONSULTORIO)] });
    const html = await render();
    expect(html).toContain(FRASE);
    expect(html.indexOf(FRASE)).toBeLessThan(html.indexOf('Enviar código'));
    carregar.mockResolvedValue({ ...ATIVA, confirmarPedidos: false, horarios: [horario('08:00', CONSULTORIO)] });
    expect(await render()).not.toContain(FRASE);
  });
});

describe('/n/[slug]: Plano 23 (revisão da T7, RN-429): ponto de coleta também na etapa do código', () => {
  const FRASE = 'Até a resposta, guardamos seu nome, e-mail, telefone e o número de rede (IP) do seu aparelho só para este pedido.';
  it('a chave que `solicitarCodigo` devolveu ligada → a frase antes de "Confirmar agendamento"; desligada → sem a frase', async () => {
    const { EtapaDoCodigo } = await import('./agendar-form');
    const ligada = renderToStaticMarkup(EtapaDoCodigo({ email: 'ana@ex.com', pontoDeColeta: true, enviando: false }));
    expect(ligada).toContain(FRASE);
    expect(ligada.indexOf(FRASE)).toBeLessThan(ligada.indexOf('Confirmar agendamento'));
    expect(ligada).toContain('Enviamos um código de 6 dígitos para ana@ex.com');
    expect(renderToStaticMarkup(EtapaDoCodigo({ email: 'ana@ex.com', pontoDeColeta: false, enviando: false }))).not.toContain(FRASE);
  });
});

describe('/n/[slug]: ordem dos estados (RN-570)', () => {
  it('tenant inexistente → 404', async () => {
    carregar.mockResolvedValue({ estado: 'nao_encontrada' });
    await expect(render()).rejects.toThrow();
  });

  it('suspenso → "conta indisponível", como hoje, mesmo com o site publicado', async () => {
    carregar.mockResolvedValue({ estado: 'suspensa', nome: 'Debby Silva' });
    site.mockResolvedValue(SITE);
    const h = await render();
    expect(texto(h)).toContain(MSG_AGENDA.contaIndisponivel);
    expect(h).not.toContain('data-estilo-site');
  });

  it('sem site: a página de hoje (agendamento ou desativada), sem o wrapper do site', async () => {
    carregar.mockResolvedValue(ATIVA);
    let h = await render();
    expect(h).toMatch(new RegExp(`<h1[^>]*>${MSG_PUBLICO.titulo(ATIVA.nome)}</h1>`));
    expect(h).toContain('id="horario"');
    expect(h).not.toContain('<h3 id="horario"');
    expect(h).not.toContain('data-estilo-site');
    carregar.mockResolvedValue({ estado: 'desativada', nome: 'Debby Silva' });
    h = await render();
    expect(texto(h)).toContain(MSG_PUBLICO.indisponivel);
    expect(h).not.toContain('data-estilo-site');
  });

  it('site publicado com o agendamento ligado: o site, com "Escolher um horário" e a seção #agendar (tabIndex=-1) com o formulário em h3', async () => {
    carregar.mockResolvedValue(ATIVA);
    site.mockResolvedValue(SITE);
    const h = await render();
    expect(h).toMatch(/<div data-tema="sistema"[^>]*>/);
    expect(h).toContain('data-estilo-site="verde"');
    expect(h).toMatch(/<h1[^>]*>Débora Silva<\/h1>/);
    expect(texto(h)).toContain('Nutricionista · CRN-3 12345');
    expect(texto(h)).toContain('Nutricionista clínica e esportiva');
    expect(h).toMatch(/<a [^>]*href="#agendar"[^>]*>Escolher um horário<\/a>/);
    expect(/<section [^>]*id="agendar"[^>]*>/.exec(h)?.[0]).toMatch(/tabindex="-1"/i);
    expect(h).toMatch(/<h2 id="agendar-titulo"[^>]*>Agendar consulta<\/h2>/);
    expect(h).toContain('<h3 id="horario"');
    expect(h).toContain(`href="/p/agenda?v=${ATIVA.tenantId}"`);
    // a página de hoje não aparece junto
    expect(h).not.toContain(MSG_PUBLICO.titulo(ATIVA.nome));
  });

  it('site publicado com o agendamento desligado: sem a seção "Agendar consulta" e sem "Escolher um horário"; no topo, só "Entrar"', async () => {
    carregar.mockResolvedValue({ estado: 'desativada', nome: 'Debby Silva' });
    site.mockResolvedValue(SITE);
    const h = await render();
    expect(h).toContain('data-estilo-site="verde"');
    expect(h).not.toContain('id="agendar"');
    expect(h).not.toContain('Escolher um horário');
    expect(h).not.toContain('id="horario"');
    expect(h).toContain('Entrar (já sou paciente)');
    expect(texto(h)).not.toContain(MSG_PUBLICO.indisponivel);
  });
});

describe('/n/[slug]: o site (US-563, RN-562, RN-565, RN-573, §7.2)', () => {
  beforeEach(() => carregar.mockResolvedValue(ATIVA));

  it('opiniões (US-569): com a média e as opiniões — "{média} de 5 · {n} opiniões", "{n} de 5", nome, mês e ano, comentário, resposta e o aviso, antes de "Agendar consulta"; sem nenhuma, nada', async () => {
    site.mockResolvedValue(SITE);
    expect(titulos2(await render())).not.toContain('Opiniões de pacientes');
    site.mockResolvedValue({
      ...SITE,
      opinioes: {
        media: '4,6',
        total: 7,
        itens: [
          { nota: 5, comentario: 'Atendimento atencioso.', nome: 'Ana S.', mes: '2026-11', resposta: 'Obrigada pela confiança!' },
          { nota: 4, comentario: null, nome: 'Paciente', mes: '2026-10', resposta: null },
        ],
      },
    });
    const h = await render();
    const t = texto(h);
    expect(titulos2(h)).toEqual(['Sobre', 'Áreas de atuação', 'Formação', 'Opiniões de pacientes', 'Agendar consulta']);
    expect(t).toContain('4,6 de 5 · 7 opiniões');
    expect(t).toContain('5 de 5');
    expect(t).toContain('Ana S.');
    expect(t).toContain('novembro de 2026');
    expect(t).toContain('Atendimento atencioso.');
    expect(t).toContain('Resposta de Débora Silva');
    expect(t).toContain('Obrigada pela confiança!');
    expect(t).toContain(MSG_SITE_PUBLICO.opinioesAviso);
    expect(t.match(/Resposta de/g)).toHaveLength(1);
    // as estrelas são texto; os ícones, só enfeite
    // as estrelas são SVG decorativo (o glifo de texto reprovava o contraste do axe): cinco, todas preenchidas na nota 5
    expect(h).toMatch(/<span aria-hidden="true"[^>]*>(<svg[^>]*fill="currentColor"[^>]*>.*?<\/svg>){5}<\/span>/);
    // só as opiniões publicadas, sem média (menos de 5 notas): a opinião sem o resumo
    site.mockResolvedValue({ ...SITE, opinioes: { media: null, total: null, itens: [{ nota: 3, comentario: 'Ok.', nome: 'Paciente', mes: '2026-09', resposta: null }] } });
    const poucas = texto(await render());
    expect(poucas).toContain('3 de 5');
    expect(poucas).not.toMatch(/\d,\d de 5 ·/);
    site.mockResolvedValue({ ...SITE, opinioes: { media: '5,0', total: 1, itens: [] } });
    expect(texto(await render())).toContain('1 opinião');
  });

  it('hierarquia: um h1, h2 por seção (Sobre, Áreas de atuação, Formação, Agendar consulta), main e footer', async () => {
    site.mockResolvedValue(SITE);
    const h = await render();
    expect(h.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(titulos2(h)).toEqual(['Sobre', 'Áreas de atuação', 'Formação', 'Agendar consulta']);
    expect(h).toMatch(/<main[\s>]/);
    expect(h).toMatch(/<footer[\s>]/);
  });

  it('textos livres com wrap-anywhere (overflow-wrap: anywhere); a apresentação em parágrafos (white-space: pre-line)', async () => {
    site.mockResolvedValue(SITE);
    const h = await render();
    expect(h).toMatch(/<p class="[^"]*\bwhitespace-pre-line\b[^"]*\bwrap-anywhere\b[^"]*">Atendo adultos\.\n\nNo consultório e on-line\.<\/p>/);
    expect(h).toMatch(/<li class="[^"]*\bwrap-anywhere\b[^"]*">Nutrição esportiva<\/li>/);
  });

  it('seções vazias somem (sem apresentação, áreas, formação, contatos nem redes)', async () => {
    site.mockResolvedValue({ ...SITE, chamada: null, apresentacao: null, areas: [], formacao: [] });
    expect(titulos2(await render())).toEqual(['Agendar consulta']);
  });

  it('RN-573 (CFN 599, art. 21): rodapé "{nome profissional} · Nutricionista · {CRN}" e "Página criada com o NutriDebby."', async () => {
    site.mockResolvedValue(SITE);
    const rodape = /<footer[^>]*>([\s\S]*?)<\/footer>/.exec(await render())?.[1] ?? '';
    expect(texto(rodape)).toContain('Débora Silva · Nutricionista · CRN-3 12345');
    expect(texto(rodape)).toContain('Página criada com o NutriDebby.');
  });

  it('SUS-118: CRN com sufixo de inscrição provisória ou secundária ("CRN-3 12345-P") aparece inteiro no topo e no rodapé', async () => {
    site.mockResolvedValue({ ...SITE, crn: 'CRN-3 12345-P' });
    const h = await render();
    const [, rodape = ''] = /<footer[^>]*>([\s\S]*?)<\/footer>/.exec(h) ?? [];
    // o topo: a linha logo abaixo do h1
    const [, topo = ''] = /<h1[^>]*>Débora Silva<\/h1>[\s\S]*?<p class="text-suave">([^<]*)<\/p>/.exec(h) ?? [];
    expect(topo).toBe('Nutricionista · CRN-3 12345-P');
    expect(texto(rodape)).toMatch(/Débora Silva · Nutricionista · CRN-3 12345-P(?![\w-])/);
  });

  it('foto por URL assinada (5 min, /api/arquivos) com alt "Foto de {nome}"; sem foto, as iniciais', async () => {
    site.mockResolvedValue({ ...SITE, fotoPath: `${ATIVA.tenantId}/site_foto/0b6f4a52-6c63-4a39-9d52-6a3b8a0e1f12.jpg` });
    let h = await render();
    const img = /<img [^>]*>/.exec(h)?.[0] ?? '';
    expect(img).toMatch(/src="\/api\/arquivos\?c=/);
    expect(img).toContain('alt="Foto de Débora Silva"');
    site.mockResolvedValue(SITE);
    h = await render();
    expect(h).not.toContain('<img');
    expect(h).toMatch(/aria-hidden="true"[^>]*>DS<\//);
  });

  it('RN-565: contatos — e-mail, telefone e "Conversar no WhatsApp", com alvo de 44 px; o h2 "Contato" só com algum', async () => {
    site.mockResolvedValue({ ...SITE, contatos: { email: 'contato@consultorio.com.br', telefone: '+5511912345678', whatsapp: 'https://wa.me/5511912345678' } });
    const h = await render();
    expect(titulos2(h)).toContain('Contato');
    expect(/<a [^>]*href="mailto:contato@consultorio.com.br"[^>]*>/.exec(h)?.[0]).toMatch(/class="[^"]*\bmin-h-11\b[^"]*\bwrap-anywhere\b/);
    expect(h).toMatch(/<a [^>]*href="tel:\+5511912345678"[^>]*>\(11\) 91234-5678<\/a>/);
    expect(h).toMatch(/<a [^>]*href="https:\/\/wa.me\/5511912345678"[^>]*>Conversar no WhatsApp<\/a>/);
    expect(h).not.toContain('wa.me/5511912345678?');
  });

  it('WhatsApp: o aviso "Não envie informações de saúde por aqui." visível junto do link e ligado a ele por aria-describedby (provisório, para a Debby)', async () => {
    site.mockResolvedValue({ ...SITE, contatos: { whatsapp: 'https://wa.me/5511912345678' } });
    const h = await render();
    const link = /<a [^>]*href="https:\/\/wa.me\/5511912345678"[^>]*>/.exec(h)?.[0] ?? '';
    const id = /aria-describedby="([^"]+)"/.exec(link)?.[1];
    expect(id).toBeTruthy();
    expect(h).toMatch(new RegExp(`<p id="${id}" class="[^"]*">${MSG_SITE_PUBLICO.whatsappAviso.replace('.', '\\.')}</p>`));
    expect(MSG_SITE_PUBLICO.whatsappAviso).toBe('Não envie informações de saúde por aqui.');
    expect(h).not.toMatch(new RegExp(`<p id="${id}" class="[^"]*sr-only`));
    site.mockResolvedValue({ ...SITE, contatos: { email: 'contato@consultorio.com.br' } });
    expect(await render()).not.toContain(MSG_SITE_PUBLICO.whatsappAviso);
  });

  it('redes: nome acessível "{rede} de {nome} (abre em nova aba)", nova aba com rel="noopener noreferrer", 44 px', async () => {
    site.mockResolvedValue({
      ...SITE,
      redes: [
        { campo: 'linkInstagram', rotulo: 'Instagram', url: 'https://www.instagram.com/nutri.exemplo' },
        { campo: 'linkSite', rotulo: 'Outro site', url: 'https://exemplo.com.br/sobre' },
      ],
    });
    const h = await render();
    expect(titulos2(h)).toContain('Contato');
    const links = [...h.matchAll(/<a [^>]*target="_blank"[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0]);
    expect(links).toHaveLength(2);
    for (const l of links) {
      expect(l).toContain('rel="noopener noreferrer"');
      expect(l).toMatch(/class="[^"]*\bmin-h-11\b[^"]*\bwrap-anywhere\b/);
    }
    expect(links[0]).toContain('aria-label="Instagram de Débora Silva (abre em nova aba)"');
    expect(links[0]).toContain('href="https://www.instagram.com/nutri.exemplo"');
    expect(links[1]).toContain('aria-label="exemplo.com.br/sobre de Débora Silva (abre em nova aba)"');
    expect(texto(links[1])).toContain('exemplo.com.br/sobre');
  });

  it('a cor do consultório nos botões (bg-destaque) e nos links (--nd-site-link-* pela conta do estilo)', async () => {
    site.mockResolvedValue({ ...SITE, cor: '#767676' });
    const h = await render();
    expect(h).toContain('--nd-marca-base:#767676');
    // #767676 reprova sobre o verde-claro: o link do estilo
    expect(h).toContain('--nd-site-link-claro:#0d4a3c');
    expect(/<a [^>]*href="#agendar"[^>]*>/.exec(h)?.[0]).toMatch(/class="[^"]*\bmin-h-11\b[^"]*\bbg-destaque\b/);
  });

  it('nada de preço, desconto ou resultado: o objeto do site não tem campo para isso (RN-573)', () => {
    expect(Object.keys(SITE).filter((k) => /preco|valor|desconto|pacote|resultado/i.test(k))).toEqual([]);
    expect(MSG_SITE_PUBLICO.criadoCom).toBe('Página criada com o NutriDebby.');
  });
});

describe('/n/[slug]: metadados (RN-571)', () => {
  const meta = () => generateMetadata(props);

  it('sem site: os metadados de hoje', async () => {
    expect(await meta()).toEqual({ title: 'Agendar consulta' });
  });

  it('site publicado: título "{nome} · Nutricionista", descrição = chamada; indexável → sem robots', async () => {
    site.mockResolvedValue(SITE);
    expect(await meta()).toEqual({ title: 'Débora Silva · Nutricionista', description: 'Nutricionista clínica e esportiva' });
  });

  it('"Deixar o Google encontrar este site" desmarcado → noindex', async () => {
    site.mockResolvedValue({ ...SITE, indexavel: false });
    expect((await meta()).robots).toEqual({ index: false });
  });

  it('RNF-560: a página e os metadados leem o site pelo mesmo cache da requisição (sitePublicoDaRequisicao, pelo slug)', async () => {
    carregar.mockResolvedValue(ATIVA);
    site.mockResolvedValue(SITE);
    await meta();
    await render();
    expect(site.mock.calls).toEqual([['debby'], ['debby']]);
  });
});
