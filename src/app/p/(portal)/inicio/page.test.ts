import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AVISO_PORTAL, GUIA_PORTAL } from '@/modules/ajuda/portal';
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
vi.mock('@/modules/portal/mural', () => ({ muralDoPaciente: async () => ({ primeiroNome: 'Marina', vazio: true, semPlano: true, hoje: [], anteriores: [] }) }));
const estado = vi.hoisted(() => ({ jaUsava: true, exames: false, guia: {} as Record<string, unknown>, questionarios: [] as { id: string; consultaInicio: Date | null; expiraEm: Date }[] }));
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
const { default: Hoje } = await import('./page');

const pagina = async (busca: Record<string, string> = {}) => renderToStaticMarkup(await Hoje({ searchParams: Promise.resolve(busca) } as never));

describe('/p/inicio — Hoje (US-191, RN-193, RN-202)', () => {
  beforeEach(() => {
    estado.jaUsava = true;
    estado.exames = false;
    estado.guia = {};
    ia.entrada = 'nenhuma';
    lembretes.tem = false;
    moldura.mensagens = null;
    estado.questionarios = [];
  });
  it('faixa com "Olá, Marina", a mini-jornada (link para Jornada, nome acessível que contém o texto visível), o rodapé fixo, "Ver todo o diário" e a barra de ações', async () => {
    const html = await pagina();
    expect(html).toMatch(/<h1[^>]*>Olá, Marina<\/h1>/);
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
    expect(await pagina()).toMatch(/<a (?=[^>]*href="\/p\/mensagens")(?=[^>]*aria-label="Mensagens, 2 não lidas")[^>]*>Mensagens \(2\)<\/a>/);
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
