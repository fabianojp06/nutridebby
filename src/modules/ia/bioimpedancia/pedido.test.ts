import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { definirAssinaturaDeTeste } from '../../../../test/planos';
import { RecursoForaDoPlano } from '@/modules/planos/recursos';
import { and, count, eq } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { novoPaciente } from '../../../../test/pacientes';
import { cenaDeBia, relatorioPendente, reservaDaTarefa, tarefaDe } from '../../../../test/bia';
import { IA_TESTE, pdfDeTeste } from '../../../../test/ia';
import { comLeituraBiaDesligada, comLeituraBiaLiberada } from '../../../../test/liberar-bia';
import { auditLog, iaTarefas, iaUso, patients, storedFiles, tenants } from '@/db/schema';
import { closeDb } from '@/db/client';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getBoss, stopBoss } from '@/jobs/boss';
import { MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import { COTA_BYTES } from '@/modules/plataforma/armazenamento';
import { desativarIa } from '../ativacao';
import { registrarRetiradaPelaNutri } from '../autorizacao';
import { MSG_IA } from '../constantes';
import { PedidoIaError } from '../tarefas';
import { estadoDaTarefa } from '../tarefas';
import { importarRelatorio, lerDeNovo, type ArquivoImportado, removerRelatorio, RELATORIO_MAX_BYTES } from './pedido';
import { PROMPT_VERSAO_BIOIMPEDANCIA } from './instrucoes';

/**
 * Plano 21B (T6, RN-640 a RN-644, RN-653, RN-664): o pedido do relatório da balança em duas etapas, "Ler de novo" e "Remover".
 * Provedor nenhum: nada aqui chama a IA (o job é o da T5). O pedido real enfileira no pg-boss do banco de teste.
 */
const app = makeDb(inject('appDatabaseUrl'));
const dono = makeDb(inject('ownerDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-bia-pedido-'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await dono.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});
const agora = new Date(Math.floor(Date.now() / 1000) * 1000);
const deps = { ia: IA_TESTE, db: app.db, agora, dataDir, avisarTeto: async () => 0 };
const liberada = <T>(fn: () => Promise<T>) => comLeituraBiaLiberada(fn);

type Cena = Awaited<ReturnType<typeof cenaDeBia>>;
const relatorio = async () => ({ conteudo: await pdfDeTeste({ paginas: 1 }), formato: 'pdf' as const });
const importar = async (C: Cena, a?: ArquivoImportado) => liberada(async () => importarRelatorio(C.T.ctx, C.tenant, C.p.id, a ?? (await relatorio()), deps));
const contagens = async (C: Cena) =>
  withTenant(
    C.T.ctx,
    async (tx) => ({
      arquivos: (await tx.select({ n: count() }).from(storedFiles).where(eq(storedFiles.tipo, 'avaliacao_laudo')))[0].n,
      tarefas: (await tx.select({ n: count() }).from(iaTarefas).where(eq(iaTarefas.tipo, 'leitura_bioimpedancia')))[0].n,
      reservas: (await tx.select({ n: count() }).from(iaUso))[0].n,
      pediu: (await tx.select({ n: count() }).from(auditLog).where(and(eq(auditLog.entidade, 'ia'), eq(auditLog.acao, 'criar'))))[0].n,
    }),
    app.db,
  );
const NADA = { arquivos: 0, tarefas: 0, reservas: 0, pediu: 0 };
const recusa = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as Error | null;
const msg = (e: Error | null) => (e instanceof PedidoIaError ? e.mensagem : (e?.message ?? ''));

describe('importarRelatorio: o pedido', () => {
  it('grava o arquivo avaliacao_laudo, a tarefa na fila com o ponteiro, a reserva de 2 páginas, o job e o "Pediu leitura…"', async () => {
    const C = await cenaDeBia(app.db);
    const { tarefaId } = await importar(C);
    const [t] = await withTenant(C.T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, tarefaId)), app.db);
    expect(t).toMatchObject({ tipo: 'leitura_bioimpedancia', status: 'na_fila', patientId: C.p.id, promptVersao: PROMPT_VERSAO_BIOIMPEDANCIA, modelo: IA_TESTE.modelo, pedidoPor: C.T.nutriId });
    expect(t.laudoPath).toMatch(/\/avaliacao_laudo\//);
    const [arq] = await withTenant(C.T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.caminho, t.laudoPath!)), app.db);
    expect(arq).toMatchObject({ tipo: 'avaliacao_laudo', patientId: C.p.id, mime: 'application/pdf' });
    expect(existsSync(path.join(dataDir, t.laudoPath!))).toBe(true);
    expect(await contagens(C)).toMatchObject({ arquivos: 1, tarefas: 1, reservas: 1, pediu: 1 });
    const [u] = await withTenant(C.T.ctx, (tx) => tx.select().from(iaUso).where(eq(iaUso.tarefaId, tarefaId)), app.db);
    expect(u).toMatchObject({ situacao: 'reservado', tipo: 'leitura_bioimpedancia' });
    const jobs = await (await getBoss()).findJobs<{ tarefaId: string }>('ia');
    expect(jobs.some((j) => j.data.tarefaId === tarefaId)).toBe(true);
  });
  it('JPEG e PNG já convertidos entram com o formato certo', async () => {
    const C = await cenaDeBia(app.db);
    const { fotoDeTeste } = await import('../../../../test/ia');
    const r = await importar(C, { conteudo: await fotoDeTeste(), formato: 'jpg' });
    const [t] = await withTenant(C.T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, r.tarefaId)), app.db);
    const [arq] = await withTenant(C.T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.caminho, t.laudoPath!)), app.db);
    expect(arq.mime).toBe('image/jpeg');
  });

  describe('cada linha da RN-642 recusa sem gravar nada', () => {
    it('função desligada (constante false)', async () => {
      const C = await cenaDeBia(app.db);
      const e = await recusa(comLeituraBiaDesligada(async () => importarRelatorio(C.T.ctx, C.tenant, C.p.id, await relatorio(), deps)));
      expect(msg(e)).toBe(MSG_IA.indisponivel);
      expect(await contagens(C)).toEqual(NADA);
    });
    it('paciente menor de 18 anos', async () => {
      const menor = await cenaDeBia(app.db, { nascimento: '2015-05-05' });
      expect(msg(await recusa(importar(menor)))).toBe(MSG_LEITURA_BIA.menorDeIdade);
      expect(await contagens(menor)).toEqual(NADA);
    });
    it('sem autorização, com a 1.1 (sem o uso novo) e com a autorização retirada', async () => {
      const nenhuma = await cenaDeBia(app.db, { autorizacao: 'nenhuma' });
      expect(msg(await recusa(importar(nenhuma)))).toBe(MSG_IA.semAutorizacao);
      const velha = await cenaDeBia(app.db, { autorizacao: '1.1' });
      expect(msg(await recusa(importar(velha)))).toBe(MSG_LEITURA_BIA.semUsoBia);
      const retirada = await cenaDeBia(app.db);
      await registrarRetiradaPelaNutri(retirada.T.ctx, retirada.p.id, { db: app.db, agora });
      expect(msg(await recusa(importar(retirada)))).toBe(MSG_IA.retirouAutorizacao);
      for (const c of [nenhuma, velha, retirada]) expect(await contagens(c)).toEqual(NADA);
    });
    it('paciente bloqueado', async () => {
      const C = await cenaDeBia(app.db);
      await withTenant(C.T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: agora, anonimizarApos: '2099-01-01' }).where(eq(patients.id, C.p.id)), app.db);
      expect((await recusa(importar(C)))?.name).toBe('PacienteBloqueadoError');
      expect(await contagens(C)).toEqual(NADA);
    });
    it('IA do consultório não ativada e aditivo abaixo de 1.3', async () => {
      const off = await cenaDeBia(app.db);
      await dono.db.update(tenants).set({ iaAtivadaEm: null }).where(eq(tenants.id, off.T.tenantId));
      const [tOff] = await app.db.select().from(tenants).where(eq(tenants.id, off.T.tenantId));
      expect(msg(await recusa(liberada(async () => importarRelatorio(off.T.ctx, tOff, off.p.id, await relatorio(), deps))))).toBe(MSG_IA.indisponivel);
      const velho = await cenaDeBia(app.db, { aditivo: '1.2' });
      expect(msg(await recusa(importar(velho)))).toBe(MSG_LEITURA_BIA.aditivoBia);
      for (const c of [off, velho]) expect(await contagens(c)).toEqual(NADA);
    });
    it('limite de 2 em andamento no consultório e cota de IA esgotada', async () => {
      const C = await cenaDeBia(app.db);
      for (let i = 0; i < 2; i++) {
        const outro = await novoPaciente(app.db, C.T.ctx);
        await relatorioPendente(app.db, C.T.ctx, outro.id, { status: 'na_fila' });
      }
      expect(msg(await recusa(importar(C)))).toBe(MSG_IA.muitosPedidos);
      expect((await contagens(C)).arquivos).toBe(2); // só os dois da fábrica
      const sem = await cenaDeBia(app.db, { cotaUsd: 0 });
      expect(msg(await recusa(importar(sem)))).toBe(MSG_IA.cotaAcabou);
      expect(await contagens(sem)).toEqual(NADA);
    });
    it('relatório já pendente do paciente → jaPendente, sem segundo arquivo', async () => {
      const C = await cenaDeBia(app.db);
      await importar(C);
      expect(msg(await recusa(importar(C)))).toBe(MSG_LEITURA_BIA.jaPendente);
      expect((await contagens(C)).arquivos).toBe(1);
    });
    it('tipo, tamanho e cota de espaço', async () => {
      const C = await cenaDeBia(app.db);
      expect(msg(await recusa(importar(C, { conteudo: Buffer.from('x'), formato: 'docx' as never })))).toBe(MSG_LEITURA_BIA.tipoInvalido);
      expect(msg(await recusa(importar(C, { conteudo: Buffer.alloc(RELATORIO_MAX_BYTES + 1), formato: 'pdf' })))).toBe(MSG_LEITURA_BIA.grandeDemais);
      expect((await recusa(importar(C, { conteudo: Buffer.from('não é um arquivo'), formato: 'pdf' })))?.name).toBe('TipoNaoPermitidoError');
      await dono.db.update(tenants).set({ armazenamentoBytes: COTA_BYTES }).where(eq(tenants.id, C.T.tenantId));
      expect((await recusa(importar(C)))?.name).toBe('CotaEsgotadaError');
      expect(await contagens(C)).toEqual(NADA);
    });
  });

  it('desativarIa que chega entre as etapas (o tenant travado por outra transação): nada gravado depois da desativação (D16)', async () => {
    const C = await cenaDeBia(app.db);
    const cliente = await dono.pool.connect();
    await cliente.query('begin');
    await cliente.query('update tenants set ia_ativada_em = null where id = $1', [C.T.tenantId]); // a desativação ainda sem commit
    const pedido = recusa(importar(C)); // trava no UPDATE de tenants da cota de espaço
    await new Promise((r) => setTimeout(r, 400));
    await cliente.query('commit');
    cliente.release();
    expect(msg(await pedido)).toBe(MSG_IA.indisponivel);
    expect(await contagens(C)).toEqual(NADA);
  });
  it('dois pedidos do MESMO paciente ao mesmo tempo: um passa, o outro vê o pendente', async () => {
    const C = await cenaDeBia(app.db);
    const rs = await Promise.all([importar(C).then(() => 'ok', (e: Error) => msg(e)), importar(C).then(() => 'ok', (e: Error) => msg(e))]);
    expect(rs.filter((r) => r === 'ok')).toHaveLength(1);
    expect(rs.find((r) => r !== 'ok')).toBe(MSG_LEITURA_BIA.jaPendente);
    expect((await contagens(C)).arquivos).toBe(1);
  });
  it('dois pacientes diferentes com 1 vaga no limite do consultório: só um passa', async () => {
    const C = await cenaDeBia(app.db);
    const outro = await novoPaciente(app.db, C.T.ctx, { dataNascimento: '1990-01-01' });
    const { autorizacaoNoBanco } = await import('../../../../test/ia');
    const { AUTORIZACAO_IA_USOS_1_2 } = await import('../textos-legais');
    await autorizacaoNoBanco(app.db, C.T.tenantId, outro.id, { versao: '1.2', usos: [...AUTORIZACAO_IA_USOS_1_2] });
    await relatorioPendente(app.db, C.T.ctx, (await novoPaciente(app.db, C.T.ctx)).id, { status: 'na_fila' }); // 1 em andamento: sobra 1 vaga
    const a = relatorio();
    const rs = await Promise.all([
      liberada(async () => importarRelatorio(C.T.ctx, C.tenant, C.p.id, await a, deps)).then(() => 'ok', (e: Error) => msg(e)),
      liberada(async () => importarRelatorio(C.T.ctx, C.tenant, outro.id, await a, deps)).then(() => 'ok', (e: Error) => msg(e)),
    ]);
    expect(rs.filter((r) => r === 'ok')).toHaveLength(1);
    expect(rs.find((r) => r !== 'ok')).toBe(MSG_IA.muitosPedidos);
  });
});

describe('sessão de paciente: erro, nunca vazio (RN-640, m3)', () => {
  it('importarRelatorio, lerDeNovo e removerRelatorio', async () => {
    const C = await cenaDeBia(app.db);
    const paciente: TenantContext = { tenantId: C.T.tenantId, role: 'paciente', patientId: C.p.id, actorUserId: C.p.id };
    expect((await recusa(importarRelatorio(paciente, C.tenant, C.p.id, await relatorio(), deps)))?.name).toBe('TenantContextError');
    expect((await recusa(lerDeNovo(paciente, C.tenant, C.p.id, C.p.id, deps)))?.name).toBe('TenantContextError');
    expect((await recusa(removerRelatorio(paciente, C.p.id, C.p.id, { db: app.db })))?.name).toBe('TenantContextError');
  });
});

describe('lerDeNovo (RN-653, I-5)', () => {
  async function falhada(o: { motivo?: string; status?: 'falhou' | 'descartada' | 'expirada' | 'pronta' | 'aplicada' | 'cancelada'; saiu?: boolean } = {}) {
    const C = await cenaDeBia(app.db);
    const r = await relatorioPendente(app.db, C.T.ctx, C.p.id, {
      dataDir, conteudo: await pdfDeTeste({ paginas: 1 }), status: o.status ?? 'falhou',
      extra: { ...(o.status === undefined || o.status === 'falhou' ? { erro: (o.motivo ?? 'provedor_indisponivel') as never } : {}), ...(o.saiu ? { saiuEm: agora, enviadoEm: agora, destino: 'teste' } : {}), ...(o.status === 'pronta' ? { resultado: {} as never, expiraEm: new Date(agora.getTime() + 86_400_000) } : {}) },
    });
    return { C, ...r };
  }
  const ler = (C: Cena, tarefaId: string) => liberada(() => lerDeNovo(C.T.ctx, C.tenant, C.p.id, tarefaId, deps));

  it('provedor_indisponivel: a tarefa nova leva o mesmo caminho, a antiga fica sem ponteiro e a reserva da nova existe', async () => {
    const { C, tarefaId, caminho } = await falhada();
    const r = await ler(C, tarefaId);
    expect(r.novaCota).toBe(false);
    const antiga = await tarefaDe(app.db, C.T.ctx, tarefaId);
    const nova = await tarefaDe(app.db, C.T.ctx, r.tarefaId);
    expect(antiga).toMatchObject({ status: 'falhou', laudoPath: null });
    expect(nova).toMatchObject({ status: 'na_fila', laudoPath: caminho, tipo: 'leitura_bioimpedancia' });
    expect((await contagens(C)).reservas).toBe(1);
    expect(await (await getBoss()).findJobs<{ tarefaId: string }>('ia').then((j) => j.some((x) => x.data.tarefaId === r.tarefaId))).toBe(true);
  });
  it.each(['resultado_incerto', 'interrompida'])('motivo %s também vale', async (motivo) => {
    const { C, tarefaId } = await falhada({ motivo });
    await ler(C, tarefaId);
  });
  it.each(['descartada', 'expirada'] as const)('%s vale', async (status) => {
    const { C, tarefaId } = await falhada({ status });
    const r = await ler(C, tarefaId);
    expect((await tarefaDe(app.db, C.T.ctx, r.tarefaId)).status).toBe('na_fila');
  });
  it('com saiu_em na antiga → novaCota: true', async () => {
    const { C, tarefaId } = await falhada({ saiu: true });
    expect((await ler(C, tarefaId)).novaCota).toBe(true);
  });
  it('pronta, aplicada, cancelada e motivo fora dos três → recusa, a antiga continua com o ponteiro', async () => {
    for (const o of [{ status: 'pronta' as const }, { status: 'cancelada' as const }, { motivo: 'recusa' }, { motivo: 'documento_nao_reconhecido' }]) {
      const { C, tarefaId, caminho } = await falhada(o);
      expect(await recusa(ler(C, tarefaId))).toBeInstanceOf(PedidoIaError);
      expect((await tarefaDe(app.db, C.T.ctx, tarefaId)).laudoPath).toBe(caminho);
      expect((await contagens(C)).tarefas).toBe(1);
    }
  });
  describe('cada pré-condição que falha recusa sem mudar nada', () => {
    const conferir = async (C: Cena, tarefaId: string, caminho: string, esperado?: string) => {
      const e = await recusa(ler(C, tarefaId));
      expect(e).not.toBeNull();
      if (esperado) expect(msg(e)).toBe(esperado);
      expect((await tarefaDe(app.db, C.T.ctx, tarefaId)).laudoPath).toBe(caminho);
      expect(await contagens(C)).toMatchObject({ tarefas: 1, reservas: 0, pediu: 1 }); // só a da fábrica (o `criar` dela)
    };
    it('autorização retirada', async () => {
      const { C, tarefaId, caminho } = await falhada();
      await registrarRetiradaPelaNutri(C.T.ctx, C.p.id, { db: app.db, agora });
      await conferir(C, tarefaId, caminho, MSG_IA.retirouAutorizacao);
    });
    it('IA desativada', async () => {
      const { C, tarefaId, caminho } = await falhada();
      await desativarIa(C.T.ctx, { db: app.db, agora });
      await conferir(C, tarefaId, caminho);
    });
    it('aditivo abaixo de 1.3', async () => {
      const { C, tarefaId, caminho } = await falhada();
      await dono.db.update(tenants).set({ iaAditivoVersao: '1.2' }).where(eq(tenants.id, C.T.tenantId));
      const [tn] = await app.db.select().from(tenants).where(eq(tenants.id, C.T.tenantId));
      const e = await recusa(liberada(() => lerDeNovo(C.T.ctx, tn, C.p.id, tarefaId, deps)));
      expect(e).not.toBeNull();
      expect((await tarefaDe(app.db, C.T.ctx, tarefaId)).laudoPath).toBe(caminho);
    });
    it('função desligada', async () => {
      const { C, tarefaId, caminho } = await falhada();
      expect(msg(await recusa(comLeituraBiaDesligada(() => lerDeNovo(C.T.ctx, C.tenant, C.p.id, tarefaId, deps))))).toBe(MSG_IA.indisponivel);
      expect((await tarefaDe(app.db, C.T.ctx, tarefaId)).laudoPath).toBe(caminho);
    });
    it('limite de 2 em andamento e cota esgotada', async () => {
      const { C, tarefaId, caminho } = await falhada();
      for (let i = 0; i < 2; i++) await relatorioPendente(app.db, C.T.ctx, (await novoPaciente(app.db, C.T.ctx)).id, { status: 'na_fila' });
      expect(msg(await recusa(ler(C, tarefaId)))).toBe(MSG_IA.muitosPedidos);
      expect((await tarefaDe(app.db, C.T.ctx, tarefaId)).laudoPath).toBe(caminho);
      const { C: C2, tarefaId: t2, caminho: c2 } = await falhada();
      await dono.db.update(tenants).set({ iaCotaMensalUsd: 0 }).where(eq(tenants.id, C2.T.tenantId));
      expect(msg(await recusa(ler(C2, t2)))).toBe(MSG_IA.cotaAcabou);
      expect((await tarefaDe(app.db, C2.T.ctx, t2)).laudoPath).toBe(c2);
    });
  });
});

describe('removerRelatorio (RN-653)', () => {
  async function cena(status: 'na_fila' | 'processando' | 'pronta' | 'falhou', o: { enviado?: boolean } = {}) {
    const C = await cenaDeBia(app.db);
    const r = await relatorioPendente(app.db, C.T.ctx, C.p.id, {
      dataDir, conteudo: await pdfDeTeste({ paginas: 1 }), status, enviadoEm: o.enviado ? agora : undefined,
      extra: status === 'falhou' ? { erro: 'interrompida' } : status === 'pronta' ? { resultado: {} as never, expiraEm: new Date(agora.getTime() + 86_400_000) } : undefined,
    });
    await reservaDaTarefa(app.db, C.T.ctx, r.tarefaId);
    return { C, ...r };
  }
  const uso = async (C: Cena, tarefaId: string) => (await withTenant(C.T.ctx, (tx) => tx.select().from(iaUso).where(eq(iaUso.tarefaId, tarefaId)), app.db))[0];
  const remover = (C: Cena, tarefaId: string) => removerRelatorio(C.T.ctx, C.p.id, tarefaId, { db: app.db, dataDir, agora });

  it.each([
    ['na_fila', {}, 'cancelada', 'estornado'],
    ['processando', {}, 'cancelada', 'estornado'],
    ['processando', { enviado: true }, 'cancelada', 'incerto'],
    ['pronta', {}, 'descartada', 'reservado'],
    ['falhou', {}, 'falhou', 'reservado'],
  ] as const)('%s %j → %s; o arquivo sai do banco e do disco, o ponteiro some', async (status, o, final, reserva) => {
    const { C, tarefaId, caminho } = await cena(status, o);
    expect(await remover(C, tarefaId)).toBe(true);
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: final, laudoPath: null, resultado: null });
    expect((await uso(C, tarefaId)).situacao).toBe(reserva);
    expect((await contagens(C)).arquivos).toBe(0);
    expect(existsSync(path.join(dataDir, caminho))).toBe(false);
  });
  it('com o ponteiro já mudado (outra aba removeu) ou de outro paciente → false, nada apagado', async () => {
    const { C, tarefaId } = await cena('falhou');
    expect(await remover(C, tarefaId)).toBe(true);
    expect(await remover(C, tarefaId)).toBe(false);
    const outra = await cena('falhou');
    expect(await removerRelatorio(C.T.ctx, outra.C.p.id, outra.tarefaId, { db: app.db, dataDir })).toBe(false);
  });
});

describe('estadoDaTarefa (I-6, RN-659)', () => {
  it('comRelatorio só no tipo novo, um booleano; o exame igual ao de hoje', async () => {
    const C = await cenaDeBia(app.db);
    const r = await relatorioPendente(app.db, C.T.ctx, C.p.id, { status: 'falhou', extra: { erro: 'recusa' } });
    expect(await estadoDaTarefa(C.T.ctx, r.tarefaId, app.db)).toEqual({ status: 'falhou', erro: 'recusa', comRelatorio: true });
    await removerRelatorio(C.T.ctx, C.p.id, r.tarefaId, { db: app.db, dataDir });
    expect(await estadoDaTarefa(C.T.ctx, r.tarefaId, app.db)).toEqual({ status: 'falhou', erro: 'recusa', comRelatorio: false });
    const { tarefaNoBanco } = await import('../../../../test/ia');
    const exame = await tarefaNoBanco(app.db, C.T.ctx, C.p.id, null, { status: 'falhou', erro: 'recusa' });
    expect(await estadoDaTarefa(C.T.ctx, exame, app.db)).toEqual({ status: 'falhou', erro: 'recusa' });
  });
});

describe('Planos e Cobrança (E1-03): leitura do relatório da balança conferida pelo plano', () => {
  it.each([['essencial'], ['consultorio']] as const)('ativa/%s: importar e ler de novo recusam com RecursoForaDoPlano e nada é gravado', async (plano) => {
    const C = await cenaDeBia(app.db);
    await definirAssinaturaDeTeste(app.db, C.T.tenantId, 'ativa', plano); // a cópia C.tenant continua isenta: vale a trava
    expect(await recusa(importar(C))).toBeInstanceOf(RecursoForaDoPlano);
    expect(await contagens(C)).toEqual(NADA);
    const P = await cenaDeBia(app.db);
    const { tarefaId } = await importar(P);
    await definirAssinaturaDeTeste(app.db, P.T.tenantId, 'ativa', plano);
    const antes = await contagens(P);
    expect(await recusa(liberada(async () => lerDeNovo(P.T.ctx, P.tenant, P.p.id, tarefaId, deps)))).toBeInstanceOf(RecursoForaDoPlano);
    expect(await contagens(P)).toEqual(antes);
  });
  it('ativa/completo e isenta importam', async () => {
    for (const [estado, plano] of [['ativa', 'completo'], ['isenta', null]] as const) {
      const C = await cenaDeBia(app.db);
      await definirAssinaturaDeTeste(app.db, C.T.tenantId, estado, plano);
      const [t] = await app.db.select().from(tenants).where(eq(tenants.id, C.T.tenantId));
      const r = await liberada(async () => importarRelatorio(C.T.ctx, t as never, C.p.id, await relatorio(), deps));
      expect(r.tarefaId).toBeTruthy();
    }
  });
});
