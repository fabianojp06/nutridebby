import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../../../../../test/db';
import { metaNoBanco, registroNoBanco } from '../../../../../../../test/metas';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../../test/pacientes';
import { pacienteComConta } from '../../../../../../../test/portal';

/**
 * Plano 27, Tarefa 7b (US-528, RN-548, RN-549; spec §6.2, §7): a seção "Metas" da aba Plano alimentar (cartões, a faixa
 * dos 7 dias em texto e ícone, adesão, atalho dos lembretes, "Nova meta" em `details` com a âncora no `summary`, estados do
 * paciente, encerradas) e o registro da meta (`<title>` sem o título, 30 dias em `ol`, editar, encerrar), com o banco de
 * verdade; `/plano-alimentar/metas` sem id cai no `[planId]` e responde 404.
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown; paciente: unknown }, busca: new URLSearchParams() }));
vi.mock('server-only', () => ({}));
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useActionState: (_acao: unknown, inicial: unknown) => [inicial, () => {}, false],
}));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  useSearchParams: () => sessao.busca,
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('../../prontuario', () => ({ carregarProntuario: vi.fn(async () => sessao.atual) }));
vi.mock('./actions', () => ({ atribuirMetaAction: vi.fn(), editarMetaAction: vi.fn(), encerrarMetaAction: vi.fn() }));
vi.mock('@/components/confirmar-botao', () => ({ ConfirmarBotao: ({ mensagem, children }: { mensagem: string; children: string }) => `[ConfirmarBotao ${mensagem} | ${children}]` }));

const { SecaoMetas } = await import('./secao');
const { NovaMeta } = await import('./nova-meta');
const { default: Registro, metadata } = await import('./[metaId]/page');
const { abrirPeloHash } = await import('./abrir-pelo-hash');
const { default: PlanoPage } = await import('../[planId]/page');
const { closeDb } = await import('@/db/client');
const { auditLog, patients } = await import('@/db/schema');
const { MSG_METAS } = await import('@/modules/metas/constantes');
const { salvarModeloMeta } = await import('@/modules/metas/modelos');
const { formatarData, hojeNoFuso, somarDias } = await import('@/modules/pacientes/datas');

const P = MSG_METAS.painel;
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const FUSO = 'America/Sao_Paulo';
const TEXTO_LIVRE = 'whitespace-pre-line wrap-break-word';
const hoje = () => hojeNoFuso(FUSO);
const MARCADOR = 'Perder 5 kg MARCADOR';

async function usar(T: TenantDeTeste, patientId: string) {
  const [atual] = await owner.db.select().from(patients).where(eq(patients.id, patientId));
  sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, fuso: FUSO, nomeExibicao: T.tenant.nomeExibicao }, paciente: { ...atual, nomeSocial: null } };
  return atual;
}
const secao = async (T: TenantDeTeste, patientId: string, busca = '') => {
  const p = await usar(T, patientId);
  sessao.busca = new URLSearchParams(busca);
  return renderToStaticMarkup(await SecaoMetas({ ctx: T.ctx, tenant: { fuso: FUSO }, paciente: p }));
};
const registro = async (T: TenantDeTeste, patientId: string, metaId: string, sp: Record<string, string> = {}) => {
  await usar(T, patientId);
  return renderToStaticMarkup(await Registro({ params: Promise.resolve({ id: patientId, metaId }), searchParams: Promise.resolve(sp) } as never));
};
const leituras = (patientId: string) => owner.db.select({ entidadeId: auditLog.entidadeId }).from(auditLog).where(and(eq(auditLog.patientId, patientId), eq(auditLog.entidade, 'metas'), eq(auditLog.acao, 'ler')));

describe('seção Metas do Plano alimentar (US-528, §7)', () => {
  it('vazio: título focável (#metas-titulo), "Nenhuma meta.", "Nova meta" em details com a âncora no summary, o formulário com os campos da US-528 e o aviso de paciente sem app', async () => {
    const T = await novoTenant(app.db);
    await salvarModeloMeta(T.ctx, null, { titulo: 'Beber 2 L de água por dia', categoria: 'agua', lembreteSugerido: 'agua' }, app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const h = await secao(T, p.id);
    expect(h).toMatch(/<h2 id="metas-titulo" tabindex="-1"[^>]*>Metas<\/h2>/);
    expect(h).toContain(`<p>${P.vazio}</p>`);
    expect(h).toMatch(/<details[^>]*><summary id="nova-meta" class="[^"]*min-h-11[^"]*">Nova meta<\/summary>/);
    for (const r of ['A partir de um modelo', 'Meta', 'Como fazer', 'Categoria', 'Começa em', 'Termina em']) expect(h, r).toMatch(new RegExp(`<label for="nova-meta-[a-z-]+" class="block font-medium">${r}</label>`));
    expect(h).toContain('<option value="" selected="">Nenhum</option>');
    expect(h).toMatch(/<option value="[0-9a-f-]{36}">Beber 2 L de água por dia<\/option>/);
    expect(h).toContain(`value="${hoje()}"`);
    expect(h).toContain(`min="${hoje()}" max="${somarDias(hoje(), 30)}"`);
    expect(h).toContain('>Adicionar meta</button>');
    expect(h).toContain(P.semApp);
    // sem metas, a seção não grava leitura
    expect(await leituras(p.id)).toEqual([]);
  });

  it('cartões: título e "Como fazer" em texto livre, "Ativa · desde", os 7 dias em texto e ícone (ícone escondido), adesão, atalho dos lembretes e as ações; um auditRead', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p } = await pacienteComConta(app.db, T);
    const id = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje(), -2), titulo: MARCADOR, comoFazer: 'Uma garrafa\nna mesa', lembreteSugerido: 'agua' });
    await registroNoBanco(owner.db, T, p.id, id, hoje(), true);
    await registroNoBanco(owner.db, T, p.id, id, somarDias(hoje(), -1), false);
    const h = await secao(T, p.id);
    expect(h).toContain(`<h3 id="meta-${id}" class="font-semibold ${TEXTO_LIVRE}">${MARCADOR}</h3>`);
    expect(h).toContain(`<p class="text-sm ${TEXTO_LIVRE}">Uma garrafa\nna mesa</p>`);
    expect(h).toContain(`${P.ativaDesde(formatarData(somarDias(hoje(), -2)))} · Água`);
    const faixa = /<ol aria-label="Últimos 7 dias"[\s\S]*?<\/ol>/.exec(h)![0];
    // o ícone em SVG escondido (não em caractere: o axe deixa símbolo de texto em "incomplete" no contraste), o estado em texto
    expect([...faixa.matchAll(/<li[^>]*><svg aria-hidden="true" data-icone="([^"]*)"[^>]*>(?:(?!<text)[\s\S])*?<\/svg>([^<]*)<\/li>/g)].map((m) => [m[1], m[2].replace(/^\d{2}\/\d{2}: /, '')])).toEqual([
      ['antes_do_inicio', 'Antes do início'], ['antes_do_inicio', 'Antes do início'], ['antes_do_inicio', 'Antes do início'], ['antes_do_inicio', 'Antes do início'],
      ['sem_registro', 'Sem registro'], ['nao_cumpriu', 'Não cumpriu'], ['cumpriu', 'Cumpriu'],
    ]);
    expect(h).toContain('Últimos 30 dias: cumpriu em 1 de 2 dias registrados');
    expect(h).toContain('<a href="#lembretes-app-titulo" class="text-link underline">Criar lembrete de água</a>');
    expect(h).toMatch(new RegExp(`<a [^>]*href="/painel/pacientes/${p.id}/plano-alimentar/metas/${id}"[^>]*>Ver registro</a>`));
    expect(h).toMatch(new RegExp(`<a [^>]*href="/painel/pacientes/${p.id}/plano-alimentar/metas/${id}#editar-meta"[^>]*>Editar</a>`));
    expect(h).toContain('>Encerrar</summary>');
    expect(h).toContain(`[ConfirmarBotao ${P.confirmarEncerrar} | Alcançada]`);
    expect(h).toContain(`[ConfirmarBotao ${P.confirmarEncerrar} | Encerrada sem alcançar]`);
    expect(h).not.toContain(P.semApp);
    expect(await leituras(p.id)).toEqual([{ entidadeId: null }]);
  });

  it('terminada ("Terminou em"), alcançada e encerrada em "Mostrar metas encerradas"; com 8 vigentes, "Adicionar meta" indisponível com o motivo', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje(), -20), fim: somarDias(hoje(), -1), titulo: 'Terminada' });
    await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje(), -30), titulo: 'Alcançada', situacao: 'alcancada' });
    let h = await secao(T, p.id);
    expect(h).toContain(P.terminouEm(formatarData(somarDias(hoje(), -1))));
    const fechadas = /<summary[^>]*>Mostrar metas encerradas<\/summary>[\s\S]*<\/details>/.exec(h)![0];
    expect(fechadas).toContain(P.alcancadaEm(formatarData(hoje())));
    expect(fechadas).not.toContain('>Encerrar</summary>');
    expect(fechadas).not.toContain('>Editar</a>');
    // T8 (pendência da T7b): nenhum summary troca o display (inline-flex/flex/grid/block/list-none), senão o navegador não
    // desenha o marcador do details ("Encerrar" da terminada, "Mostrar metas encerradas", "Nova meta")
    const summaries = h.match(/<summary[^>]*>/g) ?? [];
    expect(summaries.length).toBeGreaterThanOrEqual(3);
    for (const s of summaries) {
      expect(s).toContain('min-h-11');
      expect(s).not.toMatch(/\b(inline-flex|flex|grid|block|list-none)\b/);
    }
    for (let i = 0; i < 8; i++) await metaNoBanco(owner.db, T, p.id, { inicio: hoje(), titulo: `Meta ${i}` });
    h = await secao(T, p.id);
    const nova = /<details[^>]*><summary id="nova-meta"[\s\S]*?<\/details>/.exec(h)![0];
    // T8d (decisão #165, cenário "Limite" da US-528): o botão continua à vista, indisponível, com o motivo da spec ao lado
    expect(nova).toMatch(/<button [^>]*type="button" aria-disabled="true" aria-describedby="nova-meta-limite"[^>]*>Adicionar meta<\/button>/);
    expect(nova).toContain(`<p id="nova-meta-limite">${P.limite}</p>`);
    expect(P.limite).toBe('Limite de 8 metas ativas. Encerre uma para incluir outra.');
    expect(nova).not.toMatch(/<form|name="titulo"/);
  });

  it('T8d (#165): NovaMeta no limite — "Adicionar meta" com aria-disabled (nunca disabled: o foco fica nele), sem envio, o motivo ao lado e no aria-describedby; fora do limite, o formulário', () => {
    const props = { acao: async () => ({}), modelos: [], hoje: '2026-11-24', limiteInicio: '2026-12-24' };
    const no = renderToStaticMarkup(createElement(NovaMeta, { ...props, noLimite: true }));
    const botao = /<button [^>]*>Adicionar meta<\/button>/.exec(no)![0];
    expect(botao).toContain('aria-disabled="true"');
    expect(botao).toContain('type="button"');
    expect(botao).not.toMatch(/\sdisabled(=|\s|>)/);
    expect(botao).toContain('aria-describedby="nova-meta-limite"');
    expect(botao).toContain('min-h-11');
    // o motivo logo depois do botão, no mesmo bloco (ao lado, a 1280 px; embaixo, a 360 px)
    expect(no).toContain(`${botao}<p id="nova-meta-limite">${P.limite}</p>`);
    expect(no).not.toMatch(/<form|<input|<select|<textarea/);
    const fora = renderToStaticMarkup(createElement(NovaMeta, { ...props, noLimite: false }));
    expect(fora).toMatch(/<form/);
    expect(fora).toMatch(/<button [^>]*type="submit"[^>]*>Adicionar meta<\/button>/);
    expect(fora).not.toContain('aria-disabled');
    expect(fora).not.toContain(P.limite);
  });

  it('"Nova meta" remonta depois de adicionar (a chave muda a cada meta, mesmo a nova não vindo primeiro): volta vazio e fechado', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    // a meta que começa daqui a 10 dias vem primeiro (ordem por início): o id da primeira não mudaria com a nova de hoje
    await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje(), 10), titulo: 'Futura' });
    const chave = async () => {
      const atual = await usar(T, p.id);
      const arvore = await SecaoMetas({ ctx: T.ctx, tenant: { fuso: FUSO }, paciente: atual });
      const achar = (n: unknown): { key: string | null } | null => {
        if (Array.isArray(n)) return n.map(achar).find(Boolean) ?? null;
        if (!n || typeof n !== 'object' || !('props' in n)) return null;
        const el = n as { type: unknown; key: string | null; props: { children?: unknown } };
        return el.type === NovaMeta ? el : achar(el.props.children);
      };
      const el = achar(arvore);
      expect(el, 'NovaMeta na árvore').not.toBeNull();
      return el!.key;
    };
    const antes = await chave();
    expect(antes).not.toBeNull();
    await metaNoBanco(owner.db, T, p.id, { inicio: hoje(), titulo: 'Nova de hoje' });
    expect(await chave()).not.toBe(antes);
  });

  it('paciente arquivado: o aviso, sem "Nova meta", "Encerrar" continua; bloqueado: só leitura; a mensagem da volta pelo ?meta=', async () => {
    const T = await novoTenant(app.db);
    const arquivado = await novoPaciente(app.db, T.ctx);
    await metaNoBanco(owner.db, T, arquivado.id, { inicio: hoje() });
    await owner.db.execute(sql`update patients set status = 'arquivado' where id = ${arquivado.id}`);
    let h = await secao(T, arquivado.id);
    expect(h).toContain(P.arquivado);
    expect(h).not.toContain('id="nova-meta"');
    expect(h).toContain('>Encerrar</summary>');
    const bloqueado = await novoPaciente(app.db, T.ctx);
    await metaNoBanco(owner.db, T, bloqueado.id, { inicio: hoje(), lembreteSugerido: 'agua' });
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${bloqueado.id}`);
    h = await secao(T, bloqueado.id);
    expect(h).toContain(P.bloqueado);
    for (const t of ['id="nova-meta"', '>Encerrar</summary>', '>Editar</a>', 'Criar lembrete']) expect(h, t).not.toContain(t);
    expect(h).toContain('>Ver registro</a>');
    expect(await secao(T, arquivado.id, 'meta=encerrada')).toContain(`role="status" class="rounded-2xl border border-ok bg-ok-fundo p-3 text-ok">${P.encerrada}</p>`);
    expect(await secao(T, arquivado.id, 'meta=adicionada')).toContain(P.adicionada);
    expect(await secao(T, arquivado.id, 'meta=nao_ativa')).toContain(`role="alert" class="rounded-2xl border border-erro bg-erro-fundo p-3 text-erro">${MSG_METAS.portal.naoAtiva}</p>`);
    expect(await secao(T, arquivado.id, 'meta=<script>')).not.toMatch(/role="(status|alert)"/);
  });
});

describe('registro da meta (`plano-alimentar/metas/[metaId]`, RN-548)', () => {
  it('<title> "Registro da meta" (sem o título); h2 com o título; "Últimos 30 dias" em ol; a adesão; editar com o início só leitura depois do registro; um auditRead com o id', async () => {
    expect(metadata).toEqual({ title: 'Registro da meta' });
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const id = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje(), -40), titulo: MARCADOR });
    await registroNoBanco(owner.db, T, p.id, id, somarDias(hoje(), -3), true);
    const h = await registro(T, p.id, id);
    expect(h).toMatch(new RegExp(`<a [^>]*href="/painel/pacientes/${p.id}/plano-alimentar#metas-titulo"[^>]*>Voltar para Plano alimentar</a>`));
    expect(h).toContain(`<h2 id="meta-titulo" class="text-xl font-semibold ${TEXTO_LIVRE}">${MARCADOR}</h2>`);
    expect(h).toContain('<h3 class="font-semibold">Últimos 30 dias</h3>');
    const dias = /<ol aria-label="Últimos 30 dias"[\s\S]*?<\/ol>/.exec(h)![0];
    expect([...dias.matchAll(/<li/g)]).toHaveLength(30);
    expect(dias).toContain(`${formatarData(somarDias(hoje(), -3))}: Cumpriu`);
    expect(h).toContain('Últimos 30 dias: cumpriu em 1 de 1 dia registrado');
    expect(h).toMatch(/<h2 id="editar-meta" tabindex="-1"[^>]*>Editar meta<\/h2>/);
    expect(h).toMatch(/<input id="editar-meta-inicio"[^>]*readOnly=""/);
    expect(h).toContain(P.inicioFixo);
    expect(h).toContain('>Salvar meta</button>');
    expect(h).toContain('>Encerrar</summary>');
    expect(await leituras(p.id)).toEqual([{ entidadeId: id }]);
    expect(await registro(T, p.id, id, { ok: 'salva' })).toContain(P.salva);
  });

  it('meta encerrada: sem editar nem encerrar; de outro paciente → 404; `/plano-alimentar/metas` sem id cai no [planId] e responde 404', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const id = await metaNoBanco(owner.db, T, p.id, { inicio: hoje(), situacao: 'encerrada' });
    const h = await registro(T, p.id, id);
    expect(h).toContain(P.encerradaEm(formatarData(hoje())));
    expect(h).not.toContain('editar-meta');
    expect(h).not.toContain('>Encerrar</summary>');
    const q = await novoPaciente(app.db, T.ctx);
    await expect(registro(T, q.id, id)).rejects.toThrow('notFound');
    await expect(registro(T, p.id, 'metas')).rejects.toThrow('notFound');
    await usar(T, p.id);
    await expect(PlanoPage({ params: Promise.resolve({ id: p.id, planId: 'metas' }), searchParams: Promise.resolve({}) } as never)).rejects.toThrow('notFound');
  });

  it('fonte: o título da meta nunca vai ao <title> (metadata fixa) e os links da seção não pré-carregam (o registro grava auditRead)', () => {
    const pagina = readFileSync(path.resolve('src/app/painel/pacientes/[id]/plano-alimentar/metas/[metaId]/page.tsx'), 'utf8');
    expect(pagina).not.toMatch(/generateMetadata/);
    const src = readFileSync(path.resolve('src/app/painel/pacientes/[id]/plano-alimentar/metas/secao.tsx'), 'utf8');
    for (const l of src.match(/<Link\b[^>]*>/g) ?? []) expect(l).toContain('prefetch={false}');
  });
});

describe('"#nova-meta" abre o details (abrirPeloHash, §7)', () => {
  const doc = () => {
    const estado = { open: false, focado: false };
    const summary = { closest: (sel: string) => (sel === 'details' ? estado : null), focus: () => void (estado.focado = true) };
    return { estado, doc: { getElementById: (id: string) => (id === 'nova-meta' ? summary : null) } };
  };
  it('com a âncora, abre o details e põe o foco no summary; com outra âncora, malformada ou sem o elemento, nada', () => {
    const a = doc();
    expect(abrirPeloHash('nova-meta', '#nova-meta', a.doc)).toBe(true);
    expect(a.estado).toEqual({ open: true, focado: true });
    for (const hash of ['', '#metas-titulo', '#%', '#nova-meta-x']) {
      const b = doc();
      expect(abrirPeloHash('nova-meta', hash, b.doc), hash).toBe(false);
      expect(b.estado).toEqual({ open: false, focado: false });
    }
    expect(abrirPeloHash('outra', '#outra', doc().doc)).toBe(false);
  });
});
