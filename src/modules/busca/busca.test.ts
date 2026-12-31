import { randomUUID } from 'node:crypto';
import { count } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { aprovadoComCodigo, carregarBiblioteca, esvaziarBiblioteca, planoFicticioA } from '../../../test/biblioteca';
import { novoConteudo } from '../../../test/conteudos';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { makeDb } from '../../../test/db';
import { geracaoNoBanco } from '../../../test/ia';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { Db } from '@/db/client';
import { closeDb } from '@/db/client';
import * as schema from '@/db/schema';
import { anamnesisTemplates, auditLog, examesModelosSolicitacao, mealPlans, metasModelos, patientCadastro, prescricaoItensSalvos, prescricaoModelos } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { sql } from 'drizzle-orm';
import { ROTULO_TIPO_CONTEUDO } from '@/modules/conteudo/constantes';
import { listarPacientes } from '@/modules/pacientes/pacientes';
import { aprovarModeloPlano } from '@/modules/plano-alimentar/modelos';
import { buscar, FONTES_DE_MODELOS, normalizarTermo, pacientesDaBusca } from './busca';
import { MSG_BUSCA } from './textos';

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

const email = () => `p-${randomUUID().slice(0, 8)}@ex.com`;
const paciente = (T: TenantDeTeste, nome: string, extra: Parameters<typeof novoPaciente>[2] = {}) => novoPaciente(app.db, T.ctx, { nome, email: email(), ...extra });

/** Mesmo molde do "achado 3" de `src/modules/agenda/inicio.test.ts`: conta as transações abertas no `db`. */
function contandoTransacoes(db: Db): { db: Db; n: () => number } {
  let n = 0;
  const contado = new Proxy(db, {
    get(alvo, chave, rec) {
      if (chave === 'transaction') return (...a: Parameters<Db['transaction']>) => (n++, alvo.transaction(...a));
      return Reflect.get(alvo, chave, rec);
    },
  });
  return { db: contado, n: () => n };
}

const linhasDeAuditoria = async (ctx: TenantContext) => (await withTenant(ctx, (tx) => tx.select({ n: count() }).from(auditLog), app.db))[0].n;

async function modeloDePlano(T: TenantDeTeste, titulo: string, iaGeracaoId?: string) {
  const ctx: TenantContext = iaGeracaoId ? { tenantId: T.tenantId, role: 'worker' } : T.ctx;
  const [m] = await withTenant(ctx, (tx) => tx.insert(mealPlans).values({ tenantId: T.tenantId, isTemplate: true, titulo, iaGeracaoId }).returning({ id: mealPlans.id }), app.db);
  return m.id;
}

async function modeloDeAnamnese(T: TenantDeTeste, nome: string, extra: Partial<typeof anamnesisTemplates.$inferInsert> = {}) {
  const ctx: TenantContext = extra.iaGeracaoId ? { tenantId: T.tenantId, role: 'worker' } : T.ctx;
  const [m] = await withTenant(ctx, (tx) => tx.insert(anamnesisTemplates).values({ tenantId: T.tenantId, nome, schema: { perguntas: [] }, ...extra }).returning({ id: anamnesisTemplates.id }), app.db);
  return m.id;
}

describe('normalizarTermo (RN-588)', () => {
  it('trim, um espaço entre palavras, 2 a 60 caracteres (menos = null; mais = cortado em 60)', () => {
    expect(normalizarTermo(null)).toBeNull();
    expect(normalizarTermo('')).toBeNull();
    expect(normalizarTermo('  a  ')).toBeNull();
    expect(normalizarTermo('  ana    souza ')).toBe('ana souza');
    expect(normalizarTermo('ab')).toBe('ab');
    expect(normalizarTermo('x'.repeat(61))).toBe('x'.repeat(60));
    // o corte em 60 não deixa espaço no fim
    expect(normalizarTermo(`${'x'.repeat(59)} yz`)).toBe('x'.repeat(59));
  });

  it('%, _ e \\ ficam como digitados (o escape é da consulta)', () => {
    expect(normalizarTermo('%_\\')).toBe('%_\\');
  });

  it('tira o NUL e os surrogates sem par (o Postgres recusa NUL em text com 22021); o par de verdade fica', () => {
    expect(normalizarTermo('an\0a')).toBe('ana');
    expect(normalizarTermo('\0a\0')).toBeNull();
    expect(normalizarTermo('ab\uD800cd')).toBe('abcd');
    expect(normalizarTermo('ab\uDC00cd')).toBe('abcd');
    expect(normalizarTermo('ab😀')).toBe('ab😀');
    // o corte em 60 conta caracteres, não metades de um emoji
    expect(normalizarTermo(`${'x'.repeat(59)}😀😀`)).toBe(`${'x'.repeat(59)}😀`);
  });
});

describe('buscar (RN-588 a RN-593, US-571, US-572)', () => {
  it('pacientes: arquivado com "Inativo", sem bloqueado, anonimizado ou de outro tenant; o mesmo conjunto de listarPacientes', async () => {
    const T = await novoTenant(app.db);
    const souza = await paciente(T, 'Ana Souza', { status: 'arquivado' });
    const ativa = await paciente(T, 'Ana Clara');
    await paciente(T, 'Ana Lima', { status: 'bloqueado', bloqueadoEm: new Date() });
    // defesa: na vida real o anonimizado está bloqueado e com o nome trocado; aqui, arquivado e com o nome, para provar o filtro
    const anonimizada = await paciente(T, 'Ana Anonimizada', { status: 'arquivado', anonimizadoEm: new Date() });
    const social = await paciente(T, 'Joaquim Reis');
    await withTenant(T.ctx, (tx) => tx.insert(patientCadastro).values({ tenantId: T.tenantId, patientId: social.id, nomeSocial: 'Ana Reis', cpf: null }), app.db);
    await paciente(T, 'Bruno Alves');
    const B = await novoTenant(app.db);
    await paciente(B, 'Ana de Outro Consultório');

    const r = await buscar(T.ctx, 'ana', { limite: 20 }, app.db);
    expect(r.pacientes).toEqual([
      { id: ativa.id, rotulo: 'Ana Clara', detalhe: '', href: `/painel/pacientes/${ativa.id}` },
      { id: social.id, rotulo: 'Ana Reis', detalhe: '', href: `/painel/pacientes/${social.id}` },
      { id: souza.id, rotulo: 'Ana Souza', detalhe: MSG_BUSCA.inativo, href: `/painel/pacientes/${souza.id}` },
    ]);
    const lista = await listarPacientes(T.ctx, { aba: 'todos', busca: 'ana' }, app.db);
    expect(new Set(r.pacientes.map((p) => p.id))).toEqual(new Set(lista.map((p) => p.id).filter((id) => id !== anonimizada.id)));
    // sem acento e sem diferença de maiúscula, pela mesma expressão
    expect((await buscar(T.ctx, 'ÁNA', { limite: 20 }, app.db)).pacientes.map((p) => p.id)).toEqual(r.pacientes.map((p) => p.id));
  });

  it('pacientes: "começa com" antes de "contém", depois o nome exibido e o id; o e-mail também acha, mas nunca aparece (RN-589)', async () => {
    const T = await novoTenant(app.db);
    const mariana = await paciente(T, 'Mariana Dias');
    const zeta = await paciente(T, 'Ana Zeta');
    const porEmail = await paciente(T, 'Carla Nunes', { email: `anapaula-${randomUUID().slice(0, 6)}@ex.com` });
    const r = await buscar(T.ctx, 'ana', { limite: 20 }, app.db);
    expect(r.pacientes.map((p) => p.id)).toEqual([zeta.id, porEmail.id, mariana.id]);
    for (const p of r.pacientes) expect(Object.keys(p).sort()).toEqual(['detalhe', 'href', 'id', 'rotulo']);
    expect(JSON.stringify(r)).not.toMatch(/@|ex\.com|1991|\(11\)/);
    const lista = await listarPacientes(T.ctx, { aba: 'todos', busca: 'ana' }, app.db);
    expect(new Set(r.pacientes.map((p) => p.id))).toEqual(new Set(lista.map((p) => p.id)));
  });

  it('%, _ e \\ são literais: "%%" e "__" não acham todo mundo', async () => {
    const T = await novoTenant(app.db);
    await paciente(T, 'Ana Souza');
    await novoConteudo(app.db, T, { titulo: 'Receita leve' });
    await modeloDePlano(T, 'Plano leve');
    for (const termo of ['%%', '__', '\\\\']) {
      const r = await buscar(T.ctx, termo, { limite: 20 }, app.db);
      expect([termo, r.pacientes, r.conteudos, r.modelos]).toEqual([termo, [], [], []]);
    }
    const p = await paciente(T, 'Joana 100% Silva');
    expect((await buscar(T.ctx, '100%', { limite: 20 }, app.db)).pacientes.map((x) => x.id)).toEqual([p.id]);
  });

  it('termo com NUL: a busca normaliza e acha; sem a normalização, o Postgres recusa com 22021 e o erro não leva o termo', async () => {
    const T = await novoTenant(app.db);
    const ana = await paciente(T, 'Ana Souza');
    expect((await buscar(T.ctx, 'Ana\0 Souza', { limite: 5 }, app.db)).pacientes.map((p) => p.id)).toEqual([ana.id]);
    const erro = await withTenant(T.ctx, (tx) => pacientesDaBusca(tx, 'Ana\0Souza', 5), app.db).then(
      () => null,
      (e: unknown) => e,
    );
    expect(erro).toMatchObject({ name: 'DbError', code: '22021' });
    expect(String((erro as Error).message)).not.toMatch(/Ana|Souza/);
    expect(JSON.stringify(erro)).not.toMatch(/Ana|Souza/);
  });

  it('conteúdos: todos os tipos e situações, com o tipo e "Rascunho"', async () => {
    const T = await novoTenant(app.db);
    const receita = await novoConteudo(app.db, T, { tipo: 'receita', titulo: 'Bolo de banana', status: 'rascunho' });
    const video = await novoConteudo(app.db, T, { tipo: 'video', titulo: 'Banana no café', videoProvider: 'youtube', videoId: 'dQw4w9WgXcQ' });
    await novoConteudo(app.db, T, { titulo: 'Como ler rótulos' });
    const r = await buscar(T.ctx, 'banana', { limite: 5 }, app.db);
    expect(r.conteudos).toEqual([
      { id: video.id, rotulo: 'Banana no café', detalhe: 'Vídeo', href: `/painel/conteudos/${video.id}` },
      { id: receita.id, rotulo: 'Bolo de banana', detalhe: 'Receita · Rascunho', href: `/painel/conteudos/${receita.id}` },
    ]);
    expect(MSG_BUSCA.tipos).toEqual(ROTULO_TIPO_CONTEUDO);
  });

  it('modelos: só os de modelo (patient_id is null), anamnese sem arquivado; a sugestão da IA aparece com a marca até ser aprovada (SP-D69)', async () => {
    const T = await novoTenant(app.db);
    const p = await paciente(T, 'Bruno Alves');
    await withTenant(T.ctx, (tx) => tx.insert(mealPlans).values({ tenantId: T.tenantId, patientId: p.id, titulo: 'Plano da Ana' }), app.db);
    const modelo = await modeloDePlano(T, 'Ana: modelo base');
    const g = await geracaoNoBanco(app.db, T.ctx, { status: 'pronta' });
    const sugerido = await modeloDePlano(T, 'Diabetes da Ana', g);
    const anamnese = await modeloDeAnamnese(T, 'Anamnese da Ana');
    await modeloDeAnamnese(T, 'Anamnese antiga da Ana', { arquivadoEm: new Date() });
    const questionario = await modeloDeAnamnese(T, 'Questionário da Ana', { finalidade: 'questionario' }); // Plano 27: não é de anamnese; T10d: fonte própria
    const g2 = await geracaoNoBanco(app.db, T.ctx, { status: 'pronta' });
    const anamneseSugerida = await modeloDeAnamnese(T, 'Gestante da Ana', { iaGeracaoId: g2 });

    const r = await buscar(T.ctx, 'ana', { limite: 20 }, app.db);
    expect(r.modelos).toEqual([
      { id: modelo, rotulo: 'Ana: modelo base', detalhe: MSG_BUSCA.modeloDePlano, href: `/painel/planos/modelos/${modelo}` },
      { id: anamnese, rotulo: 'Anamnese da Ana', detalhe: MSG_BUSCA.modeloDeAnamnese, href: `/painel/anamnese/modelos/${anamnese}` },
      { id: sugerido, rotulo: 'Diabetes da Ana', detalhe: 'Modelo de plano · Sugestão da IA — revise', href: `/painel/planos/modelos/${sugerido}` },
      { id: anamneseSugerida, rotulo: 'Gestante da Ana', detalhe: 'Modelo de anamnese · Sugestão da IA — revise', href: `/painel/anamnese/modelos/${anamneseSugerida}` },
      { id: questionario, rotulo: 'Questionário da Ana', detalhe: MSG_BUSCA.questionario, href: `/painel/questionarios/${questionario}` }, // T10d: só no grupo dele, nunca como anamnese
    ]);
    expect(JSON.stringify(r)).not.toContain('Plano da Ana');

    await aprovarModeloPlano(T.ctx, sugerido, { db: app.db });
    expect((await buscar(T.ctx, 'diabetes', { limite: 5 }, app.db)).modelos).toEqual([
      { id: sugerido, rotulo: 'Diabetes da Ana', detalhe: MSG_BUSCA.modeloDePlano, href: `/painel/planos/modelos/${sugerido}` },
    ]);
    expect(FONTES_DE_MODELOS.map((f) => [f.tipo, f.rotulo])).toEqual([
      ['plano', MSG_BUSCA.modeloDePlano],
      ['anamnese', MSG_BUSCA.modeloDeAnamnese],
      ['solicitacao-exames', MSG_BUSCA.modeloDeSolicitacao],
      ['prescricao', MSG_BUSCA.modeloDePrescricao],
      ['item-prescricao', MSG_BUSCA.itemDePrescricao],
      ['questionario', MSG_BUSCA.questionario],
      ['metas', MSG_BUSCA.modeloDeMetas],
    ]);
  });

  it('T10d: modelos de solicitação de exames, de prescrição, itens salvos, questionários e metas (Planos 22 e 27) — só os do consultório, sem arquivado, sem linha de paciente e sem audit_log', async () => {
    const T = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const nome = 'Zeta';
    const ids = await withTenant(
      T.ctx,
      async (tx) => {
        const [ex] = await tx.insert(examesModelosSolicitacao).values({ tenantId: T.tenantId, nome: `${nome} exames`, exames: [{ nome: 'Hemograma' }] as never }).returning({ id: examesModelosSolicitacao.id });
        const [pm] = await tx.insert(prescricaoModelos).values({ tenantId: T.tenantId, nome: `${nome} receita`, itens: [{ tipo: 'suplemento', nome: 'Ômega 3' }] as never }).returning({ id: prescricaoModelos.id });
        const [pi] = await tx.insert(prescricaoItensSalvos).values({ tenantId: T.tenantId, nome: `${nome} item`, tipo: 'suplemento', item: { tipo: 'suplemento', nome: 'Vitamina D' } as never }).returning({ id: prescricaoItensSalvos.id });
        const [me] = await tx.insert(metasModelos).values({ tenantId: T.tenantId, titulo: `${nome} meta`, categoria: 'habitos' }).returning({ id: metasModelos.id });
        await tx.insert(metasModelos).values({ tenantId: T.tenantId, titulo: `${nome} meta antiga`, categoria: 'habitos', arquivadoEm: new Date() });
        return { ex: ex.id, pm: pm.id, pi: pi.id, me: me.id };
      },
      app.db,
    );
    const q = await modeloDeAnamnese(T, `${nome} questionário`, { finalidade: 'questionario' });
    await modeloDeAnamnese(T, `${nome} questionário arquivado`, { finalidade: 'questionario', arquivadoEm: new Date() });
    await modeloDeAnamnese(T, `${nome} anamnese`);
    await withTenant(B.ctx, (tx) => tx.insert(metasModelos).values({ tenantId: B.tenantId, titulo: `${nome} de outro consultório`, categoria: 'habitos' }), app.db);
    const antes = await linhasDeAuditoria(T.ctx);
    const r = await buscar(T.ctx, nome.toLowerCase(), { limite: 20 }, app.db);
    expect(r.modelos.map((m) => [m.rotulo, m.detalhe, m.href]).sort()).toEqual(
      [
        [`${nome} anamnese`, MSG_BUSCA.modeloDeAnamnese, expect.stringMatching(/^\/painel\/anamnese\/modelos\//)],
        [`${nome} exames`, MSG_BUSCA.modeloDeSolicitacao, `/painel/exames/modelos/${ids.ex}`],
        [`${nome} item`, MSG_BUSCA.itemDePrescricao, `/painel/prescricao/itens/${ids.pi}`],
        [`${nome} meta`, MSG_BUSCA.modeloDeMetas, `/painel/metas/${ids.me}`],
        [`${nome} questionário`, MSG_BUSCA.questionario, `/painel/questionarios/${q}`],
        [`${nome} receita`, MSG_BUSCA.modeloDePrescricao, `/painel/prescricao/modelos/${ids.pm}`],
      ].sort(),
    );
    // o questionário só no grupo dele, nunca como anamnese; o conteúdo do modelo (itens, exames) nunca vai à resposta
    expect(r.modelos.filter((m) => m.href.startsWith('/painel/anamnese/')).map((m) => m.rotulo)).toEqual([`${nome} anamnese`]);
    expect(JSON.stringify(r)).not.toMatch(/Hemograma|Ômega|Vitamina|antiga|arquivado|outro consult/);
    expect(await linhasDeAuditoria(T.ctx)).toBe(antes);
  });

  it('telas pelo catálogo, com as condições lidas do consultório na mesma transação', async () => {
    const T = await novoTenant(app.db);
    const r = await buscar(T.ctx, 'logo', { limite: 5 }, app.db);
    expect(r.telas[0]).toEqual({ rotulo: 'Perfil e marca', detalhe: 'Configurações › Perfil e marca', href: '/painel/configuracoes/perfil' });
    // exames e IA Nutri desligados: as telas condicionais ficam de fora
    expect((await buscar(T.ctx, 'exames recebidos', { limite: 20 }, app.db)).telas.map((t) => t.href)).not.toContain('/painel/exames-recebidos');
  });

  it('uma transação por pesquisa; termo curto não abre nenhuma; nenhuma linha no audit_log (RN-592, CS-565)', async () => {
    const T = await novoTenant(app.db);
    await paciente(T, 'Ana Souza');
    await novoConteudo(app.db, T, { titulo: 'Ana e o café' });
    await modeloDePlano(T, 'Ana base');
    const antes = await linhasDeAuditoria(T.ctx);
    const c = contandoTransacoes(app.db);
    const r = await buscar(T.ctx, 'ana', { limite: 5 }, c.db);
    expect(c.n()).toBe(1);
    expect([r.pacientes.length, r.conteudos.length, r.modelos.length]).toEqual([1, 1, 1]);
    expect(await buscar(T.ctx, 'a', { limite: 5 }, c.db)).toEqual({ pacientes: [], telas: [], conteudos: [], modelos: [] });
    expect(c.n()).toBe(1);
    expect(await linhasDeAuditoria(T.ctx)).toBe(antes);
  });

  it('limites 5 e 20 por grupo', async () => {
    const T = await novoTenant(app.db);
    for (let i = 0; i < 22; i++) {
      await paciente(T, `Bea ${String(i).padStart(2, '0')}`);
      await novoConteudo(app.db, T, { titulo: `Bea receita ${i}` });
      await modeloDePlano(T, `Bea modelo ${i}`);
    }
    const cinco = await buscar(T.ctx, 'bea', { limite: 5 }, app.db);
    expect([cinco.pacientes.length, cinco.conteudos.length, cinco.modelos.length]).toEqual([5, 5, 5]);
    expect(cinco.pacientes.map((p) => p.rotulo)).toEqual(['Bea 00', 'Bea 01', 'Bea 02', 'Bea 03', 'Bea 04']);
    const vinte = await buscar(T.ctx, 'bea', { limite: 20 }, app.db);
    expect([vinte.pacientes.length, vinte.conteudos.length, vinte.modelos.length]).toEqual([20, 20, 20]);
    expect((await buscar(T.ctx, 'a', { limite: 20 }, app.db)).telas).toEqual([]);
  });

  it('sessão que não é da equipe (paciente, worker, publico): Error antes de abrir a transação', async () => {
    const T = await novoTenant(app.db);
    const p = await paciente(T, 'Ana Souza');
    const c = contandoTransacoes(app.db);
    for (const ctx of [
      { tenantId: T.tenantId, role: 'paciente', patientId: p.id, actorUserId: randomUUID() },
      { tenantId: T.tenantId, role: 'worker' },
      { tenantId: T.tenantId, role: 'publico' },
    ] as TenantContext[]) {
      await expect(buscar(ctx, 'ana', { limite: 5 }, c.db)).rejects.toThrow('busca: só a sessão da equipe');
    }
    expect(c.n()).toBe(0);
  });

  it('o arquivo do módulo não usa auditRead nem recordAudit', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['src/modules/busca/busca.ts', 'src/modules/busca/telas.ts', 'src/modules/busca/textos.ts']) {
      // fora dos comentários (o comentário do módulo explica por que não chama)
      const codigo = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(codigo, f).not.toMatch(/auditRead|recordAudit|plataforma\/audit/);
    }
  });
});


/**
 * Plano 28, T10b (RN-596, CS-566, US-573): a busca da sessão `recepcao`, no banco de verdade — só "Pacientes" (pela RLS dela:
 * sem bloqueado nem anonimizado, link do cadastro) e "Telas" (as dela); conteúdos e modelos nem são consultados.
 */
describe('buscar na sessão da recepção (RN-596, CS-566, US-573)', () => {
  const owner = makeDb(inject('ownerDatabaseUrl'));
  afterAll(() => owner.pool.end());

  async function comRecepcao() {
    const T = await novoTenant(app.db);
    const recId = randomUUID();
    await owner.pool.query(`insert into "user" (id, name, email, app_role, tenant_id) values ($1, 'Carla Lima', $2, 'recepcao', $3)`, [recId, `rec-${recId.slice(0, 8)}@teste.dev`, T.tenantId]);
    await withTenant(T.ctx, (tx) => tx.execute(sql`insert into equipe_membros (tenant_id, user_id, papel, convidada_por) values (${T.tenantId}, ${recId}, 'recepcao', ${T.nutriId})`), app.db);
    const rec: TenantContext = { tenantId: T.tenantId, role: 'recepcao', actorUserId: recId, ip: '203.0.113.36' };
    return { T, rec };
  }

  it('só os grupos "Pacientes" e "Telas": o paciente leva ao cadastro, sem bloqueado nem anonimizado; conteúdos e modelos vazios mesmo com o título casando', async () => {
    const { T, rec } = await comRecepcao();
    const ativa = await paciente(T, 'Ana Clara');
    const arquivada = await paciente(T, 'Ana Souza', { status: 'arquivado' });
    await paciente(T, 'Ana Lima', { status: 'bloqueado', bloqueadoEm: new Date() });
    await paciente(T, 'Ana Anonimizada', { status: 'arquivado', anonimizadoEm: new Date() });
    await novoConteudo(app.db, T, { titulo: 'Ana e o café' });
    await modeloDePlano(T, 'Ana base');
    await modeloDeAnamnese(T, 'Ana anamnese');
    const r = await buscar(rec, 'ana', { limite: 20 }, app.db);
    expect(r.pacientes).toEqual([
      { id: ativa.id, rotulo: 'Ana Clara', detalhe: '', href: `/painel/cadastro/${ativa.id}` },
      { id: arquivada.id, rotulo: 'Ana Souza', detalhe: MSG_BUSCA.inativo, href: `/painel/cadastro/${arquivada.id}` },
    ]);
    expect(r.conteudos).toEqual([]);
    expect(r.modelos).toEqual([]);
    // o mesmo conjunto da lista de pacientes dela
    const lista = await listarPacientes(rec, { aba: 'todos', busca: 'ana' }, app.db);
    expect(new Set(r.pacientes.map((p) => p.id))).toEqual(new Set(lista.map((p) => p.id)));
  });

  it('telas: só as da recepção; "Site profissional", "Conteúdos", "Configurações" e as de modelos não aparecem; o Financeiro só com a permissão', async () => {
    const { rec } = await comRecepcao();
    const hrefs = async (q: string, financeiro?: boolean) => (await buscar(rec, q, { limite: 20, financeiro }, app.db)).telas.map((t) => t.href);
    expect(await hrefs('agenda')).toEqual(expect.arrayContaining(['/painel/agenda', '/painel/agenda/nova']));
    expect(await hrefs('novo paciente')).toContain('/painel/pacientes/novo');
    expect(await hrefs('manual')).toContain('/painel/ajuda');
    for (const q of ['site', 'conteúdos', 'configurações', 'modelos', 'alimentos', 'whatsapp', 'tarefas', 'mensagens', 'exames', 'opiniões', 'locais', 'prescrição']) {
      expect(await hrefs(q), q).toEqual([]);
    }
    // Financeiro: só com a permissão (sem o campo, falha fechada)
    expect(await hrefs('financeiro')).toEqual([]);
    expect(await hrefs('financeiro', false)).toEqual([]);
    expect(await hrefs('caixa', true)).toContain('/painel/financeiro');
    expect(await hrefs('lançamentos', true)).toContain('/painel/financeiro/lancamentos');
    expect(await hrefs('financeiro', true)).not.toContain('/painel/financeiro/configuracoes'); // as configurações são da nutricionista
  });

  it('uma transação; nenhuma consulta a contents, meal_plans, anamnesis_templates nem tenants; nenhuma linha no audit_log', async () => {
    const { T, rec } = await comRecepcao();
    await paciente(T, 'Ana Souza');
    const consultas: string[] = [];
    const instrumentado = drizzle({ client: app.pool, schema, logger: { logQuery: (q) => void consultas.push(q) } });
    const c = contandoTransacoes(instrumentado as unknown as Db);
    const antes = await linhasDeAuditoria(T.ctx);
    const r = await buscar(rec, 'ana', { limite: 5 }, c.db);
    expect(r.pacientes).toHaveLength(1);
    expect(c.n()).toBe(1);
    expect(consultas.length).toBeGreaterThan(0);
    const sqlDito = consultas.join('\n');
    expect(sqlDito).toMatch(/from "patients"/);
    expect(sqlDito).not.toMatch(/"contents"|"meal_plans"|"anamnesis_templates"|"tenants"|"audit_log"|"recipes"/);
    expect(await linhasDeAuditoria(T.ctx)).toBe(antes);
    expect(await buscar(rec, 'a', { limite: 5 }, c.db)).toEqual({ pacientes: [], telas: [], conteudos: [], modelos: [] });
    expect(c.n()).toBe(1);
  });

  it('paciente de outro consultório nunca aparece', async () => {
    const { rec } = await comRecepcao();
    const B = await novoTenant(app.db);
    await paciente(B, 'Ana de Outro Consultório');
    expect((await buscar(rec, 'ana', { limite: 20 }, app.db)).pacientes).toEqual([]);
  });
});

// Banco próprio (clone): a condição olha a biblioteca inteira da plataforma.
describe('telas: a Biblioteca NutriDeby só com plano no ar', () => {
  const owner = bancoProprioParaDdl();

  it('sem plano não aparece; com plano aparece; retirado, some de novo', async () => {
    await esvaziarBiblioteca(owner.pool);
    const proprio = makeDb(owner.appUrl);
    try {
      const T = await novoTenant(proprio.db);
      const achada = async () => (await buscar(T.ctx, 'planos prontos', { limite: 20 }, proprio.db)).telas.map((t) => t.href).includes('/painel/planos/biblioteca');
      expect(await achada()).toBe(false);
      await carregarBiblioteca(owner.pool, [aprovadoComCodigo(planoFicticioA(), 'na-busca')]);
      expect(await achada()).toBe(true);
      await owner.pool.query('update biblioteca_planos set retirado_em = now()');
      expect(await achada()).toBe(false);
    } finally {
      await proprio.pool.end();
    }
  });
});
