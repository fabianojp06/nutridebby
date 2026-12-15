import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AVISO_PORTAL, GUIA_PORTAL } from '@/modules/ajuda/portal';
import { chaveDoRegistro } from '@/modules/metas/constantes';
import { MSG_MURAL } from '@/modules/portal/mural-regras';

vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/env', () => ({ getEnv: () => ({ VAPID_PUBLIC_KEY: undefined }) }));
vi.mock('@/lib/paciente-session', () => ({
  requirePaciente: async () => ({ ctx: {}, data: { user: { id: 'u1', email: 'marina@ex.com' } }, vinculo: { patientId: 'p1' }, tenant: { fuso: 'America/Sao_Paulo', examesPacienteAtivadoEm: null } }),
}));
// a seção "Exames" vem da faixa (faixaDeHoje): o mock guarda o que a página repassou à moldura
const moldura = vi.hoisted(() => ({ exames: null as boolean | null, mensagens: null as number | null }));
vi.mock('@/app/p/moldura', () => ({
  molduraComExames: (_t: unknown, exames: boolean, mensagens: number | null = null) => {
    moldura.exames = exames;
    return { marca: { nome: 'Consultório Debby', cor: '#1d6b5a', corNoEscuro: '#6fcfb2', logoUrl: null }, secoes: [], mensagens };
  },
  // Plano 25 (T7): o link "Mensagens" da faixa
  mensagensDaFaixa: async () => moldura.mensagens,
}));
const mural = vi.hoisted(() => ({ semPlano: true, semRefeicaoHoje: false }));
vi.mock('@/modules/portal/mural', () => ({ muralDoPaciente: async () => ({ primeiroNome: 'Marina', vazio: true, semPlano: mural.semPlano, semRefeicaoHoje: mural.semRefeicaoHoje, paraProgresso: { refeicoes: [], registrosDeHoje: [], consulta: null }, hoje: [], anteriores: [] }) }));
const estado = vi.hoisted(() => ({ jaUsava: true, exames: false, guia: {} as Record<string, unknown>, questionarios: [] as { id: string; consultaInicio: Date | null; expiraEm: Date }[], metas: [] as { id: string; titulo: string; hoje: boolean | null }[] }));
vi.mock('@/modules/portal/hoje', () => ({
  faixaDeHoje: async () => ({
    mini: {
      linha1: '−4,2 kg desde março',
      linha2: { semFuso: 'Próximo marco: consulta amanhã, 14:00', comFuso: 'Próximo marco: consulta amanhã, 14:00 (horário de Brasília)' },
      complemento: '78,6 kg na última consulta',
      pontos: [82.8, 78.6],
      podeAgendar: true,
    },
    jaUsava: estado.jaUsava,
    exames: estado.exames,
    questionarios: estado.questionarios,
    metas: estado.metas,
    diasComRegistro: [],
  }),
}));
vi.mock('../agenda/actions', () => ({ confirmarAction: async () => ({}) }));
vi.mock('@/modules/plataforma/preferencias', () => ({ lerGuia: async () => estado.guia }));
vi.mock('../ajuda/actions', () => ({ marcarGuiaPortalAction: async () => {} }));
const ia = vi.hoisted(() => ({ entrada: 'nenhuma' }));
vi.mock('@/modules/ia/nutri-paciente/estado', () => ({ entradaDoPaciente: async () => ia.entrada }));
// o cartão só existe no cliente (o "Agora não" fica no aparelho): o marcador mostra se a página o põe e com qual vínculo
vi.mock('./convite-ia-nutri', () => ({ ConviteIaNutri: ({ dono }: { dono: string }) => `[convite IA Nutri de ${dono}]` }));
// Plano 17 (Tarefa 6): os cartões do aparelho também só existem no cliente — o marcador mostra o que a página passou
const lembretes = vi.hoisted(() => ({ tem: false }));
vi.mock('@/modules/lembretes/paciente', () => ({ temLembretes: async () => lembretes.tem }));
vi.mock('./cartoes-do-aparelho', () => ({ CartoesDoAparelho: ({ dono, comLembretes }: { dono: string; comLembretes: boolean }) => `[cartões do aparelho de ${dono}, comLembretes=${comLembretes}]` }));
// PD-135 (RN-NPS-07): o cartão da pesquisa de satisfação lê só id e prazo (pesquisaAberta)
const nps = vi.hoisted(() => ({ aberta: null as { id: string; expiraEm: Date } | null }));
vi.mock('@/modules/nps/paciente', () => ({ pesquisaAberta: async () => nps.aberta }));
const { default: Hoje } = await import('./page');
const { CardMetas } = await import('./card-metas');
const { AtualizarAoVoltar } = await import('./atualizar-ao-voltar');

const pagina = async (busca: Record<string, string> = {}) => renderToStaticMarkup(await Hoje({ searchParams: Promise.resolve(busca) } as never));

describe('/p/inicio — Hoje (US-191, RN-193, RN-202)', () => {
  beforeEach(() => {
    estado.jaUsava = true;
    estado.exames = false;
    estado.guia = {};
    ia.entrada = 'nenhuma';
    lembretes.tem = false;
    mural.semPlano = true;
    mural.semRefeicaoHoje = false;
    moldura.mensagens = null;
    estado.questionarios = [];
    estado.metas = [];
    nps.aberta = null;
  });
  it('cabeçalho com "Bom dia, Marina", a mini-jornada (link para Jornada, nome acessível que contém o texto visível), o rodapé fixo, "Ver todo o diário" e a barra de ações', async () => {
    const html = await pagina();
    expect(html).toMatch(/<h1[^>]*>(Bom dia|Boa tarde|Boa noite), Marina<\/h1>/);
    // WCAG 2.5.3 (Rótulo no nome): sem aria-label no link — o texto visível faz parte do nome; o resto vai em sr-only
    expect(html).not.toMatch(/<a[^>]*href="\/p\/jornada"[^>]*aria-label/);
    expect(html).toContain('<span class="sr-only">Sua jornada: </span>−4,2 kg desde março<span class="sr-only"> (78,6 kg na última consulta)</span>');
    // no servidor (e sem JavaScript) o fuso do aparelho é desconhecido: a versão com a sigla (nunca ambígua, como QuandoLocal)
    expect(html).toContain('Próximo marco: consulta amanhã, 14:00 (horário de Brasília)');
    expect(html).toContain(MSG_MURAL.rodape);
    expect(html).toContain('href="/p/diario"');
    expect(html).toContain('<nav aria-label="Ações"');
    expect(html).not.toContain('Enviar exame'); // recebimento desligado (RN-215)
    expect(html).not.toMatch(/<textarea|Meu acompanhamento/);
    // US-199: na primeira abertura depois do deploy, o aviso (só ele abre sozinho; o tour, só pelo botão)
    expect(html).toContain('O app mudou. Quer ver onde ficou cada coisa?');
    expect(html).toMatch(/<button[^>]*>Ver como funciona<\/button>/);
    expect(html).not.toContain('<dialog');
  });

  it('o foco dos cartões que somem (IA Nutri, notificações, instalar, opinião) cai em "Ver todo o diário", que fica ANTES do mural', async () => {
    const html = await pagina();
    const iLink = html.indexOf('id="ver-todo-diario"');
    expect(iLink).toBeGreaterThan(html.indexOf('>' + MSG_MURAL.titulo + '</h2>'));
    expect(iLink).toBeLessThan(html.indexOf(MSG_MURAL.vazio)); // o mural (aqui, o texto de vazio) vem depois
    expect(iLink).toBeLessThan(html.indexOf(MSG_MURAL.rodape));
    for (const f of ['convite-ia-nutri.tsx', 'cartoes-do-aparelho.tsx', 'convite-opiniao.tsx']) expect(readFileSync(path.join('src/app/p/(portal)/inicio', f), 'utf8'), f).toContain("getElementById('ver-todo-diario')");
  });

  it('PD-135 (RN-NPS-07): com a pesquisa de satisfação aberta, o cartão com o prazo e "Responder" (sem prefetch); sem ela, nada', async () => {
    expect(await pagina()).not.toContain('Pesquisa de satisfação');
    nps.aberta = { id: 'e1', expiraEm: new Date('2026-12-29T15:00:00Z') };
    const html = await pagina();
    expect(html).toMatch(/<section aria-labelledby="card-pesquisa"[^>]*><h2 id="card-pesquisa"[^>]*>Pesquisa de satisfação<\/h2>/);
    expect(html).toContain('Conte como foi o seu atendimento. Responde em um minuto, até 29/12/2026.');
    expect(html).toMatch(/<a [^>]*href="\/p\/pesquisa"[^>]*>Responder<\/a>/);
    expect(html).not.toContain('e1'); // o id não vai à URL (a tela abre a pesquisa aberta do titular)
  });

  it('P08-13: a seção "Exames" da moldura é a que a faixa decidiu (faixaDeHoje, RN-192)', async () => {
    estado.exames = true;
    await pagina();
    expect(moldura.exames).toBe(true);
    estado.exames = false;
    await pagina();
    expect(moldura.exames).toBe(false);
  });

  it('Plano 25 (T7): o link "Mensagens" da faixa com as não lidas (mensagensDaFaixa); sem conversa, sem link', async () => {
    expect(await pagina()).not.toContain('href="/p/mensagens"');
    moldura.mensagens = 2;
    // Proposta B: o ícone com o contador (o número escrito; o nome acessível continua "Mensagens, 2 não lidas")
    expect(await pagina()).toMatch(/<a (?=[^>]*href="\/p\/mensagens")(?=[^>]*aria-label="Mensagens, 2 não lidas")[^>]*>.*>2<\/span><\/a>/);
    moldura.mensagens = 0;
    expect(await pagina()).toMatch(/<a (?=[^>]*href="\/p\/mensagens")(?=[^>]*aria-label="Mensagens")[^>]*>/);
  });
  it('G-D17 = a: quem nunca abriu o app antes de hoje recebe as boas-vindas, não "O app mudou"', async () => {
    estado.jaUsava = false;
    const html = await pagina();
    expect(html).toContain('Boas-vindas ao app do seu acompanhamento. Quer ver como funciona?');
    expect(html).not.toContain('O app mudou');
  });

  it('RN-212: o aviso aparece uma vez por conta (visto, concluído ou dispensado na versão atual: sem aviso); ?tour= abre o tour', async () => {
    for (const marca of ['visto', 'concluido', 'dispensado']) {
      estado.guia = { 'portal-novidades': { v: GUIA_PORTAL.versao, estado: marca } };
      const html = await pagina();
      expect(html, marca).not.toContain('Ver como funciona');
      expect(html, marca).not.toContain('<dialog');
    }
    const html = await pagina({ tour: 'portal-novidades' });
    expect(html).toContain('<dialog');
    expect(html).toContain('1 de 5');
    expect(html).not.toContain('Ver como funciona'); // o tour aberto não mostra o aviso por baixo
    expect(await pagina({ tour: 'boas-vindas' })).not.toContain('<dialog'); // só o guia do portal
  });

  it('Plano 15 (★ DO-6, §7.8): quem já viu a versão 1 do guia recebe "O manual do app foi atualizado…", nunca "O app mudou" de novo', async () => {
    for (const marca of ['visto', 'concluido', 'dispensado']) {
      estado.guia = { 'portal-novidades': { v: 1, estado: marca } };
      const html = await pagina();
      expect(html, marca).toContain(AVISO_PORTAL.atualizado);
      expect(html, marca).not.toContain('O app mudou');
    }
  });

  it('Plano 15 (§7.8): o convite da IA Nutri só com a entrada "decidir", chaveado pelo vínculo', async () => {
    ia.entrada = 'decidir';
    expect(await pagina()).toContain('[convite IA Nutri de p1]');
    for (const e of ['nenhuma', 'conversa', 'texto_mudou', 'indisponivel', 'sem_plano']) {
      ia.entrada = e;
      expect(await pagina(), e).not.toContain('[convite IA Nutri');
    }
  });

  it('Plano 19 (RN-247 b): o mural do dia — plano publicado sem refeição hoje diz "Seu plano não tem refeições para hoje.", não "Nada para agora…"', async () => {
    mural.semPlano = false;
    mural.semRefeicaoHoje = true;
    const html = await pagina();
    expect(html).toContain('Seu plano não tem refeições para hoje.');
    expect(html).not.toContain(MSG_MURAL.nadaAgora);
    mural.semRefeicaoHoje = false;
    expect(await pagina()).toContain(MSG_MURAL.nadaAgora);
  });

  it('Plano 17 (Tarefa 6): passa `comLembretes` (temLembretes) aos cartões do aparelho', async () => {
    expect(await pagina()).toContain('[cartões do aparelho de p1, comLembretes=false]');
    lembretes.tem = true;
    expect(await pagina()).toContain('[cartões do aparelho de p1, comLembretes=true]');
  });

  it('Plano 17 (Tarefa 6): com lembretes, o cartão de notificações fala dos lembretes (texto e nome do cartão); a chave de dispensa continua `notificacoes`', async () => {
    const { textoDoCartao } = await vi.importActual<typeof import('./cartoes-do-aparelho')>('./cartoes-do-aparelho');
    expect(textoDoCartao('notificacoes', false)).toBe('Ative as notificações para saber quando houver novidades.');
    expect(textoDoCartao('notificacoes', true)).toBe('Ative as notificações para receber os lembretes da sua nutricionista.');
    expect(textoDoCartao('instalar', true)).toBe('Instale o app na tela inicial.');
  });

  it('Plano 27 (QP-D41, §6.2): um envio → card no topo do main com a data da consulta e "Responder agora"; sem consulta, "Responda até"', async () => {
    expect(await pagina()).not.toContain('Questionário para responder');
    // 20/11/2026 14:00 em São Paulo = 17:00 UTC
    estado.questionarios = [{ id: 'e1', consultaInicio: new Date('2026-11-20T17:00:00Z'), expiraEm: new Date('2026-11-20T17:00:00Z') }];
    const html = await pagina();
    expect(html).toMatch(/<h2[^>]*>Questionário para responder<\/h2>/);
    expect(html).toContain('Para a consulta de 20/11 às 14:00');
    expect(html).toMatch(/<a[^>]*href="\/p\/questionarios\/e1"[^>]*>Responder agora<\/a>/);
    // no topo do main, antes do guia e do resto (QP-D41)
    expect(html.indexOf('Questionário para responder')).toBeGreaterThan(html.indexOf('data-guia="mural"'));
    expect(html.indexOf('Questionário para responder')).toBeLessThan(html.indexOf('O app mudou'));
    estado.questionarios = [{ id: 'e2', consultaInicio: null, expiraEm: new Date('2026-12-01T15:00:00Z') }];
    expect(await pagina()).toContain('Responda até 01/12');
  });

  it('Plano 27 (QP-D41): dois ou mais → "Você tem 2 questionários para responder." e "Ver questionários"', async () => {
    const d = new Date('2026-11-20T17:00:00Z');
    estado.questionarios = [{ id: 'e1', consultaInicio: d, expiraEm: d }, { id: 'e2', consultaInicio: null, expiraEm: d }];
    const html = await pagina();
    expect(html).toContain('Você tem 2 questionários para responder.');
    expect(html).toMatch(/<a[^>]*href="\/p\/questionarios"[^>]*>Ver questionários<\/a>/);
    expect(html).not.toContain('Responder agora');
  });

  it('Plano 27 (T8, US-529): sem meta, sem o card; com metas, "Metas de hoje" depois dos cartões do aparelho, um grupo por meta e os botões com aria-pressed', async () => {
    expect(await pagina()).not.toContain('Metas de hoje');
    estado.metas = [
      { id: 'm1', titulo: 'Beber 2 L de água por dia', hoje: true },
      { id: 'm2', titulo: 'Caminhar <30> minutos', hoje: null },
    ];
    const html = await pagina();
    const card = /<section aria-labelledby="card-metas"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
    expect(card).toMatch(/<h2 id="card-metas"[^>]*>Metas de hoje<\/h2>/);
    // depois dos cartões do aparelho, antes de "Ver todo o diário" (§4.7)
    // (âncora no próprio card: o atalho "Metas" também tem href="#card-metas", antes dele)
    const iCard = html.indexOf('<h2 id="card-metas"');
    expect(iCard).toBeGreaterThan(html.indexOf('[cartões do aparelho'));
    expect(iCard).toBeLessThan(html.indexOf('id="ver-todo-diario"'));
    // um role="group" por meta, com o nome dado pelo título
    expect(card).toContain('<div role="group" aria-labelledby="meta-hoje-m1"');
    expect(card).toMatch(/<p id="meta-hoje-m1"[^>]*>Beber 2 L de água por dia<\/p>/);
    expect(card).toContain('Caminhar &lt;30&gt; minutos');
    const botoes = [...card.matchAll(/<button type="button" aria-pressed="(true|false)"[^>]*>(.*?)<\/button>/g)].map((m) => [m[1], m[2].replace(/<svg aria-hidden="true" data-icone="marcado"[\s\S]*?<\/svg>/, '✓ ')]);
    expect(botoes).toEqual([
      ['true', '✓ Cumpri'],
      ['false', 'Não cumpri'],
      ['false', 'Cumpri'],
      ['false', 'Não cumpri'],
    ]);
    expect(card).toMatch(/<a[^>]*href="\/p\/metas"[^>]*>Ver minhas metas<\/a>/);
    // as regiões vivas montadas desde o início, vazias: o erro de cada meta no item dela, logo depois dos botões (perto do
    // botão tocado, RNF-520); o status, um só, fixo no fim do card (§6.2)
    expect(card.match(/role="alert"/g)).toHaveLength(2);
    expect(card.match(/<\/div><p role="alert"[^>]*><\/p><\/li>/g)).toHaveLength(2);
    expect(card.match(/role="status"/g)).toHaveLength(1);
    expect(card).toMatch(/<\/p><p role="status"[^>]*><\/p><\/section>$/);
  });

  describe('T8d (revisão final do PR 3): o card de metas na virada do dia', () => {
    afterEach(() => {
      vi.useRealTimers();
    });
    type No = { type: unknown; key: string | null; props: { children?: unknown; [k: string]: unknown } };
    const achar = (n: unknown, tipo: unknown): No[] => {
      if (Array.isArray(n)) return n.flatMap((x) => achar(x, tipo));
      if (!n || typeof n !== 'object' || !('props' in n)) return [];
      const el = n as No;
      return [...(el.type === tipo ? [el] : []), ...achar(el.props.children, tipo)];
    };
    /** A página às `instante` (relógio falso só no Date: o dia é o do consultório, America/Sao_Paulo). */
    const arvoreAs = async (instante: string) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(instante));
      return Hoje({ searchParams: Promise.resolve({}) } as never);
    };

    it('a `key` do card é o dia e os registros lidos: os mesmos valores no dia seguinte remontam o card; o `hoje` vai ao card; AtualizarAoVoltar montado', async () => {
      estado.metas = [{ id: 'm1', titulo: 'Beber água', hoje: null }];
      // 23h50 de 24/11 em Brasília (02h50 UTC de 25/11) e 08h de 25/11: o mesmo "sem registro" lido nos dois dias
      const antes = await arvoreAs('2026-11-25T02:50:00Z');
      const [cardAntes] = achar(antes, CardMetas);
      expect(cardAntes.props.hoje).toBe('2026-11-24');
      expect(cardAntes.key).toBe(chaveDoRegistro('2026-11-24', estado.metas));
      expect(achar(antes, AtualizarAoVoltar)).toHaveLength(1);
      const [cardDepois] = achar(await arvoreAs('2026-11-25T11:00:00Z'), CardMetas);
      expect(cardDepois.props.hoje).toBe('2026-11-25');
      expect(cardDepois.key).not.toBe(cardAntes.key);
    });
  });

  it('guarda de fonte: todo link para /p/metas do portal tem prefetch={false} (o destino grava a leitura, RN-548)', () => {
    const raiz = path.resolve('src/app/p');
    const arquivos = readdirSync(raiz, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));
    const links = arquivos.flatMap((f) =>
      (readFileSync(path.join(raiz, f), 'utf8').match(/<(?:Link|BotaoLink)\b[^>]*>/g) ?? []).filter((l) => /href=\{?["`]\/p\/metas/.test(l)).map((l) => [f, l] as const),
    );
    expect(links.length).toBeGreaterThanOrEqual(1); // "Ver minhas metas" do card de Hoje
    for (const [f, l] of links) expect(l, f).toContain('prefetch={false}');
  });

  it('guarda de fonte: todo link para /p/questionarios do portal tem prefetch={false} (o destino grava a leitura, RN-530)', () => {
    const raiz = path.resolve('src/app/p');
    const arquivos = readdirSync(raiz, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));
    const links = arquivos.flatMap((f) =>
      (readFileSync(path.join(raiz, f), 'utf8').match(/<(?:Link|BotaoLink)\b[^>]*>/g) ?? []).filter((l) => /href=\{?["`]\/p\/questionarios\//.test(l)).map((l) => [f, l] as const),
    );
    expect(links.length).toBeGreaterThanOrEqual(3); // o card de Hoje e os dois da lista
    for (const [f, l] of links) expect(l, f).toContain('prefetch={false}');
  });
});
