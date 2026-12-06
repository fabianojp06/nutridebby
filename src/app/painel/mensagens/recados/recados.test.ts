import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { consultorioDoChat, etiquetaDoConsultorio, etiquetar, pacienteDoChat, CARIMBO } from '../../../../../test/mensagens';
import { novoPaciente, type TenantDeTeste } from '../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { tenants } from '@/db/schema';
import { stopBoss } from '@/jobs/boss';
import { MSG_MENSAGENS, MSG_RECADOS } from '@/modules/mensagens/constantes';
import { minhaConversa } from '@/modules/mensagens/conversa';
import { enviarRecado } from '@/modules/mensagens/recados';
import type { EstadoDoRecado } from './actions';

// Plano 25, T10 (US-448; RN-462, RN-453; §6.2 "Recados" e "Novo recado", §7 item 4): as telas de Recados, com o banco de
// verdade; só a sessão e o runtime do Next simulados.
const sessao = vi.hoisted(() => ({ atual: null as unknown }));
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('next/cache', () => cache);
// rodada da T10 (M7): a falha inesperada do "Revisar" (a função real por baixo; um teste a faz rejeitar uma vez); onda final
// do PR 3 (M5): a do "Enviar recado" também
vi.mock('@/modules/mensagens/recados', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/mensagens/recados')>();
  return { ...real, alcanceDoRecado: vi.fn(real.alcanceDoRecado), enviarRecado: vi.fn(real.enviarRecado) };
});
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
}));
const { default: Recados, metadata } = await import('./page');
const { default: NovoRecado } = await import('./novo/page');
const { recadoAction } = await import('./actions');
const { ComLinkDosRecados, RecadoForm, contarRecado, estadoDaFalhaDeRede } = await import('./recado-form');
const { RetornoDeRecados } = await import('./retorno');
const { alcanceDoRecado } = await import('@/modules/mensagens/recados');

const db = getDb();
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await owner.pool.end();
});
beforeEach(() => cache.revalidatePath.mockClear());
const R = MSG_RECADOS;
const N = R.novo;

async function consultorio(o: { carimbo?: boolean } = {}) {
  const T = await consultorioDoChat(db, owner.pool);
  if (o.carimbo === false) await owner.pool.query('update tenants set crn = null where id = $1', [T.tenantId]);
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  sessao.atual = { ctx: T.ctx, tenant };
  return T;
}
const html = (el: unknown) => renderToStaticMarkup(el as ReactElement);
const lista = async (busca: Record<string, string> = {}) => html(await Recados({ searchParams: Promise.resolve(busca) } as never));
const novo = async () => html(await NovoRecado());
const erro = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e.message);
const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const nav = (h: string, rotulo: string) => new RegExp(`<nav aria-label="${rotulo}"[^>]*>[\\s\\S]*?</nav>`).exec(h)?.[0] ?? '';
/** O `<input>` com todos os atributos pedidos, em qualquer ordem (o React põe `checked` antes de `value`). */
const campo = (h: string, attrs: string[]) => new RegExp(`<input ${attrs.map((a) => `(?=[^>]*\\b${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`).join('')}[^>]*>`).test(h);
const regiao = (h: string) => /<p(?=[^>]*\brole="status")[^>]*>([\s\S]*?)<\/p>/.exec(h)?.[1];

/** Ana e Bia com conta ("Gestantes"), Davi sem conta ("Gestantes"). */
async function comEtiqueta(T: TenantDeTeste) {
  const ana = await pacienteDoChat(db, T, { liberar: false, nome: 'Ana Souza' });
  const bia = await pacienteDoChat(db, T, { liberar: false, nome: 'Bia Lima' });
  const davi = (await novoPaciente(db, T.ctx, { nome: 'Davi Sem App' })).id;
  const gestantes = await etiquetaDoConsultorio(db, T, 'Gestantes');
  const outra = await etiquetaDoConsultorio(db, T, 'Retorno');
  await etiquetar(db, T, gestantes, [ana.p, bia.p, davi]);
  return { ana, bia, davi, gestantes, outra };
}

describe('/painel/mensagens/recados — o histórico (US-448 "Histórico")', () => {
  it('h1 "Recados", "Novo recado" (sem prefetch), a aba "Recados" marcada; vazio → "Nenhum recado enviado."', async () => {
    await consultorio();
    const h = await lista();
    expect(metadata).toEqual({ title: 'Recados' });
    expect(h).toMatch(new RegExp(`<h1[^>]*>${R.titulo}</h1>`));
    expect(h).toMatch(new RegExp(`<a [^>]*href="/painel/mensagens/recados/novo"[^>]*>${R.novoRecado}</a>`));
    const abas = nav(h, MSG_MENSAGENS.menu.rotuloDasAbas);
    expect(abas).toMatch(/<a (?=[^>]*\bhref="\/painel\/mensagens\/recados")(?=[^>]*\baria-current="page")[^>]*>Recados<\/a>/);
    expect(abas).toMatch(/<a [^>]*href="\/painel\/mensagens"[^>]*>Conversas<\/a>/);
    expect(h).toContain(R.vazio);
    expect(h).not.toContain('<table');
  });

  it('a tabela com <caption> "Recados enviados" e cabeçalhos scope="col"; cada recado com data, o começo do texto, "Para" e "Lido por {l} de {n}"', async () => {
    const T = await consultorio();
    const { ana, gestantes } = await comEtiqueta(T);
    await enviarRecado(T.ctx, { texto: 'Feriado na sexta.', filtro: { tipo: 'etiquetas', ids: [gestantes] } }, db);
    await minhaConversa(ana.P, {}, db);
    const h = await lista();
    expect(h).toContain(`<caption class="sr-only">${R.legenda}</caption>`);
    for (const c of Object.values(R.colunas)) expect(h).toMatch(new RegExp(`<th scope="col"[^>]*>${c}</th>`));
    expect(h).toContain('Feriado na sexta.');
    expect(h).toContain(R.paraEtiquetas('Gestantes'));
    expect(h).toContain(R.lidoPorDe(1, 2));
    expect(h).toMatch(/<time dateTime="[^"]+">\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}<\/time>/);
  });

  it('?ok=enviado&n= anuncia "Recado enviado para {n} pacientes." (singular com 1) na região viva sempre montada; código fora da lista, nada', async () => {
    await consultorio();
    expect(regiao(await lista())).toBe('');
    expect(regiao(await lista({ ok: 'enviado', n: '18' }))).toBe(N.enviadoPara(18));
    expect(regiao(await lista({ ok: 'enviado', n: '1' }))).toBe('Recado enviado para 1 paciente.');
    expect(regiao(await lista({ ok: 'enviado', n: '<b>' }))).toBe('');
    expect(regiao(await lista({ ok: 'x', n: '3' }))).toBe('');
  });

  it('"Mostrar mais" com ?pagina= quando há mais de 20', async () => {
    const T = await consultorio();
    await owner.pool.query(
      `insert into recados (tenant_id, texto, filtro, filtro_rotulo, destinatarios, autor_nome, autor_crn, criado_por, criado_em)
       select $1, 'r' || g, '{"tipo":"todos"}', 'Todos os pacientes com app', 1, 'x', 'x', $2, now() - g * interval '1 hour' from generate_series(1, 21) g`,
      [T.tenantId, T.nutriId],
    );
    expect(await lista()).toMatch(new RegExp(`<a [^>]*href="/painel/mensagens/recados\\?pagina=2"[^>]*>${R.mostrarMais}</a>`));
    expect(await lista({ pagina: '2' })).not.toContain(R.mostrarMais);
  });
});

describe('/painel/mensagens/recados/novo — o formulário em dois passos (US-448, §7 item 4)', () => {
  it('o passo de edição: "Para quem" (fieldset com legend, rádios não controlados), as etiquetas do consultório, "Recado" com a ajuda e o contador, "Revisar"', async () => {
    const T = await consultorio();
    await comEtiqueta(T);
    const h = await novo();
    expect(h).toMatch(new RegExp(`<h1[^>]*>${N.titulo}</h1>`));
    expect(h).toMatch(new RegExp(`<legend[^>]*>${N.paraQuem}</legend>`));
    expect(campo(h, ['type="radio"', 'name="para"', 'value="todos"', 'checked=""'])).toBe(true);
    expect(campo(h, ['type="radio"', 'name="para"', 'value="etiquetas"'])).toBe(true);
    expect(campo(h, ['value="etiquetas"', 'checked=""'])).toBe(false);
    expect(h).toContain(`>${N.opcoes.todos}<`);
    expect(h).toContain(`>${N.opcoes.etiquetas}<`);
    expect(h).toMatch(new RegExp(`<legend[^>]*>${N.etiquetas}</legend>`));
    expect(h).toContain('>Gestantes<');
    expect(h).toContain('>Retorno<');
    expect(h).toMatch(/<textarea[^>]*name="texto"/);
    expect(h).toContain(N.ajuda);
    expect(h).toContain(N.contador(0));
    expect(h).toMatch(new RegExp(`<button (?=[^>]*name="intent")(?=[^>]*value="revisar")[^>]*>${N.revisar}</button>`));
    expect(h).not.toContain(N.enviar);
  });

  it('sem carimbo: o texto com o link ao Perfil, no lugar do formulário', async () => {
    await consultorio({ carimbo: false });
    const h = await novo();
    expect(h).toContain('Para enviar, preencha seu nome e seu CRN em ');
    expect(h).toContain('href="/painel/configuracoes/perfil"');
    expect(h).not.toContain('name="intent"');
  });

  it('"Revisar" é a confirmação: o alcance com os singulares, o texto como o paciente vê (com o carimbo), "Depois de enviado…", "Enviar recado" e "Voltar e editar"', async () => {
    const T = await consultorio();
    const { gestantes } = await comEtiqueta(T);
    const e = await recadoAction(null, form({ intent: 'revisar', para: 'etiquetas', etiquetas: [gestantes], texto: ' Feriado na sexta. ' }));
    expect(e).toMatchObject({ passo: 'revisao', texto: 'Feriado na sexta.', para: 'etiquetas', etiquetas: [gestantes], alcance: { comApp: 2, semApp: 1 }, podeEnviar: true, erro: null });
    const h = html(createElement(RecadoForm, { etiquetas: [{ id: gestantes, nome: 'Gestantes' }], carimbo: { nome: CARIMBO.nome, crn: CARIMBO.crn }, inicial: e }));
    expect(h).toContain(N.vaiPara(2));
    expect(h).toContain('1 paciente sem acesso ao app não recebe.');
    expect(h).toContain(MSG_PORTAL_RECADO(CARIMBO.nome, CARIMBO.crn));
    expect(h).toContain('Feriado na sexta.');
    expect(h).toContain(N.naoPodeApagar);
    expect(h).toMatch(new RegExp(`<button[^>]*value="enviar"[^>]*>${N.enviar}</button>`));
    expect(h).toMatch(new RegExp(`<button[^>]*value="voltar"[^>]*>${N.voltarEEditar}</button>`));
    // o que vai: escondido no formulário da revisão (a etiqueta e o texto)
    expect(h).toContain(`<input type="hidden" name="etiquetas" value="${gestantes}"/>`);
    expect(h).toContain('<input type="hidden" name="texto" value="Feriado na sexta."/>');
    expect(h).not.toMatch(/<textarea/);
  });

  it('"Voltar e editar" devolve o texto e as etiquetas marcadas (defaultChecked); a escolha "Pacientes com as etiquetas" fica marcada', async () => {
    const T = await consultorio();
    const { gestantes, outra } = await comEtiqueta(T);
    const e = await recadoAction(null, form({ intent: 'voltar', para: 'etiquetas', etiquetas: [gestantes], texto: 'Meu texto' }));
    expect(e).toMatchObject({ passo: 'editar', texto: 'Meu texto', para: 'etiquetas', etiquetas: [gestantes], erro: null });
    const h = html(createElement(RecadoForm, { etiquetas: [{ id: gestantes, nome: 'Gestantes' }, { id: outra, nome: 'Retorno' }], carimbo: { nome: 'x', crn: 'y' }, inicial: e }));
    expect(h).toMatch(/<textarea[^>]*>Meu texto<\/textarea>/);
    expect(campo(h, ['type="checkbox"', 'name="etiquetas"', `value="${gestantes}"`, 'checked=""'])).toBe(true);
    expect(campo(h, ['type="checkbox"', `value="${outra}"`])).toBe(true);
    expect(campo(h, [`value="${outra}"`, 'checked=""'])).toBe(false);
    expect(campo(h, ['type="radio"', 'value="etiquetas"', 'checked=""'])).toBe(true);
    expect(campo(h, ['value="todos"', 'checked=""'])).toBe(false);
    expect(h).toContain(N.contador(9));
  });

  it('revisão sem ninguém: "Nenhum paciente recebe este recado com esse filtro." e sem "Enviar recado"; acima de 500, o texto do teto e sem "Enviar recado"', async () => {
    const T = await consultorio();
    const { outra } = await comEtiqueta(T);
    const e = await recadoAction(null, form({ intent: 'revisar', para: 'etiquetas', etiquetas: [outra], texto: 'Oi' }));
    expect(e).toMatchObject({ passo: 'revisao', podeEnviar: false, aviso: R.erros.ninguem });
    const h = html(createElement(RecadoForm, { etiquetas: [], carimbo: { nome: 'x', crn: 'y' }, inicial: e }));
    expect(h).toContain(R.erros.ninguem);
    expect(h).not.toContain(N.enviar);
    expect(h).toContain(N.voltarEEditar);
    const mais = html(createElement(RecadoForm, { etiquetas: [], carimbo: { nome: 'x', crn: 'y' }, inicial: { ...e, alcance: { comApp: 501, semApp: 0 }, aviso: R.erros.destinatariosDemais } }));
    expect(mais).toContain(R.erros.destinatariosDemais);
    expect(mais).not.toContain(N.enviar);
  });

  it('erros do passo de edição com o texto de volta, junto ao campo (aria-describedby): vazio, longo, sem etiqueta, mais de 10', async () => {
    const T = await consultorio();
    const { gestantes } = await comEtiqueta(T);
    expect(await recadoAction(null, form({ intent: 'revisar', para: 'todos', texto: '  ' }))).toMatchObject({ passo: 'editar', erro: R.erros.vazio, campoDoErro: 'texto' });
    const longo = 'a'.repeat(1001);
    expect(await recadoAction(null, form({ intent: 'revisar', para: 'todos', texto: longo }))).toMatchObject({ passo: 'editar', erro: R.erros.longo, texto: longo });
    expect(await recadoAction(null, form({ intent: 'revisar', para: 'etiquetas', texto: 'Oi' }))).toMatchObject({ passo: 'editar', erro: R.erros.semEtiqueta, campoDoErro: 'etiquetas' });
    const onze = Array.from({ length: 11 }, (_, i) => `00000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`);
    const e = await recadoAction(null, form({ intent: 'revisar', para: 'etiquetas', etiquetas: onze, texto: 'Oi' }));
    expect(e).toMatchObject({ passo: 'editar', erro: R.erros.etiquetasDemais, campoDoErro: 'etiquetas', texto: 'Oi' });
    const h = html(createElement(RecadoForm, { etiquetas: [{ id: gestantes, nome: 'Gestantes' }], carimbo: { nome: 'x', crn: 'y' }, inicial: e }));
    expect(h).toMatch(/<fieldset[^>]*aria-describedby="erro-recado"/);
    expect(h).toMatch(new RegExp(`<p id="erro-recado"[^>]*role="alert"[^>]*>${R.erros.etiquetasDemais}</p>`));
  });

  it('"Enviar recado" grava e volta à lista com ?ok=enviado&n= (o número real); limite diário → o texto na revisão, nada gravado de novo', async () => {
    const T = await consultorio();
    const { gestantes } = await comEtiqueta(T);
    const dados = { intent: 'enviar', para: 'etiquetas', etiquetas: [gestantes], texto: 'Feriado.' };
    expect(await erro(recadoAction(null, form(dados)))).toMatch(/^redirect \/painel\/mensagens\/recados\?ok=enviado&n=2&r=[0-9a-f]{8}$/);
    expect(cache.revalidatePath).toHaveBeenCalledWith('/painel', 'layout');
    await owner.pool.query(
      `insert into recados (tenant_id, texto, filtro, filtro_rotulo, destinatarios, autor_nome, autor_crn, criado_por)
       select $1, 'x', '{"tipo":"todos"}', 'Todos os pacientes com app', 1, 'x', 'x', $2 from generate_series(1, 9)`,
      [T.tenantId, T.nutriId],
    );
    expect(await recadoAction(null, form(dados))).toMatchObject({ passo: 'revisao', aviso: R.erros.limiteDiario, podeEnviar: false, texto: 'Feriado.' });
  });

  it('guardas de fonte: page e action com requireNutri; nenhum <select value>/<input checked> controlado; o formulário remonta a cada resposta (key da marca); links sem prefetch', () => {
    for (const f of ['src/app/painel/mensagens/recados/page.tsx', 'src/app/painel/mensagens/recados/novo/page.tsx', 'src/app/painel/mensagens/recados/actions.ts'])
      expect(readFileSync(f, 'utf8'), f).toContain("requireNutri('/painel/mensagens/recados')");
    const fonte = readFileSync('src/app/painel/mensagens/recados/recado-form.tsx', 'utf8');
    expect(fonte).not.toMatch(/\bchecked=\{/);
    expect(fonte).toMatch(/key=\{estado\.marca\}/);
  });
});

/**
 * Rodada da T10 (revisor-interface I1–I4, M4, M5, M7; CH-D83): o duplo envio, a rede caída, o contador como o servidor, a
 * região vazia sem margem, a quebra na tabela e as falhas.
 */
describe('Rodada da T10 — o formulário e a lista de recados', () => {
  const fonte = () => readFileSync('src/app/painel/mensagens/recados/recado-form.tsx', 'utf8');

  it('I1: "Revisar" e "Enviar recado" ignoram o segundo toque durante o envio (preventDefault com `pendente`, aria-disabled:opacity-60); "Enviando…" numa região de status sempre montada, sem margem quando vazia (M4)', () => {
    const f = fonte();
    expect(f).toMatch(/if \(pendente\) \{\s*e\.preventDefault\(\);/);
    expect(f).toMatch(/value="revisar"[\s\S]*?onClick=\{tocar\(pendente, \(\) => aoTocar\('revisar'\)\)\}/);
    expect(f).toMatch(/value="enviar"[^>]*onClick=\{tocar\(pendente, \(\) => aoTocar\('enviar'\)\)\}/);
    expect(f.match(/aria-disabled:opacity-60/g)?.length).toBeGreaterThanOrEqual(3);
    // Minors finais do PR 3 (interface M1): "Voltar e editar" também ignora o toque durante o envio
    expect(f).toMatch(/value="voltar"[^>]*aria-disabled=\{pendente \|\| undefined\}[^>]*onClick=\{tocar\(pendente, \(\) => aoTocar\('voltar'\)\)\}[^>]*className="aria-disabled:opacity-60"/);
    expect(f).toMatch(/<p role="status" className="[^"]*\bempty:m-0\b[^"]*">\s*\{pendente && intent === 'enviar' \? MSG_MENSAGENS\.conversa\.enviando : ''\}/);
    const h = html(createElement(RecadoForm, { etiquetas: [], carimbo: { nome: 'x', crn: 'y' } }));
    expect(h).toMatch(/<p role="status" class="[^"]*empty:m-0[^"]*"><\/p>/);
  });

  it('I2: com JS, a action embrulhada por seguraFalhaDeRede (dois useActionState, useComJs); a rede caída no "Revisar" volta à edição com o texto, a escolha e as etiquetas e o erro genérico; no "Enviar", à revisão sem "Enviar recado", com o aviso para conferir em Recados (CH-D83)', () => {
    const f = fonte();
    expect(f.match(/useActionState</g)).toHaveLength(2);
    expect(f).toMatch(/seguraFalhaDeRede\(recadoAction, estadoDaFalhaDeRede\)/);
    expect(f).toMatch(/comJs \? acaoComJs : acaoSemJs/);
    const dados = form({ intent: 'revisar', para: 'etiquetas', etiquetas: ['e1', 'e2'], texto: 'Feriado\r\nna sexta.' });
    expect(estadoDaFalhaDeRede(dados)).toMatchObject({ passo: 'editar', texto: 'Feriado\r\nna sexta.', para: 'etiquetas', etiquetas: ['e1', 'e2'], erro: MSG_MENSAGENS.erros.falha, campoDoErro: null });
    dados.set('intent', 'enviar');
    expect(estadoDaFalhaDeRede(dados)).toMatchObject({ passo: 'revisao', texto: 'Feriado\r\nna sexta.', para: 'etiquetas', etiquetas: ['e1', 'e2'], podeEnviar: false, aviso: R.erros.conferirEnvio });
    expect(R.erros.conferirEnvio).toBe('Não foi possível confirmar o envio. Confira em Recados se o recado saiu antes de tentar de novo.');
    expect(estadoDaFalhaDeRede(dados).marca).not.toBe(estadoDaFalhaDeRede(dados).marca);
  });

  it('Minors finais do PR 3 (interface M2): no aviso da CH-D83, "Recados" abre o histórico em nova aba, com "(abre em nova aba)" no nome acessível; a frase não muda', () => {
    const h = html(createElement(ComLinkDosRecados, { texto: R.erros.conferirEnvio }));
    expect(h).toMatch(/<a href="\/painel\/mensagens\/recados" target="_blank" rel="noopener noreferrer"[^>]*>Recados<span class="sr-only"> \(abre em nova aba\)<\/span><\/a>/);
    expect(h.replace(/<span class="sr-only">[^<]*<\/span>/, '').replace(/<[^>]+>/g, '')).toBe(R.erros.conferirEnvio);
    expect(fonte()).toMatch(/estado\.aviso === MSG_RECADOS\.erros\.conferirEnvio \? \(\s*<ComLinkDosRecados texto=\{estado\.aviso\} \/>/);
  });

  it('I3: o contador conta como o servidor — a quebra do formulário (\\r\\n) é um caractere, o surrogate sem par e as pontas não contam', () => {
    expect(contarRecado(`${'a'.repeat(499)}\r\n${'b'.repeat(500)}`)).toBe(1000);
    expect(contarRecado('Oi\ud800\u0000 ')).toBe(2);
    expect(contarRecado('😀')).toBe(1);
  });

  it('M5: o começo do texto e o "Para" quebram em qualquer ponto na tabela (wrap-anywhere)', async () => {
    const T = await consultorio();
    await comEtiqueta(T);
    await enviarRecado(T.ctx, { texto: `https://exemplo.dev/${'x'.repeat(200)}`, filtro: { tipo: 'todos' } }, db);
    const h = await lista();
    const tds = h.match(/<td class="[^"]*">/g) ?? [];
    expect(tds.filter((t) => t.includes('wrap-anywhere'))).toHaveLength(2);
    // Minors finais do PR 3 (interface M6): no cartão do celular, o "Para" também quebra em qualquer ponto
    expect(h).toMatch(/<p class="text-sm wrap-anywhere">Todos os pacientes com app<\/p>/);
  });

  it('M4: a região de "Recados" vazia não soma margem', () => {
    expect(html(createElement(RetornoDeRecados, { texto: '', marcador: '' }))).toMatch(/<p role="status"[^>]*class="[^"]*empty:m-0/);
  });

  it('M7: a falha do "Revisar" volta à edição com o erro (não à revisão), com o texto; o aviso sem carimbo na revisão leva o link ao Perfil', async () => {
    const T = await consultorio();
    await comEtiqueta(T);
    vi.mocked(alcanceDoRecado).mockRejectedValueOnce(new Error('caiu'));
    const e = await recadoAction(null, form({ intent: 'revisar', para: 'todos', texto: 'Feriado.' }));
    expect(e).toMatchObject({ passo: 'editar', erro: MSG_MENSAGENS.erros.falha, texto: 'Feriado.', campoDoErro: null });
    const h = html(createElement(RecadoForm, { etiquetas: [], carimbo: { nome: 'x', crn: 'y' }, inicial: e }));
    expect(h).toMatch(new RegExp(`<p id="erro-recado"[^>]*role="alert"[^>]*>${MSG_MENSAGENS.erros.falha}</p>`));
    expect(h).toMatch(/<textarea[^>]*>Feriado\.<\/textarea>/);
    const semCarimbo = html(createElement(RecadoForm, { etiquetas: [], carimbo: { nome: 'x', crn: 'y' }, inicial: { ...e, passo: 'revisao', erro: null, podeEnviar: false, aviso: R.erros.semCarimbo } }));
    expect(semCarimbo).toContain('href="/painel/configuracoes/perfil"');
  });
});

describe('onda final do PR 3 (revisor-interface M5, M7; revisor-rls R3)', () => {
  it('M5: a falha do servidor no "Enviar recado" não diz "Tente de novo" sem botão — é o aviso de conferir em Recados (CH-D83), sem "Enviar recado"', async () => {
    const T = await consultorio();
    await comEtiqueta(T);
    vi.mocked(enviarRecado).mockRejectedValueOnce(new Error('caiu'));
    const e = await recadoAction(null, form({ intent: 'enviar', para: 'todos', texto: 'Feriado.' }));
    expect(e).toMatchObject({ passo: 'revisao', podeEnviar: false, aviso: R.erros.conferirEnvio, texto: 'Feriado.' });
    const h = html(createElement(RecadoForm, { etiquetas: [], carimbo: { nome: 'x', crn: 'y' }, inicial: e }));
    expect(h).not.toContain(`>${N.enviar}<`);
    expect(h).toContain('href="/painel/mensagens/recados"');
  });

  it('M7: o aviso da revisão fica no `div` que recebe o foco, sem `role="alert"` (não é lido duas vezes)', () => {
    const base: EstadoDoRecado = { marca: 'm', texto: 'Feriado.', para: 'todos', etiquetas: [], erro: null, passo: 'revisao', podeEnviar: false };
    for (const aviso of [R.erros.ninguem, R.erros.conferirEnvio, R.erros.semCarimbo]) {
      const h = html(createElement(RecadoForm, { etiquetas: [], carimbo: { nome: 'x', crn: 'y' }, inicial: { ...base, aviso } }));
      const topo = /<div tabindex="-1"[^>]*>([\s\S]*?)<\/div>/.exec(h)?.[1] ?? '';
      expect(topo, aviso).toContain('class="text-erro"');
      expect(topo, aviso).not.toContain('role="alert"');
    }
  });

  it('R3: o recado para "todos" grava `filtro_rotulo` nulo; a lista mostra "Todos os pacientes com app"', async () => {
    const T = await consultorio();
    await comEtiqueta(T);
    const r = await enviarRecado(T.ctx, { texto: 'Fechado no feriado.', filtro: { tipo: 'todos' } }, db);
    const { id } = r as { id: string };
    const { rows } = await owner.pool.query('select filtro_rotulo from recados where id = $1', [id]);
    expect(rows).toEqual([{ filtro_rotulo: null }]);
    expect(await lista()).toContain(R.paraTodos);
  });
});

/** O rótulo do recado que o paciente vê (RN-463, o mesmo do portal). */
function MSG_PORTAL_RECADO(nome: string, crn: string) {
  return `Recado do consultório · ${nome} · Nutricionista · ${crn}`;
}
