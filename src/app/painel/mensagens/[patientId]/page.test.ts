import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { mensagemNoBanco } from '../../../../../test/ia-nutri';
import { consultorioDoChat, mensagemDoDono, naSessao, pacienteDoChat, recadoPara } from '../../../../../test/mensagens';
import { novoPaciente, type TenantDeTeste } from '../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { tenants } from '@/db/schema';
import { stopBoss } from '@/jobs/boss';
import { MSG_MENSAGENS } from '@/modules/mensagens/constantes';
import { liberarConversa, minhaConversa, pausarConversa } from '@/modules/mensagens/conversa';

// Plano 25, T6b (US-440, US-441, US-450; RN-441, RN-442, RN-448, RN-471, RN-475; §6.2 e §7.2): a conversa no painel, com o
// banco de verdade; só a sessão e o runtime do Next simulados.
const sessao = vi.hoisted(() => ({ atual: null as unknown }));
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('next/cache', () => cache);
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => '/painel/mensagens',
}));
const { default: Conversa, metadata } = await import('./page');
const { enviarAction, liberarAction, pausarAction, retomarAction } = await import('./actions');
const { FormularioDeLiberacao, LiberarDialogo } = await import('./liberar-dialogo');
const { CampoDaConversa } = await import('./campo');
const { SituacaoDaConversa } = await import('./situacao');
const { ListaDeMensagens } = await import('./lista-de-mensagens');

const db = getDb();
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss(); // o envio enfileira os avisos ao paciente
  await closeDb();
  await owner.pool.end();
});
beforeEach(() => cache.revalidatePath.mockClear());
const M = MSG_MENSAGENS;
const CRN = 'CRN-4 12345';
const NOME_PROF = 'Débora Nutricionista';

async function consultorio(o: { carimbo?: boolean } = {}) {
  const T = await consultorioDoChat(db, owner.pool);
  await owner.pool.query('update tenants set crn = $1 where id = $2', [o.carimbo === false ? null : CRN, T.tenantId]);
  await sessaoDe(T);
  return T;
}
async function sessaoDe(T: TenantDeTeste) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  sessao.atual = { ctx: T.ctx, tenant };
}
const html = (el: unknown) => renderToStaticMarkup(el as ReactElement);
const conversa = async (patientId: string, busca: Record<string, string> = {}) =>
  html(await Conversa({ params: Promise.resolve({ patientId }), searchParams: Promise.resolve(busca) } as never));
const erro = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e.message);
const leituras = async (T: TenantDeTeste) => (await naSessao(db, T.ctx, sql`select count(*)::int as n from audit_log where tenant_id = ${T.tenantId} and acao = 'ler' and entidade = 'chat'`))[0].n as number;
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const regiao = (h: string) => /<p(?=[^>]*\brole="status")[^>]*>([\s\S]*?)<\/p>/.exec(h);
const hoje = () => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());

describe('/painel/mensagens/[patientId] — a conversa (US-441)', () => {
  it('o <title> é "Mensagens" (nunca o nome do paciente)', () => {
    expect(metadata).toEqual({ title: 'Mensagens' });
  });

  it('nome, "Abrir ficha", "Liberada em…", as mensagens com hora (<time datetime>), autor, carimbo sem "CRN" repetido, risco, recado; a região viva montada e vazia; auditRead uma vez', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T, { nome: 'Ana Souza Lima' });
    await mensagemDoDono(owner.pool, T, ana, { texto: 'Preciso de ajuda', risco: 'emergencia' });
    await mensagemDoDono(owner.pool, T, ana, { autor: 'nutri', texto: 'Oi, Ana. Estou aqui.' });
    await recadoPara(db, T, [ana.p], 'Feriado na sexta');
    const antes = await leituras(T);
    const h = await conversa(ana.p);
    expect(await leituras(T)).toBe(antes + 1);
    expect(h).toMatch(/<h1[^>]*>Ana Souza Lima<\/h1>/);
    expect(h).toMatch(new RegExp(`<a (?=[^>]*href="/painel/pacientes/${ana.p}")[^>]*>${M.conversa.abrirFicha}</a>`));
    expect(h).toContain(M.estados.liberadaEm(hoje(), 'aceite por escrito'));
    expect(h).toMatch(/<ul(?=[^>]*aria-label="Mensagens")[^>]*>/);
    expect(h).toContain(`>${M.conversa.hoje}<`);
    expect(h).toContain('Preciso de ajuda');
    expect(h).toContain('Oi, Ana. Estou aqui.');
    // hora de cada mensagem no fuso, com o instante completo no datetime
    expect(h.match(/<time dateTime="\d{4}-\d{2}-\d{2}T[^"]+">\d{2}:\d{2}<\/time>/g)?.length).toBe(3);
    // autores (RN-471): o primeiro nome do paciente, "Você" e o carimbo da linha sob o bloco da equipe
    expect(h).toContain('>Ana<');
    expect(h).toContain(`>${M.conversa.voce}<`);
    expect(h).toContain(M.conversa.carimbo(NOME_PROF, CRN));
    expect(h).not.toContain('CRN CRN');
    expect(h).not.toMatch(/CRN CRN-|· CRN CRN/);
    // risco: o selo de alerta na mensagem do paciente
    expect(h).toMatch(/border-erro[^"]*"><svg aria-hidden="true"[\s\S]*?<\/svg>Sinal de risco</);
    // a cópia do recado (CH-D68): o rótulo "Recado" e o carimbo da linha
    const recado = /<li[^>]*data-recado=""[^>]*>[\s\S]*?<\/li>/.exec(h)?.[0] ?? '';
    expect(recado).toContain('Feriado na sexta');
    expect(recado).toContain(`>${M.conversa.recado}<`);
    expect(recado).toContain(M.conversa.carimbo(NOME_PROF, CRN));
    // a região viva sempre montada, vazia, sem rolar (sem ?ok=)
    expect(regiao(h)?.[1]).toBe('');
    expect(h).toMatch(/<p(?=[^>]*\brole="status")(?=[^>]*tabindex="-1")[^>]*>/i);
    // o campo e o envio
    expect(h).toMatch(new RegExp(`<label[^>]*for="texto-mensagem"[^>]*>${M.conversa.campo}</label>`));
    expect(h).toMatch(/<textarea(?=[^>]*id="texto-mensagem")(?=[^>]*name="texto")[^>]*>/);
    expect(h).toContain(`>${M.conversa.enviar}</button>`);
    expect(h).toContain(`>${M.pausa.botao}</button>`);
    expect(h).not.toContain(M.pausa.retomar);
  });

  it('"Enviada" nas próprias ainda não lidas; "Lida" na última própria que o paciente já passou', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    await mensagemDoDono(owner.pool, T, ana, { autor: 'nutri', texto: 'primeira' });
    await mensagemDoDono(owner.pool, T, ana, { autor: 'nutri', texto: 'segunda' });
    const h = await conversa(ana.p);
    expect(h.match(new RegExp(`>${M.conversa.enviada}<`, 'g'))).toHaveLength(2);
    expect(h).not.toContain(`>${M.conversa.lida}<`);
    await minhaConversa(ana.P, {}, db); // o paciente abre
    const depois = await conversa(ana.p);
    expect(depois.match(new RegExp(`>${M.conversa.lida}<`, 'g'))).toHaveLength(1);
    expect(depois).not.toContain(`>${M.conversa.enviada}<`);
    expect(depois.indexOf(`>${M.conversa.lida}<`)).toBeGreaterThan(depois.indexOf('segunda'));
  });

  it('?ok= anuncia na região viva (que recebe o foco, sem rolar); código fora da lista não mostra nada', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    expect(regiao(await conversa(ana.p, { ok: 'liberada' }))?.[1]).toBe(M.liberacao.sucesso);
    expect(regiao(await conversa(ana.p, { ok: 'pausada' }))?.[1]).toBe(M.pausa.sucesso);
    expect(regiao(await conversa(ana.p, { ok: 'retomada' }))?.[1]).toBe(M.pausa.retomada);
    expect(regiao(await conversa(ana.p, { ok: '<script>' }))?.[1]).toBe('');
    expect(readFileSync('src/app/painel/mensagens/[patientId]/situacao.tsx', 'utf8')).toMatch(/focarAviso[\s\S]*\.focus\(/);
  });

  it('não liberada: o texto e "Liberar conversa", sem campo; o diálogo tem o select ("Escolha" e as duas formas), a confirmação e o erro junto ao campo', async () => {
    const T = await consultorio();
    const bia = await pacienteDoChat(db, T, { nome: 'Bia Lima', liberar: false });
    const h = await conversa(bia.p);
    expect(h).toContain(M.estados.naoLiberada('Bia Lima'));
    expect(h).toContain(`>${M.liberacao.botao}</button>`);
    expect(h).not.toContain(`>${M.conversa.enviar}</button>`);
    expect(h).not.toContain(M.pausa.botao);
    expect(h).not.toContain('<textarea');
    const dialogo = html(createElement(FormularioDeLiberacao, { acao: liberarAction.bind(null, bia.p), nome: 'Bia Lima', aoCancelar: () => undefined }));
    // rodada da T6b (minor): a orientação do TCLE é a descrição do diálogo (aria-describedby), não um parágrafo do formulário
    const casca = html(createElement(LiberarDialogo, { acao: liberarAction.bind(null, bia.p), nome: 'Bia Lima' }));
    const idDescricao = /<dialog[^>]*aria-describedby="([^"]+)"/.exec(casca)?.[1];
    expect(idDescricao).toBeTruthy();
    expect(casca).toContain(`<p id="${idDescricao}" class="mt-2">${M.liberacao.texto}</p>`);
    expect(dialogo).not.toContain(M.liberacao.texto);
    expect(dialogo).toContain(M.liberacao.avisoENutricionista);
    expect(dialogo).toMatch(new RegExp(`<label[^>]*for="forma-tcle"[^>]*>${M.liberacao.perguntaForma.replace(/[()?]/g, '\\$&')}</label>`));
    const opcoes = [...dialogo.matchAll(/<option[^>]*value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => [m[1], m[2]]);
    expect(opcoes).toEqual([
      ['', M.liberacao.opcaoInicial],
      ['termo_assinado', 'Termo assinado (em papel ou digital)'],
      ['aceite_escrito', 'Aceite por escrito (mensagem ou e-mail)'],
    ]);
    expect(dialogo).toMatch(/<input(?=[^>]*type="checkbox")(?=[^>]*name="confirmacao")[^>]*>/);
    expect(dialogo).toContain(M.liberacao.confirmacao);
    expect(dialogo).toContain(`>${M.liberacao.liberar}</button>`);
    expect(dialogo).toContain(`>${M.liberacao.cancelar}</button>`);
    expect(dialogo).not.toContain(M.liberacao.erro);
    const comErro = html(
      createElement(FormularioDeLiberacao, { acao: liberarAction.bind(null, bia.p), nome: 'Bia Lima', aoCancelar: () => undefined, estadoInicial: { marca: 'x', erro: M.liberacao.erro, forma: 'termo_assinado', confirmou: false, semCarimbo: false } }),
    );
    const idErro = new RegExp(`<p(?=[^>]*id="([^"]+)")[^>]*>${M.liberacao.erro}</p>`).exec(comErro)?.[1];
    expect(idErro).toBeTruthy();
    expect(comErro).toMatch(new RegExp(`<select(?=[^>]*aria-describedby="${idErro}")(?=[^>]*aria-invalid="true")[^>]*>`));
    expect(comErro).toMatch(/<option[^>]*value="termo_assinado"[^>]*selected=""/);
    expect(readFileSync('src/app/painel/mensagens/[patientId]/liberar-dialogo.tsx', 'utf8')).toMatch(/<Dialogo\b/);
    expect(readFileSync('src/app/painel/mensagens/[patientId]/liberar-dialogo.tsx', 'utf8')).not.toMatch(/window\.confirm|ConfirmarBotao/);
  });

  it('liberarAction: sem a forma ou a confirmação → o erro (nada gravado); com as duas → ?ok=liberada e a conversa liberada', async () => {
    const T = await consultorio();
    const bia = await pacienteDoChat(db, T, { nome: 'Bia Lima', liberar: false });
    const semForma = await liberarAction(bia.p, null, form({ confirmacao: 'sim' }));
    expect(semForma).toMatchObject({ erro: M.liberacao.erro, forma: '', confirmou: true });
    const semConfirmar = await liberarAction(bia.p, null, form({ forma: 'aceite_escrito' }));
    expect(semConfirmar).toMatchObject({ erro: M.liberacao.erro, forma: 'aceite_escrito', confirmou: false });
    expect(await conversa(bia.p)).toContain(M.estados.naoLiberada('Bia Lima'));
    // rodada da T6c (minor 2 da T6b): `r` muda a cada ato, para a região reanunciar e refocar o mesmo texto
    expect(await erro(liberarAction(bia.p, null, form({ forma: 'termo_assinado', confirmacao: 'sim' })))).toMatch(new RegExp(`^redirect /painel/mensagens/${bia.p}\\?ok=liberada&r=[0-9a-f]{8}$`));
    expect(cache.revalidatePath).toHaveBeenCalledWith('/painel', 'layout');
    expect(await conversa(bia.p)).toContain(M.estados.liberadaEm(hoje(), 'termo assinado'));
  });

  it('sem carimbo: liberar mostra o texto com o link ao Perfil (sem o botão); a ação devolve o mesmo texto', async () => {
    const T = await consultorio({ carimbo: false });
    const p = await novoPaciente(db, T.ctx, { nome: 'Caio Reis' });
    const h = await conversa(p.id);
    expect(h).toMatch(/Para liberar a conversa, preencha seu nome e seu CRN em <a (?=[^>]*href="\/painel\/configuracoes\/perfil")[^>]*>Configurações<\/a>\./);
    expect(h).not.toContain(`>${M.liberacao.botao}</button>`);
    expect(await liberarAction(p.id, null, form({ forma: 'aceite_escrito', confirmacao: 'sim' }))).toMatchObject({ erro: M.liberacao.semCarimbo, semCarimbo: true });
  });

  it('liberada e o carimbo apagado depois: no lugar do campo, o texto do envio com o link ao Perfil', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    await owner.pool.query('update tenants set crn = null where id = $1', [T.tenantId]);
    await sessaoDe(T);
    const h = await conversa(ana.p);
    expect(h).toMatch(/Para enviar, preencha seu nome e seu CRN em <a (?=[^>]*href="\/painel\/configuracoes\/perfil")[^>]*>Configurações<\/a>\./);
    expect(h).not.toContain('<textarea');
    expect(await pausarAction(ana.p)).toMatchObject({ erro: M.pausa.semCarimbo, semCarimbo: true }); // CH-D75
  });

  it('pausada: o selo, "Retomar conversa" e sem campo; pausar → ?ok=pausada; retomar → ?ok=retomada', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T, { nome: 'Ana Souza' });
    expect(await erro(pausarAction(ana.p))).toMatch(new RegExp(`^redirect /painel/mensagens/${ana.p}\\?ok=pausada&r=[0-9a-f]{8}$`));
    expect(cache.revalidatePath).toHaveBeenCalledWith('/painel', 'layout');
    const h = await conversa(ana.p);
    expect(h).toContain(M.estados.seloPausada);
    expect(h).toContain(`>${M.pausa.retomar}</button>`);
    expect(h).not.toContain(`>${M.pausa.botao}</button>`);
    expect(h).not.toContain('<textarea');
    expect(await erro(retomarAction(ana.p))).toMatch(new RegExp(`^redirect /painel/mensagens/${ana.p}\\?ok=retomada&r=[0-9a-f]{8}$`));
    const r = await conversa(ana.p);
    expect(r).toContain('<textarea');
    expect(r).not.toContain(M.estados.seloPausada);
    expect(readFileSync('src/app/painel/mensagens/[patientId]/pausar-dialogo.tsx', 'utf8')).toMatch(/<Dialogo\b/);
  });

  it('arquivado e bloqueado: só leitura (o texto, as mensagens e nenhum campo ou ato)', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    await mensagemDoDono(owner.pool, T, ana, { texto: 'mensagem antiga' });
    await owner.pool.query("update patients set status = 'arquivado' where id = $1", [ana.p]);
    const a = await conversa(ana.p);
    expect(a).toContain(M.estados.arquivado);
    expect(a).toContain('mensagem antiga');
    for (const t of ['<textarea', `>${M.pausa.botao}</button>`, `>${M.liberacao.botao}</button>`]) expect(a).not.toContain(t);
    await owner.pool.query("update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = current_date + 30 where id = $1", [ana.p]);
    const b = await conversa(ana.p);
    expect(b).toContain(M.estados.bloqueado);
    expect(b).not.toContain('<textarea');
  });

  it('anonimizado: o texto da conversa apagada, sem lista nem campo', async () => {
    const T = await consultorio();
    const p = await novoPaciente(db, T.ctx, { nome: 'Davi Melo' });
    await owner.pool.query("update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = current_date - 2, anonimizado_em = now() where id = $1", [p.id]);
    const h = await conversa(p.id);
    expect(h).toContain(M.estados.anonimizado);
    expect(h).not.toMatch(/aria-label="Mensagens"|<textarea/);
  });

  it('id inexistente, inválido ou de outro consultório → notFound()', async () => {
    const outro = await consultorio();
    const deOutro = await pacienteDoChat(db, outro);
    await consultorio();
    expect(await erro(conversa(deOutro.p))).toBe('notFound');
    expect(await erro(conversa(crypto.randomUUID()))).toBe('notFound');
    expect(await erro(conversa('abc'))).toBe('notFound');
  });

  it('paciente sem conta: o aviso com o nome; o envio grava a mensagem sem nenhuma notificação', async () => {
    const T = await consultorio();
    const p = await novoPaciente(db, T.ctx, { nome: 'Eva Reis' });
    expect(await liberarConversa(T.ctx, p.id, { forma: 'termo_assinado', confirmou: true }, db)).toBe('ok');
    const h = await conversa(p.id);
    expect(h).toContain(M.estados.semAcesso('Eva Reis'));
    expect(h).toContain('<textarea');
    const r = await enviarAction(p.id, null, form({ texto: 'Bem-vinda!', js: '1' }));
    expect(r).toMatchObject({ erro: null, texto: '', enviada: true });
    const [{ n }] = await naSessao(db, T.ctx, sql`select count(*)::int as n from notifications where tenant_id = ${T.tenantId} and patient_id = ${p.id}`);
    expect(n).toBe(0);
    expect(await conversa(p.id)).toContain('Bem-vinda!');
  });

  it('enviarAction: vazio e longo devolvem o erro e o texto; conversa pausada → o erro com o texto; com JS devolve o estado; sem JS volta pela página (redirect)', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    expect(await enviarAction(ana.p, null, form({ texto: '   ', js: '1' }))).toMatchObject({ erro: M.erros.semConteudo, texto: '   ', enviada: false });
    const longo = 'a'.repeat(2001);
    expect(await enviarAction(ana.p, null, form({ texto: longo, js: '1' }))).toMatchObject({ erro: M.erros.textoLongo, texto: longo });
    const ok = await enviarAction(ana.p, null, form({ texto: 'Olá!', js: '1' }));
    expect(ok).toMatchObject({ erro: null, texto: '', enviada: true });
    expect(typeof (ok as { marca: string }).marca).toBe('string');
    expect(cache.revalidatePath).toHaveBeenCalledWith('/painel', 'layout');
    expect(await erro(enviarAction(ana.p, null, form({ texto: 'Sem JS' })))).toBe(`redirect /painel/mensagens/${ana.p}`);
    expect(await conversa(ana.p)).toContain('Sem JS');
    await pausarConversa(T.ctx, ana.p, db);
    expect(await enviarAction(ana.p, null, form({ texto: 'Na pausa', js: '1' }))).toMatchObject({ erro: M.erros.conversaFechada, texto: 'Na pausa', enviada: false });
  });

  it('erro inesperado (paciente de outro consultório, o carimbo limpo no meio): o texto genérico da §6.2 com o texto de volta, nunca um 500 cru', async () => {
    const outro = await consultorio();
    const deOutro = await pacienteDoChat(db, outro);
    await consultorio();
    expect(await enviarAction(deOutro.p, null, form({ texto: 'Oi', js: '1' }))).toMatchObject({ erro: M.erros.falha, texto: 'Oi', enviada: false });
    // CH-D75: o erro genérico de cada ato
    expect(await liberarAction(deOutro.p, null, form({ forma: 'aceite_escrito', confirmacao: 'sim' }))).toMatchObject({ erro: M.liberacao.falha });
    // rodada da T6c (minor 5 da T6b): o erro genérico não marca os campos como inválidos
    const generico = html(
      createElement(FormularioDeLiberacao, { acao: liberarAction.bind(null, deOutro.p), nome: 'x', aoCancelar: () => undefined, estadoInicial: { marca: 'g', erro: M.liberacao.falha, forma: 'aceite_escrito', confirmou: true, semCarimbo: false } }),
    );
    expect(generico).toContain(M.liberacao.falha);
    expect(generico).not.toContain('aria-invalid');
    const pausa = await pausarAction(deOutro.p);
    expect(pausa).toMatchObject({ erro: M.pausa.falha, semCarimbo: false });
    expect(typeof (pausa as { marca?: unknown }).marca).toBe('string'); // minor 3 da T6b: o erro repetido é reanunciado
    expect(await erro(retomarAction(deOutro.p))).toMatch(new RegExp(`^redirect /painel/mensagens/${deOutro.p}\\?erro=retomar&r=[0-9a-f]{8}$`));
  });

  it('"Ver mensagens anteriores" com ?antes= (o id da primeira mostrada), sem prefetch; a página anterior mostra as mais antigas', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const base = Date.parse('2026-11-20T12:00:00Z');
    for (let i = 0; i < 51; i++) await mensagemDoDono(owner.pool, T, ana, { texto: `m${i}`, criadaEm: new Date(base + i * 60_000).toISOString() });
    const h = await conversa(ana.p);
    expect(h).not.toContain('>m0<');
    const primeira = /data-mensagem="([0-9a-f-]{36})"/.exec(h)?.[1];
    expect(h).toMatch(new RegExp(`<a (?=[^>]*href="/painel/mensagens/${ana.p}\\?antes=${primeira}")[^>]*>${M.conversa.verAnteriores}</a>`));
    expect(await conversa(ana.p, { antes: primeira! })).toContain('>m0<');
  });

  it('/code-review do PR 2 (I1, b): na página ?antes=, a própria mensagem lida mostra "Lida" (a última lida é mais nova que tudo na tela)', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const base = Date.parse('2026-11-20T12:00:00Z');
    for (let i = 0; i < 53; i++) await mensagemDoDono(owner.pool, T, ana, { autor: 'nutri', texto: `m${i}`, criadaEm: new Date(base + i * 60_000).toISOString() });
    await minhaConversa(ana.P, {}, db); // o paciente lê até a m52
    const primeira = /data-mensagem="([0-9a-f-]{36})"/.exec(await conversa(ana.p))?.[1];
    const h = await conversa(ana.p, { antes: primeira! });
    expect(h).toContain('>m2<');
    expect(h).not.toContain(`>${M.conversa.enviada}<`);
    expect(h.match(new RegExp(`>${M.conversa.lida}<`, 'g'))).toHaveLength(1);
    expect(h.indexOf(`>${M.conversa.lida}<`)).toBeGreaterThan(h.indexOf('>m2<'));
  });

  it('/code-review do PR 2 (I2, nit 4): o campo sabe se está na página ?antes= (o envio leva à conversa sem ?antes=) e se a URL tem um retorno já mostrado; sem JS, o redirect volta sem ?antes=', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const base = Date.parse('2026-11-20T12:00:00Z');
    for (let i = 0; i < 51; i++) await mensagemDoDono(owner.pool, T, ana, { texto: `m${i}`, criadaEm: new Date(base + i * 60_000).toISOString() });
    const primeira = /data-mensagem="([0-9a-f-]{36})"/.exec(await conversa(ana.p))?.[1];
    const campoEm = async (busca: Record<string, string>) => propsDe(await Conversa({ params: Promise.resolve({ patientId: ana.p }), searchParams: Promise.resolve(busca) } as never), CampoDaConversa);
    expect(await campoEm({ antes: primeira! })).toMatchObject({ patientId: ana.p, naAnterior: true, limparRetorno: false });
    expect(await campoEm({})).toMatchObject({ naAnterior: false, limparRetorno: false });
    expect(await campoEm({ ok: 'liberada', r: '0123abcd' })).toMatchObject({ naAnterior: false, limparRetorno: true });
    expect(await erro(enviarAction(ana.p, null, form({ texto: 'Sem JS, de ?antes=' })))).toBe(`redirect /painel/mensagens/${ana.p}`);
  });

  it('rodada da T6b: ?erro=retomar mostra "Não foi possível retomar a conversa. Tente de novo." na região; código fora da lista, nada', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    expect(regiao(await conversa(ana.p, { erro: 'retomar' }))?.[1]).toBe(M.pausa.falhaRetomar);
    expect(readFileSync('src/app/painel/mensagens/[patientId]/pausar-dialogo.tsx', 'utf8')).toMatch(/<p key=\{estado\.marca\} role="alert"/);
    expect(readFileSync('src/app/painel/mensagens/[patientId]/situacao.tsx', 'utf8')).toMatch(/\[focarAviso, aviso, marcador, abrirNoFim(, rolarComAviso)?\]/);
    expect(regiao(await conversa(ana.p, { erro: 'outra' }))?.[1]).toBe('');
  });

  it('rodada da T6b (C1): uma mensagem nova (ou a leitura do paciente) não muda a chave de nada entre a página e o campo nem a região viva — o rascunho e o foco ficam', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T, { nome: 'Ana Souza' });
    await mensagemDoDono(owner.pool, T, ana, { autor: 'nutri', texto: 'primeira' });
    const arvore = async () => Conversa({ params: Promise.resolve({ patientId: ana.p }), searchParams: Promise.resolve({}) } as never);
    const antes = caminhoAte(await arvore(), CampoDaConversa);
    const regiaoAntes = caminhoAte(await arvore(), SituacaoDaConversa);
    expect(antes).not.toBeNull();
    expect(regiaoAntes).not.toBeNull();
    await mensagemDoDono(owner.pool, T, ana, { texto: 'nova do paciente' }); // chega mensagem nova (o refresh da tela)
    await minhaConversa(ana.P, {}, db); // e o paciente lê (o "Lida" muda)
    expect(caminhoAte(await arvore(), CampoDaConversa)).toEqual(antes);
    expect(caminhoAte(await arvore(), SituacaoDaConversa)).toEqual(regiaoAntes);
    for (const passo of antes!) expect(passo, 'nenhuma chave com id de mensagem no caminho').not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    expect(readFileSync('src/app/painel/mensagens/[patientId]/page.tsx', 'utf8')).not.toMatch(/<ProvedorDaLeitura\s[^>]*key=/);
  });

  it('rodada da T6b (minors): os separadores de dia não são itens da lista; sem nome gravado, nada de <p> vazio de autor', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    await mensagemDoDono(owner.pool, T, ana, { texto: 'ontem', criadaEm: new Date(Date.now() - 86_400_000).toISOString() });
    await mensagemDoDono(owner.pool, T, ana, { texto: 'hoje' });
    const h = await conversa(ana.p);
    const lista = /<ul(?=[^>]*aria-label="Mensagens")[^>]*>([\s\S]*)<\/ul>/.exec(h)?.[1] ?? '';
    const filhos = [...lista.matchAll(/<li\b([^>]*)>/g)].map((m) => m[1]);
    expect(filhos.length).toBeGreaterThanOrEqual(2);
    for (const a of filhos) expect(a).toMatch(/data-mensagem="/);
    expect(lista).toContain(`>${M.conversa.hoje}<`);
    expect(lista).toContain(`>${M.conversa.ontem}<`);
    // a mensagem da equipe de outra usuária sem o nome gravado (o CHECK não deixa no banco; a tela não confia nisso)
    const semNome = html(
      createElement(ListaDeMensagens, {
        patientId: crypto.randomUUID(),
        fuso: 'America/Sao_Paulo',
        primeiroNome: 'Ana',
        mensagens: [{ id: crypto.randomUUID(), autor: 'nutri', minha: false, autorNome: null, autorCrn: null, texto: 'oi', recado: false, duvidaEm: null, risco: null, anexo: null, criadaEm: new Date(), lida: false }],
      }),
    );
    expect(semNome).not.toMatch(/<p class="text-sm font-semibold"><\/p>/);
  });
});

describe('rodada da T6b — diálogos (I2 e minors)', () => {
  it('I2: o <form> do diálogo de liberar não remonta (a chave só nos campos); o foco vai ao primeiro campo inválido ou ao link do Perfil', () => {
    const f = readFileSync('src/app/painel/mensagens/[patientId]/liberar-dialogo.tsx', 'utf8');
    expect(f).not.toMatch(/<form[^>]*\bkey=/);
    expect(f).toMatch(/<CamposDaLiberacao key=\{estado\?\.marca/);
    expect(f).toMatch(/link-perfil-liberacao/);
    expect(f).toMatch(/forma-tcle/);
    expect(f).toMatch(/confirmacao-tcle/);
    expect(f).toMatch(/\.focus\(\)/);
  });
  it('minor: ao fechar o diálogo de pausar, o erro anterior não volta (o formulário remonta a cada abertura); o erro do campo é reanunciado', () => {
    const p = readFileSync('src/app/painel/mensagens/[patientId]/pausar-dialogo.tsx', 'utf8');
    expect(p).toMatch(/<FormularioDePausa key=\{aberturas\}/);
  });
});

type No = { type?: unknown; key?: string | null; props?: { children?: unknown } };
/** O caminho (tipo e chave de cada elemento) da raiz até o primeiro elemento do tipo `alvo`; null se não achar. */
function caminhoAte(raiz: unknown, alvo: unknown): string[] | null {
  const nome = (t: unknown) => (typeof t === 'string' ? t : typeof t === 'function' ? t.name : typeof t === 'symbol' ? String(t) : 'objeto');
  // rodada da T6c (minor 6 da T6b): o índice do irmão entra em cada passo — o React reconcilia pela posição sem `key`
  const andar = (n: unknown, caminho: string[], indice: number): string[] | null => {
    if (Array.isArray(n)) {
      for (const [i, x] of n.entries()) {
        const r = andar(x, caminho, i);
        if (r) return r;
      }
      return null;
    }
    if (!n || typeof n !== 'object') return null;
    const no = n as No;
    const aqui = [...caminho, `${indice}:${nome(no.type)}#${no.key ?? ''}`];
    if (no.type === alvo) return aqui;
    return andar(no.props?.children, aqui, 0);
  };
  return andar(raiz, [], 0);
}

/** As props do primeiro elemento do tipo `alvo` na árvore devolvida pela página. */
function propsDe(raiz: unknown, alvo: unknown): Record<string, unknown> | null {
  if (Array.isArray(raiz)) {
    for (const x of raiz) {
      const r = propsDe(x, alvo);
      if (r) return r;
    }
    return null;
  }
  if (!raiz || typeof raiz !== 'object') return null;
  const no = raiz as { type?: unknown; props?: Record<string, unknown> & { children?: unknown } };
  if (no.type === alvo) return no.props ?? {};
  return propsDe(no.props?.children, alvo);
}

describe('Plano 25, T8a — anexos na conversa do painel (RN-454; §6.2 v0.3)', () => {
  const PDF = () => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2048, 7)]);

  it('anexo pronto: "Arquivo PDF · {nome} · {tamanho}" e "Abrir" para a rota que audita (nunca a URL assinada no HTML); imagem em processamento sem link', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const { salvarAnexoDaNutri } = await import('@/modules/mensagens/anexos');
    const pdf = (await salvarAnexoDaNutri(T.ctx, ana.p, { conteudo: PDF(), nome: 'C:\\exames\\laudo.pdf' }, { db })) as { id: string };
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]);
    await salvarAnexoDaNutri(T.ctx, ana.p, { conteudo: jpeg, nome: 'a.jpg' }, { db });
    const h = await conversa(ana.p);
    expect(h).toContain(M.conversa.arquivoPdf('laudo.pdf', '2 KB'));
    expect(h).toContain(`href="/api/painel/mensagens/${ana.p}/anexos/${pdf.id}"`);
    expect((h.match(new RegExp(`>${M.conversa.abrirAnexo}<span class="sr-only"> \\(abre em nova aba\\)</span></a>`, 'g')) ?? []).length).toBe(1);
    expect(h).toContain(M.conversa.imagemProcessando);
    expect(h).not.toMatch(/\/api\/arquivos\?/);
    expect(h).not.toContain('chat_anexo');
  });

  it('o campo: "Anexar arquivo" com a ajuda, `accept` só com as imagens e o PDF; sem JS, o "Enviar" manda o formulário à rota do anexo (multipart)', () => {
    const h = html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1' }));
    expect(h).toMatch(/<label for="arquivo-mensagem"[^>]*>Anexar arquivo<\/label>/);
    const seletor = /<input id="arquivo-mensagem"[^>]*>/.exec(h)?.[0] ?? '';
    expect(seletor).toContain('type="file"');
    expect(seletor).toContain('name="arquivo"');
    expect(seletor).toContain('accept="image/jpeg,image/png,image/heic,image/heif,.heic,.heif,application/pdf"');
    expect(seletor).toContain('aria-describedby="ajuda-anexo"');
    expect(h).toContain(`<p id="ajuda-anexo" class="text-sm text-suave">${M.conversa.ajudaAnexo}</p>`);
    expect(h).toMatch(/<button[^>]*formAction="\/api\/painel\/mensagens\/p1\/anexo"[^>]*formMethod="post"|<button[^>]*formMethod="post"[^>]*formAction="\/api\/painel\/mensagens\/p1\/anexo"/i);
    expect(h).toMatch(/formEncType="multipart\/form-data"/i);
  });

  it('/code-review do PR 3 (CR-3, CH-D78): sem JS, dois "Enviar" trocados pelo CSS — sem anexo, o da Server Action (`formNoValidate`); com o seletor `required` válido (arquivo escolhido), o da rota do anexo; com JS, um só, sem `required`', () => {
    const h = html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1' }));
    expect(/<form[^>]*>/.exec(h)?.[0]).toMatch(/class="[^"]*\bgroup\b/);
    expect(/<input id="arquivo-mensagem"[^>]*>/.exec(h)?.[0]).toMatch(/\brequired=""/);
    const botoes = [...h.matchAll(/<button[^>]*type="submit"[^>]*>[^<]*<\/button>/g)].map((m) => m[0]);
    expect(botoes).toHaveLength(2);
    const [daAction, daRota] = [botoes.find((b) => !/formAction=/i.test(b)) ?? '', botoes.find((b) => /formAction=/i.test(b)) ?? ''];
    // o da Server Action: não valida o seletor `required` e some quando há arquivo escolhido
    expect(daAction).toMatch(/formNoValidate=""/i);
    expect(daAction).toContain('group-has-[#arquivo-mensagem:valid]:hidden');
    expect(daAction).toContain(`>${M.conversa.enviar}</button>`);
    // o da rota: escondido até haver arquivo (o invólucro some; o botão aparece com o seletor válido)
    expect(daRota).toMatch(/formAction="\/api\/painel\/mensagens\/p1\/anexo"/i);
    expect(daRota).toContain(`>${M.conversa.enviar}</button>`);
    expect(h).toMatch(/<span class="hidden group-has-\[#arquivo-mensagem:valid\]:contents"><button[^>]*formAction="\/api\/painel\/mensagens\/p1\/anexo"/i);
    // a dúvida (só texto): um "Enviar" só, da Server Action, sem seletor
    const duvida = html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1', duvidaId: 'd1' }));
    expect(duvida.match(/<button[^>]*type="submit"/g)).toHaveLength(1);
    expect(duvida).not.toMatch(/formAction=/i);
  });

  it('`?erro=` do envio sem JS: o código fechado mostra o texto junto ao campo; código fora da lista, nada; sem o campo (conversa pausada), na região viva', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const comErro = await conversa(ana.p, { erro: 'formato' });
    expect(comErro).toMatch(new RegExp(`<p id="erro-mensagem" role="alert"[^>]*>${M.erros.formato}</p>`));
    expect(regiao(comErro)?.[1] ?? '').not.toContain(M.erros.formato);
    const estranho = await conversa(ana.p, { erro: 'toString' });
    expect(estranho).not.toContain('id="erro-mensagem"');
    await pausarConversa(T.ctx, ana.p, db);
    const pausada = await conversa(ana.p, { erro: 'conversa' });
    expect(regiao(pausada)?.[1]).toContain(M.erros.conversaFechada);
  });
});

describe('Rodada da T8a (revisão de interface) — painel', () => {
  const PDF = () => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2048, 7)]);
  const campoFonte = () => readFileSync('src/app/painel/mensagens/[patientId]/campo.tsx', 'utf8');

  it('I1: "Abrir" abre em nova aba (o rascunho fica), com o aviso "(abre em nova aba)" no nome acessível', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const { salvarAnexoDaNutri } = await import('@/modules/mensagens/anexos');
    const pdf = (await salvarAnexoDaNutri(T.ctx, ana.p, { conteudo: PDF(), nome: 'laudo.pdf' }, { db })) as { id: string };
    const h = await conversa(ana.p);
    const link = new RegExp(`<a href="/api/painel/mensagens/${ana.p}/anexos/${pdf.id}"[^>]*>([\\s\\S]*?)</a>`).exec(h);
    expect(link?.[0]).toContain('target="_blank"');
    expect(link?.[0]).toContain('rel="noopener noreferrer"');
    expect(link?.[1].replace(/<[^>]+>/g, '')).toBe(`${M.conversa.abrirAnexo} (abre em nova aba)`);
  });

  it('I4: o campo "Mensagem" com maxlength 2000 (sem JS, o `longo` não chega à rota)', () => {
    expect(html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1' }))).toMatch(/<textarea(?=[^>]*id="texto-mensagem")(?=[^>]*maxLength="2000")[^>]*>/i);
  });

  it('I5: o seletor leva `name="arquivo"` sempre (o escolhido antes da hidratação vai no envio) e a action usa arquivoDoFormulario', () => {
    const f = campoFonte();
    expect(f).not.toMatch(/name=\{comJs \? undefined/);
    expect(f).toMatch(/arquivoDoFormulario\(dados, 'arquivo'\)/);
  });

  it('M1: erro de anexo ligado ao seletor (não ao campo de texto); `vazio`/`longo` ligados ao texto com aria-invalid', () => {
    const doAnexo = html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1', erroInicial: M.erros.formato }));
    expect(/<input id="arquivo-mensagem"[^>]*>/.exec(doAnexo)?.[0]).toMatch(/aria-describedby="[^"]*erro-mensagem/);
    expect(/<textarea[^>]*>/.exec(doAnexo)?.[0]).not.toMatch(/aria-invalid|erro-mensagem/);
    const doTexto = html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1', erroInicial: M.erros.semConteudo }));
    expect(/<textarea[^>]*>/.exec(doTexto)?.[0]).toMatch(/aria-invalid="true"/);
    expect(/<input id="arquivo-mensagem"[^>]*>/.exec(doTexto)?.[0]).not.toContain('erro-mensagem');
  });

  it('I3: depois do envio com anexo, a conversa refaz por uma Server Action aguardada (nada de router.refresh solto)', async () => {
    const f = campoFonte();
    // rodada da T9 (I2): o único router.refresh() é o da resposta à dúvida, logo depois de ir a `irPara` (nunca no anexo)
    expect(f.match(/router\.refresh\(\)/g) ?? []).toHaveLength(1);
    expect(f).toMatch(/router\.replace\(estado\.irPara, \{ scroll: false \}\);\s*router\.refresh\(\);/);
    expect(f).toMatch(/await revalidarSemDerrubar\(revalidarConversaAction\)/); // onda final do PR 3 (M1)
    const { revalidarConversaAction } = await import('./actions');
    const T = await consultorio();
    await sessaoDe(T);
    await revalidarConversaAction();
    expect(cache.revalidatePath).toHaveBeenCalledWith('/painel', 'layout');
  });

  it('I6 e M5: a prévia é um grupo com nome ("Anexar arquivo"), o foco vai a "Remover anexo" ao escolher; a miniatura nasce num efeito', () => {
    const f = campoFonte();
    expect(f).toMatch(/role="group"/);
    expect(f).toMatch(/aria-label=\{C\.anexarArquivo\}/);
    expect(f).toMatch(/removerRef\.current\?\.focus\(\)/);
    expect(f).not.toMatch(/useMemo\(\(\) => \([^)]*createObjectURL/);
  });
});

describe('Revisão da T8b (I8) — o envio com anexo no painel', () => {
  it('"Enviando…" na região de status durante o envio com anexo; "Remover anexo" e o seletor desabilitados', () => {
    const f = readFileSync('src/app/painel/mensagens/[patientId]/campo.tsx', 'utf8');
    expect(f).toMatch(/role="status"[^>]*>\s*\{enviando && arquivo \? C\.enviando : ''\}/);
    expect(f).toMatch(/<button ref=\{removerRef\} type="button" disabled=\{desabilitado\}/);
    expect(f).toMatch(/desabilitado=\{enviando && !!arquivo\}/);
  });
});

describe('Rodada da T9 (pendências da T8, interface M3, M4 e forma) — o anexo no painel', () => {
  const f = () => readFileSync('src/app/painel/mensagens/[patientId]/campo.tsx', 'utf8');
  it('M3: o arquivo recuperado na montagem passa por escolherComPrevia (com a miniatura); a miniatura é revogada quando o arquivo sai (Remover ou envio)', () => {
    expect(f()).toMatch(/if \(comJs && recuperado\) escolherComPrevia\(recuperado\)/);
    expect(f()).toMatch(/if \(!arquivo && urlDaPrevia\.current\) \{\s*URL\.revokeObjectURL\(urlDaPrevia\.current\);\s*urlDaPrevia\.current = null;/);
  });
  it('M4: "Remover anexo" descrito pelo parágrafo com o nome e o tamanho do arquivo', () => {
    expect(f()).toMatch(/<p id="anexo-escolhido"/);
    expect(f()).toMatch(/<button ref=\{removerRef\}[^>]*aria-describedby="anexo-escolhido"/);
  });
  it('forma: a região de status vazia não soma margem (empty:m-0), sempre montada', () => {
    expect(f()).toMatch(/<p role="status" className="[^"]*\bempty:m-0\b[^"]*">\s*\{enviando && arquivo \? C\.enviando : ''\}/);
  });
});

/**
 * Plano 25, T9 (US-447; RN-460; §6.2 "Dúvida (painel)", §7.2): `?duvida=` na conversa — a faixa acima do campo, "Ver a
 * pergunta" em nova aba, a dica, "Cancelar resposta" (o rascunho fica: o campo não remonta) e o envio que resolve a dúvida.
 */
describe('Plano 25, T9 — a dúvida da IA Nutri respondida pela conversa', () => {
  const D = M.duvida;
  const encaminhada = (o: Record<string, unknown> = {}) => ({ status: 'respondida', texto: 'Posso trocar o arroz?', encaminhadaEm: new Date(), ...o });
  const faixa = (h: string) => /<div[^>]*data-guia="conversa-duvida"[^>]*>[\s\S]*?<\/div>/.exec(h)?.[0] ?? null;
  const duvidaDe = async (T: TenantDeTeste, id: string) => (await naSessao(db, T.ctx, sql`select resolucao, resolvida_por from ia_nutri_mensagens where id = ${id}`))[0];

  it('?duvida= da dúvida aberta do paciente: a faixa "Respondendo à dúvida de {data}" acima do campo, "Ver a pergunta" em nova aba (com o aviso), a dica e "Cancelar resposta"; o campo leva a dúvida e não oferece anexo', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const d = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada({ createdAt: new Date('2026-11-15T13:00:00Z') }));
    const h = await conversa(ana.p, { duvida: d });
    const f = faixa(h);
    expect(f).not.toBeNull();
    expect(f).toContain(D.faixa('15/11/2026'));
    expect(f).toContain(D.dica);
    const ver = new RegExp(`<a [^>]*>${D.verAPergunta}[\\s\\S]*?</a>`).exec(f!)?.[0] ?? '';
    expect(ver).toContain(`href="/painel/duvidas/${d}"`);
    expect(ver).toContain('target="_blank"');
    expect(ver).toContain('rel="noopener noreferrer"');
    expect(ver).toContain(D.abreEmNovaAba);
    expect(f).toMatch(new RegExp(`<a [^>]*href="/painel/mensagens/${ana.p}"[^>]*>${D.cancelarResposta}</a>`));
    // acima do campo, dentro do rodapé
    expect(h.indexOf('data-guia="conversa-duvida"')).toBeGreaterThan(h.indexOf('id="rodape-da-conversa"'));
    expect(h.indexOf('data-guia="conversa-duvida"')).toBeLessThan(h.indexOf('id="texto-mensagem"'));
    expect(h).toMatch(new RegExp(`<input type="hidden" name="duvida" value="${d}"/>`));
    expect(h).not.toContain('id="arquivo-mensagem"');
    // a abertura da conversa não abre a dúvida (a leitura da pergunta é a da tela dela, com o seu auditRead)
    expect(h).not.toContain('Posso trocar o arroz?');
  });

  it('?duvida= que já não existe (180 dias), inválida, de outro paciente ou com o selo de quem desativou → sem faixa, "Esta dúvida não está mais disponível."; já resolvida → "Esta dúvida já foi tratada."; nenhum leva a dúvida no campo', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const bia = await pacienteDoChat(db, T, { nome: 'Bia Lima' });
    const deBia = await mensagemNoBanco(db, T.tenantId, bia.p, encaminhada());
    const minima = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada({ risco: 'modelo', revogadaEm: new Date(), texto: null }));
    const vista = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada({ resolvidaEm: new Date(), resolvidaPor: T.nutriId, resolucao: 'vista' }));
    for (const id of [deBia, minima, '00000000-0000-4000-8000-000000000000', 'abc']) {
      const h = await conversa(ana.p, { duvida: id });
      expect(faixa(h), id).toBeNull();
      // rodada da T9 (interface M1): o aviso na região viva, uma vez só
      expect(regiao(h)?.[1], id).toBe(D.indisponivel);
      expect(h.split(D.indisponivel), id).toHaveLength(2);
      expect(h, id).not.toContain('name="duvida"');
    }
    const h = await conversa(ana.p, { duvida: vista });
    expect(faixa(h)).toBeNull();
    expect(regiao(h)?.[1]).toBe(D.jaTratada);
    expect(h.split(D.jaTratada)).toHaveLength(2);
    expect(h).not.toContain('name="duvida"');
  });

  it('?duvida= com a conversa pausada: sem faixa e sem campo (a conversa mostra a situação dela)', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const d = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada());
    await pausarConversa(T.ctx, ana.p, db);
    const h = await conversa(ana.p, { duvida: d });
    expect(faixa(h)).toBeNull();
    expect(h).not.toContain('id="texto-mensagem"');
  });

  it('?ok=respondida anuncia "Resposta enviada. A dúvida saiu da fila." na região viva; a mensagem mostra "Resposta à dúvida de {data}, encaminhada pela IA Nutri", sem link', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const d = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada({ createdAt: new Date('2026-11-15T13:00:00Z') }));
    expect(await enviarAction(ana.p, null, form({ texto: 'Pode trocar por batata-doce.', duvida: d, js: '1' }))).toMatchObject({ enviada: true });
    const h = await conversa(ana.p, { ok: 'respondida' });
    expect(regiao(h)?.[1]).toBe(D.respostaEnviada);
    const item = new RegExp(`<li[^>]*>[\\s\\S]*?${M.conversa.respostaADuvida('15/11/2026')}[\\s\\S]*?</li>`).exec(h)?.[0] ?? '';
    expect(item).toContain('Pode trocar por batata-doce.');
    expect(item).not.toContain('/painel/duvidas/');
  });

  it('enviarAction com a dúvida: com JS → o estado de enviado, sem texto, que leva a ?ok=respondida (com o marcador); sem JS → redirect a ?ok=respondida; a dúvida sai da fila em nome da usuária', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const d1 = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada());
    const d2 = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada());
    const comJs = await enviarAction(ana.p, null, form({ texto: 'Resposta 1', duvida: d1, js: '1' }));
    expect(comJs).toMatchObject({ erro: null, texto: '', enviada: true });
    expect((comJs as { irPara?: string }).irPara).toMatch(new RegExp(`^/painel/mensagens/${ana.p}\\?ok=respondida&r=[0-9a-f]{8}$`));
    // rodada da T9 (interface I2): com JS, a action não refaz a página da dúvida (que mostraria "já foi tratada" por um
    // instante); o campo vai a `irPara` e refaz a árvore (router.replace + router.refresh)
    expect(cache.revalidatePath).not.toHaveBeenCalled();
    expect(await duvidaDe(T, d1)).toEqual({ resolucao: 'respondida', resolvida_por: T.nutriId });
    expect(await erro(enviarAction(ana.p, null, form({ texto: 'Resposta 2', duvida: d2 })))).toMatch(new RegExp(`^redirect /painel/mensagens/${ana.p}\\?ok=respondida&r=[0-9a-f]{8}$`));
    expect(await duvidaDe(T, d2)).toEqual({ resolucao: 'respondida', resolvida_por: T.nutriId });
  });

  it('US-447 "Dúvida tratada no meio": já marcada como vista → "Esta dúvida já foi tratada." com o texto de volta, nada enviado; dúvida que sumiu ou de outro paciente → "Esta dúvida não está mais disponível."; conversa pausada → o erro da conversa', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const bia = await pacienteDoChat(db, T, { nome: 'Bia Lima' });
    const vista = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada({ resolvidaEm: new Date(), resolvidaPor: T.nutriId, resolucao: 'vista' }));
    const deBia = await mensagemNoBanco(db, T.tenantId, bia.p, encaminhada());
    expect(await enviarAction(ana.p, null, form({ texto: 'Meu rascunho', duvida: vista, js: '1' }))).toMatchObject({ erro: D.jaTratada, texto: 'Meu rascunho', enviada: false });
    // sem JS, o texto de volta, sem o erro no campo (rodada da T9, M1): a página volta (nunca a página de erro do Next) com
    // o aviso na região viva, que não se repete junto ao campo
    expect(await enviarAction(ana.p, null, form({ texto: 'Meu rascunho', duvida: vista }))).toMatchObject({ erro: null, texto: 'Meu rascunho', enviada: false });
    expect(await enviarAction(ana.p, null, form({ texto: 'Para a Ana', duvida: deBia }))).toMatchObject({ erro: null, texto: 'Para a Ana', enviada: false });
    expect(await enviarAction(ana.p, null, form({ texto: 'Para a Ana', duvida: deBia, js: '1' }))).toMatchObject({ erro: D.indisponivel, texto: 'Para a Ana', enviada: false });
    expect(await duvidaDe(T, deBia)).toEqual({ resolucao: null, resolvida_por: null });
    const aberta = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada());
    await pausarConversa(T.ctx, ana.p, db);
    expect(await enviarAction(ana.p, null, form({ texto: 'Na pausa', duvida: aberta, js: '1' }))).toMatchObject({ erro: M.erros.conversaFechada, texto: 'Na pausa', enviada: false });
    expect((await naSessao(db, T.ctx, sql`select count(*)::int as n from chat_mensagens where patient_id in (${ana.p}, ${bia.p})`))[0].n).toBe(0);
  });

  it('o campo com a dúvida: o `duvida` escondido; sem JS, o "Enviar" vai à Server Action (sem anexo, nunca à rota do anexo); sem a dúvida, como antes', () => {
    const h = html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1', duvidaId: 'd1' }));
    expect(h).toContain('<input type="hidden" name="duvida" value="d1"/>');
    expect(h).not.toMatch(/formAction="\/api\/painel\/mensagens\/p1\/anexo"/i);
    expect(h).not.toContain('id="arquivo-mensagem"');
    const sem = html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1' }));
    expect(sem).not.toContain('name="duvida"');
    expect(sem).toContain('id="arquivo-mensagem"');
  });

  it('"Cancelar resposta" mantém o rascunho: o campo fica no mesmo lugar da árvore (sem `key` que dependa da dúvida) e, depois do envio da resposta, vai a ?ok=respondida sem dar o foco ao campo', () => {
    const pagina = readFileSync('src/app/painel/mensagens/[patientId]/page.tsx', 'utf8');
    const campo = /<CampoDaConversa\b[^>]*\/>/.exec(pagina)?.[0] ?? '';
    expect(campo).toContain('duvidaId=');
    expect(campo).not.toMatch(/\bkey=/);
    const fonte = readFileSync('src/app/painel/mensagens/[patientId]/campo.tsx', 'utf8');
    expect(fonte).toMatch(/irPara[\s\S]*router\.replace\(/);
  });
});

/**
 * Rodada da T9: as correções de interface (I1, I2, M1–M4) e a decisão da orquestradora sobre a revisão CFN (24/11; o selo
 * `risco`: a faixa com o protocolo, e a resposta que não tira a dúvida da fila — DP-18).
 */
describe('Rodada da T9 — a dúvida na conversa', () => {
  const D = M.duvida;
  const encaminhada = (o: Record<string, unknown> = {}) => ({ status: 'respondida', texto: 'Posso trocar o arroz?', encaminhadaEm: new Date(), ...o });
  const faixa = (h: string) => /<div[^>]*data-guia="conversa-duvida"[^>]*>[\s\S]*?<\/div>/.exec(h)?.[0] ?? null;
  const duvidaDe = async (T: TenantDeTeste, id: string) => (await naSessao(db, T.ctx, sql`select resolucao from ia_nutri_mensagens where id = ${id}`))[0];
  const campoFonte = () => readFileSync('src/app/painel/mensagens/[patientId]/campo.tsx', 'utf8');

  it('I1: "Cancelar resposta" (a dúvida sai do campo) com o foco no body → o foco vai ao campo, sem rolar', () => {
    expect(campoFonte()).toMatch(/duvidaAnterior\.current && !duvidaId && document\.activeElement === document\.body/);
    expect(campoFonte()).toMatch(/getElementById\('texto-mensagem'\)\?\.focus\(\{ preventScroll: true \}\)/);
  });

  it('I2: com JS, a resposta gravada leva a `irPara` e refaz a árvore no cliente (router.replace e depois router.refresh)', () => {
    expect(campoFonte()).toMatch(/router\.replace\(estado\.irPara, \{ scroll: false \}\);\s*router\.refresh\(\);/);
  });

  it('M2: no `?ok=respondida` (e no da dúvida com risco), a região recebe o foco depois de a tela ir até o fim — a resposta enviada fica à vista', () => {
    const situacao = readFileSync('src/app/painel/mensagens/[patientId]/situacao.tsx', 'utf8');
    expect(situacao).toMatch(/if \(rolarComAviso\) rolarAteOFim\(\);\s*regiao\.current\?\.focus\(\{ preventScroll: true \}\)/);
    const pagina = readFileSync('src/app/painel/mensagens/[patientId]/page.tsx', 'utf8');
    expect(pagina).toMatch(/rolarComAviso=\{sp\.ok === 'respondida' \|\| sp\.ok === 'respondida_risco'\}/);
  });

  it('M4: a dica (e o protocolo, com risco) descreve o campo (aria-describedby); sem a dúvida, não', () => {
    expect(/<textarea[^>]*>/.exec(html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1', duvidaId: 'd1' })))?.[0]).toMatch(/aria-describedby="dica-da-duvida"/);
    expect(/<textarea[^>]*>/.exec(html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1', duvidaId: 'd1', erroInicial: M.erros.semConteudo })))?.[0]).toMatch(/aria-describedby="dica-da-duvida erro-mensagem"/);
    expect(/<textarea[^>]*>/.exec(html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1', duvidaId: 'd1', riscoNaDuvida: true })))?.[0]).toMatch(/aria-describedby="risco-da-duvida dica-da-duvida"/);
    expect(/<textarea[^>]*>/.exec(html(createElement(CampoDaConversa, { enviar: enviarAction.bind(null, 'p1'), patientId: 'p1' })))?.[0]).not.toContain('aria-describedby');
  });

  it('revisão CFN (24/11): textos aprovados — a dica "entre aspas" e o rótulo "Resposta à dúvida de {data}, encaminhada pela IA Nutri"', () => {
    expect(D.dica).toBe('Para o prontuário, retome na resposta, entre aspas, o que o paciente perguntou.');
    expect(M.conversa.respostaADuvida('15/11/2026')).toBe('Resposta à dúvida de 15/11/2026, encaminhada pela IA Nutri');
  });

  it('revisão CFN: com o selo `risco`, a faixa mostra "Sinal de risco: siga o protocolo…" antes da dica, dentro da descrição do campo; sem o selo, não', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const comRisco = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada({ risco: 'transtorno_alimentar' }));
    const h = await conversa(ana.p, { duvida: comRisco });
    const f = faixa(h) ?? '';
    expect(f).toContain(D.risco);
    expect(f.indexOf(D.risco)).toBeLessThan(f.indexOf(D.dica));
    expect(/<p id="risco-da-duvida"[^>]*>([\s\S]*?)<\/p>/.exec(f)?.[1]).toBe(D.risco);
    expect(/<p id="dica-da-duvida"[^>]*>([\s\S]*?)<\/p>/.exec(f)?.[1]).toBe(D.dica);
    expect(/<textarea[^>]*>/.exec(h)?.[0]).toMatch(/aria-describedby="risco-da-duvida dica-da-duvida"/);
    const sem = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada());
    expect(await conversa(ana.p, { duvida: sem })).not.toContain(D.risco);
  });

  it('revisão CFN: a resposta à dúvida com risco vai a `?ok=respondida_risco` (com e sem JS), que nunca diz "A dúvida saiu da fila."; a dúvida continua aberta', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const d = await mensagemNoBanco(db, T.tenantId, ana.p, encaminhada({ risco: 'emergencia' }));
    const comJs = await enviarAction(ana.p, null, form({ texto: 'Vou te ligar agora.', duvida: d, js: '1' }));
    expect((comJs as { irPara?: string }).irPara).toMatch(new RegExp(`^/painel/mensagens/${ana.p}\\?ok=respondida_risco&r=[0-9a-f]{8}$`));
    expect(await erro(enviarAction(ana.p, null, form({ texto: 'Liguei e conversamos.', duvida: d })))).toMatch(new RegExp(`^redirect /painel/mensagens/${ana.p}\\?ok=respondida_risco&r=[0-9a-f]{8}$`));
    expect(await duvidaDe(T, d)).toEqual({ resolucao: null });
    const h = await conversa(ana.p, { ok: 'respondida_risco' });
    expect(regiao(h)?.[1]?.replaceAll('&quot;', '"')).toBe(D.respostaEnviadaComRisco);
    expect(D.respostaEnviadaComRisco).not.toContain('saiu da fila');
    expect(h).not.toContain(D.respostaEnviada);
  });
});

/**
 * E2E do PR 3 (CR-3, RNF-443): sem JS, quando a Server Action do "Enviar" devolve um estado (texto vazio, longo, dúvida já
 * tratada), o servidor refaz a página com esse estado. O `.bind` feito no render do componente cliente criava, a cada
 * render, uma referência com uma promessa `bound` nova; no SSR, o React confere a assinatura da action pela promessa,
 * suspende, refaz o render (outro `.bind`, outra promessa) e a resposta nunca saía. O `.bind` vai para o servidor (página).
 */
describe('E2E do PR 3 — sem JS, o erro do "Enviar" volta à página', () => {
  it('a action do campo chega pronta da página (bind no servidor), nunca com `.bind` no render do componente cliente', () => {
    const campo = readFileSync('src/app/painel/mensagens/[patientId]/campo.tsx', 'utf8');
    const pagina = readFileSync('src/app/painel/mensagens/[patientId]/page.tsx', 'utf8');
    expect(campo).not.toMatch(/\benviarAction\b/);
    expect(campo).not.toMatch(/Action\.bind\(/);
    expect(pagina).toMatch(/<CampoDaConversa[\s\S]*?enviar=\{enviarAction\.bind\(null, patientId\)\}/);
  });
});

describe('Foto no balão (CH-D85, spec 25 v0.5) — o painel', () => {
  const item = (h: string, id: string) => [...h.matchAll(/<li\b[^>]*data-mensagem="[^"]+"[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0]).find((li) => li.includes(id)) ?? '';
  const comFoto = async (estado: 'pronto' | 'processando' | 'falhou_com_original') => {
    const T = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const { anexoDoDono } = await import('../../../../../test/mensagens');
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const foto = await anexoDoDono(owner.pool, mkdtempSync(`${tmpdir()}/nd-painel-balao-`), T, ana, estado);
    return { h: await conversa(ana.p), foto, ana };
  };

  it('imagem pronta: botão com <img src="/api/painel/.../foto" loading="lazy"> e o nome acessível; sem URL assinada, sem "Abrir"', async () => {
    const { h, foto, ana } = await comFoto('pronto');
    const li = item(h, foto.id);
    expect(li).toMatch(/<button[^>]*type="button"[^>]*aria-haspopup="dialog"/);
    const img = /<img[^>]*>/.exec(li)?.[0] ?? '';
    expect(img).toContain(`src="/api/painel/mensagens/${ana.p}/anexos/${foto.id}/foto"`);
    expect(img).toContain('loading="lazy"');
    expect(img).toMatch(/alt="Ver foto enviada por [^"]+ em \d{2}\/\d{2} às \d{2}:\d{2}"/);
    expect(li).toContain('<dialog');
    expect(li).not.toContain(M.conversa.abrirAnexo);
    expect(h).not.toMatch(/\/api\/arquivos/);
    expect(h).not.toMatch(/[?&;](s|e)=/);
  });

  it('processando e falhou: os textos de hoje, sem <img>', async () => {
    const a = await comFoto('processando');
    expect(item(a.h, a.foto.id)).toContain(M.conversa.imagemProcessando);
    expect(item(a.h, a.foto.id)).not.toContain('<img');
    const b = await comFoto('falhou_com_original');
    expect(item(b.h, b.foto.id)).toContain(M.conversa.imagemFalhou);
    expect(item(b.h, b.foto.id)).not.toContain('<img');
  });

  it('guarda: nenhum next/image nos arquivos do chat do painel', () => {
    for (const f of ['lista-de-mensagens.tsx', 'campo.tsx', 'page.tsx']) expect(readFileSync(`src/app/painel/mensagens/[patientId]/${f}`, 'utf8'), f).not.toMatch(/next\/image/);
  });
});
