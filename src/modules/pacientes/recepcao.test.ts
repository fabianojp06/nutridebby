import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { auditLog, invites, notifications, patientCadastro, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { PacienteNaoEncontradoError } from './base';
import { cadastroDoPaciente, CpfRepetidoError, gravarCadastro } from './cadastro';
import { atualizarPaciente, buscarPacienteDaRecepcao, criarPaciente, listarPacientes, PacienteError } from './pacientes';
import { MSG_RECEPCAO } from '@/modules/plataforma/equipe-textos';

/**
 * Plano 26 (T9, RN-508, RN-515, RNF-484 h, RE-D37, RE-D38, RE-D40, RE-D65): pacientes e cadastro na sessão da recepção, no
 * banco de verdade — sem convite, sem o e-mail, sem observação nem identidade de gênero, com as chaves das projeções dela.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(() => Promise.all([app.pool.end(), owner.pool.end()]));
const now = new Date('2026-11-17T15:00:00Z');
const deps = { db: app.db, now, appUrl: 'http://localhost:3104' };

let T: TenantDeTeste;
let rec: TenantContext & { role: 'recepcao' };
const s = () => randomUUID().slice(0, 8);
const ana = (extra: Record<string, unknown> = {}) => ({ nome: 'Ana Souza', dataNascimento: '1991-03-10', sexo: 'F', email: `ana-${s()}@ex.com`, telefone: '(11) 91234-5678', whatsappAutorizado: false, ...extra });
const bloquear = (id: string) =>
  owner.pool.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = $1`, [id]);
const lido = <R>(fn: (tx: Parameters<Parameters<typeof withTenant>[1]>[0]) => Promise<R>) => withTenant(T.ctx, fn, app.db);

beforeAll(async () => {
  T = await novoTenant(app.db);
  const recId = randomUUID();
  await owner.pool.query(`insert into "user" (id, name, email, app_role, tenant_id) values ($1, 'Carla Lima', $2, 'recepcao', $3)`, [recId, `rec-${recId.slice(0, 8)}@teste.dev`, T.tenantId]);
  await withTenant(T.ctx, (tx) => tx.execute(sql`insert into equipe_membros (tenant_id, user_id, papel, convidada_por) values (${T.tenantId}, ${recId}, 'recepcao', ${T.nutriId})`), app.db);
  rec = { tenantId: T.tenantId, role: 'recepcao', actorUserId: recId, ip: '203.0.113.36' };
});

const PROIBIDAS = [/observacao/i, /identidade/i, /pesoOculto/i, /^ia[A-Z_]/, /^ia_/, /lembretes/i, /whatsapp/i, /bloqueadoEm/, /anonimiza/];
const semChavesProibidas = (o: object) => Object.keys(o).filter((k) => PROIBIDAS.some((p) => p.test(k)));

describe('criarPaciente na sessão da recepção (RN-508, RE-D37)', () => {
  it('grava o paciente sem convite, sem aviso e sem opt-in de WhatsApp; devolve só as colunas dela; o audit_log leva o ator dela', async () => {
    const p = await criarPaciente(rec, T.tenant, ana({ whatsappAutorizado: true, enviarConviteWhatsapp: true, cpf: '529.982.247-25', ocupacao: 'Professora' }), deps);
    expect(semChavesProibidas(p)).toEqual([]);
    expect(Object.keys(p).sort()).toEqual(['createdAt', 'dataNascimento', 'email', 'id', 'nome', 'origem', 'sexo', 'status', 'telefoneE164', 'tenantId', 'updatedAt', 'userId']);
    const { gravado, convites, avisos, trilha } = await lido(async (tx) => ({
      gravado: (await tx.select().from(patients).where(eq(patients.id, p.id)))[0],
      convites: await tx.select().from(invites).where(eq(invites.patientId, p.id)),
      avisos: await tx.select().from(notifications).where(eq(notifications.patientId, p.id)),
      trilha: await tx.select().from(auditLog).where(and(eq(auditLog.entidade, 'patients'), eq(auditLog.entidadeId, p.id))),
    }));
    expect(gravado.whatsappOptinEm).toBeNull(); // sem opt-in: o paciente autoriza o WhatsApp pela nutricionista
    expect(convites).toEqual([]);
    expect(avisos).toEqual([]);
    expect(trilha.map((l) => [l.acao, l.actorUserId])).toContainEqual(['criar', rec.actorUserId]);
  });

  it('descarta a observação e a identidade de gênero de um POST feito à mão (nada gravado, sem 42501)', async () => {
    const p = await criarPaciente(rec, T.tenant, ana({ observacao: 'reservada', identidadeGenero: 'mulher', ocupacao: 'Professora' }), deps);
    const [c] = await lido((tx) => tx.select().from(patientCadastro).where(eq(patientCadastro.patientId, p.id)));
    expect(c.ocupacao).toBe('Professora');
    expect(c.observacao).toBeNull();
    expect(c.identidadeGenero).toBeNull();
  });

  it('e-mail repetido: a mensagem de sempre', async () => {
    const email = `dup-${s()}@ex.com`;
    await criarPaciente(rec, T.tenant, ana({ email }), deps);
    await expect(criarPaciente(rec, T.tenant, ana({ email }), deps)).rejects.toSatisfy((e) => e instanceof PacienteError && !!e.erros.email);
  });

  it('CPF de paciente bloqueado: a mesma mensagem de um visível, sem id nem link (RE-D65, RE-D71); o outro visível também sem id', async () => {
    const visivel = await criarPaciente(rec, T.tenant, ana({ cpf: '111.444.777-35' }), deps);
    const escondido = await criarPaciente(rec, T.tenant, ana({ cpf: '390.533.447-05' }), deps);
    await bloquear(escondido.id);
    const erro = async (cpf: string) => {
      try {
        await criarPaciente(rec, T.tenant, ana({ cpf }), deps);
      } catch (e) {
        return e as PacienteError;
      }
      throw new Error('esperava recusa');
    };
    const a = await erro('111.444.777-35');
    const b = await erro('390.533.447-05');
    expect(a).toBeInstanceOf(CpfRepetidoError);
    expect(b).toBeInstanceOf(CpfRepetidoError);
    expect(b.erros).toEqual(a.erros);
    expect((a as CpfRepetidoError).outroId).toBeNull(); // na sessão dela nunca há id (sem o link para o outro cadastro)
    expect((b as CpfRepetidoError).outroId).toBeNull();
    expect(visivel.id).not.toBe(escondido.id);
  });
});

describe('atualizarPaciente na sessão da recepção (RN-508)', () => {
  it('muda nome, telefone e cadastro; o e-mail igual passa (também em outra caixa); WhatsApp, e-mail e IA ficam como estão; o opt-in de origem nutri não dá 42501', async () => {
    const p = await novoPaciente(app.db, T.ctx, { email: `Lia-${s()}@Ex.com`, whatsappOptinEm: now, whatsappOptinOrigem: 'nutri' });
    const r = await atualizarPaciente(rec, T.tenant, p.id, ana({ nome: 'Lia Nova', email: p.email.toLowerCase(), telefone: '(21) 98888-7777', ocupacao: 'Médica' }), deps);
    expect(semChavesProibidas(r)).toEqual([]);
    expect(r.nome).toBe('Lia Nova');
    const [g] = await lido((tx) => tx.select().from(patients).where(eq(patients.id, p.id)));
    expect(g.email).toBe(p.email);
    expect(g.telefoneE164).toBe('+5521988887777');
    expect(g.whatsappOptinEm).not.toBeNull();
    expect(g.whatsappOptinOrigem).toBe('nutri');
  });

  it('e-mail diferente → "Para corrigir o e-mail, peça à nutricionista." e nada gravado (nem o nome)', async () => {
    const p = await novoPaciente(app.db, T.ctx, { nome: 'Original' });
    await expect(atualizarPaciente(rec, T.tenant, p.id, ana({ nome: 'Trocado', email: `outro-${s()}@ex.com` }), deps)).rejects.toSatisfy(
      (e) => e instanceof PacienteError && e.erros.email === MSG_RECEPCAO.emailSoNutri,
    );
    const [g] = await lido((tx) => tx.select().from(patients).where(eq(patients.id, p.id)));
    expect(g.nome).toBe('Original');
  });

  it('não reenvia convite quando o paciente sem conta tem o e-mail corrigido (o e-mail nem muda)', async () => {
    const p = await novoPaciente(app.db, T.ctx);
    await atualizarPaciente(rec, T.tenant, p.id, ana({ email: p.email }), deps);
    expect(await lido((tx) => tx.select().from(invites).where(eq(invites.patientId, p.id)))).toEqual([]);
  });

  it('paciente bloqueado: "não encontrado" (nunca "bloqueado", RE-D40); id malformado também', async () => {
    const p = await novoPaciente(app.db, T.ctx);
    await bloquear(p.id);
    await expect(atualizarPaciente(rec, T.tenant, p.id, ana({ email: p.email }), deps)).rejects.toBeInstanceOf(PacienteNaoEncontradoError);
    await expect(atualizarPaciente(rec, T.tenant, 'nao-e-uuid', ana(), deps)).rejects.toBeInstanceOf(PacienteNaoEncontradoError);
  });
});

describe('leituras da recepção (RN-515, RNF-484 h)', () => {
  it('cadastroDoPaciente: sem observacao nem identidadeGenero (as chaves), e uma linha "ler" em "Cadastro do paciente" com o ator dela', async () => {
    const p = await novoPaciente(app.db, T.ctx);
    await withTenant(T.ctx, (tx) => gravarCadastro(tx, { tenantId: T.tenantId, patientId: p.id, valor: { ocupacao: 'Professora', observacao: 'reservada', identidadeGenero: 'mulher', cpf: '12345678909' }, now }), app.db);
    const c = await cadastroDoPaciente(rec, p.id, { db: app.db });
    expect(c).not.toBeNull();
    expect(c!.ocupacao).toBe('Professora');
    expect(Object.keys(c!)).not.toContain('observacao');
    expect(Object.keys(c!)).not.toContain('identidadeGenero');
    expect(JSON.stringify(c)).not.toContain('reservada');
    const trilha = await lido((tx) => tx.select().from(auditLog).where(and(eq(auditLog.entidade, 'patients'), eq(auditLog.patientId, p.id), eq(auditLog.acao, 'ler'))));
    expect(trilha.map((l) => l.actorUserId)).toEqual([rec.actorUserId]);
    // a nutricionista continua lendo tudo
    const dela = await cadastroDoPaciente(T.ctx, p.id, { db: app.db });
    expect(dela?.observacao).toBe('reservada');
  });

  it('buscarPacienteDaRecepcao: as colunas do cabeçalho com o nome social; bloqueado, de outro consultório ou malformado → null', async () => {
    const p = await novoPaciente(app.db, T.ctx);
    await withTenant(T.ctx, (tx) => gravarCadastro(tx, { tenantId: T.tenantId, patientId: p.id, valor: { nomeSocial: 'Léo Social' }, now }), app.db);
    const r = await buscarPacienteDaRecepcao(rec, p.id, app.db);
    expect(r?.nomeSocial).toBe('Léo Social');
    expect(Object.keys(r!).sort()).toEqual(['dataNascimento', 'email', 'id', 'nome', 'nomeSocial', 'sexo', 'status', 'telefoneE164', 'userId']);
    const b = await novoPaciente(app.db, T.ctx);
    await bloquear(b.id);
    expect(await buscarPacienteDaRecepcao(rec, b.id, app.db)).toBeNull();
    expect(await buscarPacienteDaRecepcao(rec, randomUUID(), app.db)).toBeNull();
    expect(await buscarPacienteDaRecepcao(rec, 'xx', app.db)).toBeNull();
  });

  it('listarPacientes: sem bloqueados, com "?situacao=bloqueados" caindo nos ativos, sem filtro de etiqueta e sem a chave de convite; as chaves da lista', async () => {
    const vis = await novoPaciente(app.db, T.ctx, { nome: 'Zeca Visível' });
    const bl = await novoPaciente(app.db, T.ctx, { nome: 'Zeca Bloqueado' });
    await bloquear(bl.id);
    const todos = await listarPacientes(rec, { aba: 'ativos', busca: 'Zeca' }, app.db);
    expect(todos.map((x) => x.id)).toEqual([vis.id]);
    const pedidoBloqueados = await listarPacientes(rec, { aba: 'bloqueados', busca: 'Zeca' }, app.db);
    expect(pedidoBloqueados.map((x) => x.id)).toEqual([vis.id]); // a aba dela cai nos ativos; nunca devolve o bloqueado
    expect((await listarPacientes(rec, { aba: 'ativos', busca: 'Zeca', etiquetaId: randomUUID() }, app.db)).map((x) => x.id)).toEqual([vis.id]); // etiqueta ignorada
    expect(semChavesProibidas(todos[0])).toEqual([]);
    expect(Object.keys(todos[0]).sort()).toEqual(['createdAt', 'dataNascimento', 'email', 'id', 'nome', 'nomeSocial', 'origem', 'status', 'userId']);
    // a nutricionista continua vendo o bloqueado na aba dela
    expect((await listarPacientes(T.ctx, { aba: 'bloqueados', busca: 'Zeca' }, app.db)).map((x) => x.id)).toEqual([bl.id]);
  });
});

describe('guarda de fonte (RNF-484 h): nenhum select() nem .returning() sem colunas nos caminhos da recepção', () => {
  // `.select()`/`.returning()` vazios, nas tabelas que a recepção alcança, só nos ramos da nutricionista (marcados) ou fora de `patients`
  const ARQUIVOS = ['src/modules/pacientes/pacientes.ts', 'src/modules/pacientes/cadastro.ts', 'src/modules/pacientes/base.ts'];
  it('cada ocorrência está num ramo marcado "// nutri" ou na função da nutricionista', () => {
    const achados: string[] = [];
    for (const f of ARQUIVOS) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((linha, i) => {
          if (/\.select\(\)|\.returning\(\)/.test(linha) && !/\/\/ nutri\b/.test(linha)) achados.push(`${f}:${i + 1}: ${linha.trim()}`);
        });
    }
    expect(achados).toEqual([]);
  });
});

describe('confirmação do e-mail antes de cada envio de link da nutricionista (RE-D37, RE-D60)', () => {
  it('os dois textos da spec §6.2', async () => {
    const { MSG_ENVIO_DE_LINK } = await import('./envio-de-link');
    expect(MSG_ENVIO_DE_LINK.convite('ana@ex.com')).toBe('O convite vai para ana@ex.com. Confira o e-mail antes de enviar.');
    expect(MSG_ENVIO_DE_LINK.link('ana@ex.com')).toBe('O link vai para ana@ex.com. Confira o e-mail antes de enviar.');
  });
  it('as telas da nutricionista usam a mensagem: convite (Perfil), reenviar link (Entrega), pedido de autorização (IA) e assinatura por link', () => {
    const usa = (f: string, trecho: RegExp) => expect(readFileSync(f, 'utf8'), f).toMatch(trecho);
    usa('src/app/painel/pacientes/[id]/perfil/page.tsx', /MSG_ENVIO_DE_LINK\.convite\(paciente\.email\)/);
    usa('src/app/painel/pacientes/[id]/documentos/[docId]/entrega.tsx', /MSG_ENVIO_DE_LINK\.link\(paciente\.email\)/);
    usa('src/app/painel/pacientes/[id]/privacidade/pedido-ia-form.tsx', /MSG_ENVIO_DE_LINK\.link\(email\)/);
    usa('src/app/painel/pacientes/[id]/documentos/[docId]/enviar-digitalizada.tsx', /MSG_ENVIO_DE_LINK\.link\(emailDoLink\)/);
  });
});
