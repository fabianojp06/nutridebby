import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { inject } from 'vitest';
import { consultaDireta, novoLocal } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { cobrancasDoPaciente } from '../../../test/financeiro';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { varreduraSo } from '../../../test/varredura';
import { closeDb } from '@/db/client';
import { exportacoesConsultorio, patients, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import { getBoss, stopBoss } from '@/jobs/boss';
import { renderizarProntuario } from '@/modules/pacientes/prontuario-pdf';
import { zipDoPaciente } from '@/modules/pacientes/exportacao-job';
import {
  ExportacaoIndisponivelError,
  nomeDoZip,
  pastaDaExportacao,
  pedirExportacaoCompleta,
  ultimaExportacaoCompleta,
} from './exportacao-completa';
import { expirarExportacoesCompletas, gerarExportacaoCompleta } from './exportacao-completa-job';

// SUS-105: a varredura da expiração passa só pelo tenant do próprio teste (varreduraSo; implementação real por baixo)
vi.mock('@/modules/plataforma/tenant-status', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/tenant-status')>();
  return { ...real, listarTenantsParaVarredura: vi.fn(real.listarTenantsParaVarredura) };
});

const app = makeDb(inject('appDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-export-completa-'));
const now = new Date('2026-12-30T15:00:00Z');
const DIA = 24 * 60 * 60 * 1000;
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});

/** O `enfileirar` do job, capturando os e-mails em vez de pôr na fila. */
function emails() {
  const enviados: EmailMessage[] = [];
  return { enviados, enfileirar: async (msg: EmailMessage) => void enviados.push(msg) };
}

const deps = (extra: Partial<Parameters<typeof gerarExportacaoCompleta>[1]> = {}) => ({
  db: app.db,
  dataDir,
  now,
  appUrl: 'https://app.nutridebby.test',
  enfileirar: emails().enfileirar,
  ...extra,
});

const pedido = (T: TenantDeTeste, id: string) =>
  withTenant({ tenantId: T.tenantId, role: 'worker' }, async (tx) => (await tx.select().from(exportacoesConsultorio).where(eq(exportacoesConsultorio.id, id)))[0], app.db);

const assinatura = (T: TenantDeTeste, set: Partial<typeof tenants.$inferInsert>) => app.db.update(tenants).set(set).where(eq(tenants.id, T.tenantId));

describe('pedirExportacaoCompleta (E2-06)', () => {
  it('só a nutricionista pede: a recepção é recusada antes do banco e nada vai para a fila', async () => {
    const T = await novoTenant(app.db);
    await expect(pedirExportacaoCompleta({ ...T.ctx, role: 'recepcao' }, { db: app.db, now })).rejects.toThrow(/só a sessão nutri/);
    expect(await ultimaExportacaoCompleta(T.ctx, { db: app.db, now })).toBeNull();
  });

  it('com o acesso fechado (suspensa ou encerrada), ExportacaoIndisponivelError', async () => {
    const T = await novoTenant(app.db);
    await assinatura(T, { status: 'suspensa' });
    await expect(pedirExportacaoCompleta(T.ctx, { db: app.db, now })).rejects.toBeInstanceOf(ExportacaoIndisponivelError);
    await assinatura(T, { status: 'ativa', assinaturaEstado: 'encerrada' });
    await expect(pedirExportacaoCompleta(T.ctx, { db: app.db, now })).rejects.toBeInstanceOf(ExportacaoIndisponivelError);
    expect(await ultimaExportacaoCompleta(T.ctx, { db: app.db, now })).toBeNull();
  });

  it('em "só exportar" pede; uma segunda pendente reaproveita a primeira (um job só); depois de 30 min, nasce outra', async () => {
    const T = await novoTenant(app.db);
    await assinatura(T, { assinaturaEstado: 'so_exportar', assinaturaEstadoEm: now });
    const id = await pedirExportacaoCompleta(T.ctx, { db: app.db, now });
    expect(await pedirExportacaoCompleta(T.ctx, { db: app.db, now: new Date(now.getTime() + 29 * 60_000) })).toBe(id);
    const jobs = await (await getBoss()).findJobs<{ tenantId: string; exportacaoId: string }>('exportacao-consultorio');
    expect(jobs.filter((j) => j.data.exportacaoId === id).map((j) => j.data)).toEqual([{ tenantId: T.tenantId, exportacaoId: id }]);
    expect(await pedido(T, id)).toMatchObject({ status: 'pendente', solicitadoPor: T.nutriId, arquivos: null });
    const outro = await pedirExportacaoCompleta(T.ctx, { db: app.db, now: new Date(now.getTime() + 31 * 60_000) });
    expect(outro).not.toBe(id);
    expect(await ultimaExportacaoCompleta(T.ctx, { db: app.db, now: new Date(now.getTime() + 31 * 60_000) })).toMatchObject({ id: outro, status: 'pendente' });
  });
});

describe('gerarExportacaoCompleta (E2-06)', () => {
  it('um ZIP por paciente não anonimizado (paciente-<id>.zip), agenda.csv e financeiro.csv na pasta; pronta por 7 dias e o e-mail a quem pediu', async () => {
    const T = await novoTenant(app.db);
    await assinatura(T, { assinaturaEstado: 'so_exportar', assinaturaEstadoEm: now });
    const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' });
    const bia = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizadoEm: now }).where(eq(patients.id, bia.id)), app.db);
    const local = await novoLocal(app.db, T.ctx, { nome: 'Clínica; Centro' });
    // 02:30 UTC do dia 15 = 23:30 do dia 14 em Brasília
    await consultaDireta(app.db, T.ctx, ana.id, new Date('2026-09-15T02:30:00Z'), 30, { localId: local, status: 'realizada' });
    await cobrancasDoPaciente(app.db, T, ana.id, now);
    const id = await pedirExportacaoCompleta(T.ctx, { db: app.db, now });
    const e = emails();

    expect(await gerarExportacaoCompleta({ tenantId: T.tenantId, exportacaoId: id }, deps({ enfileirar: e.enfileirar }))).toBe('pronta');

    const pasta = path.join(dataDir, pastaDaExportacao(T.tenantId, id));
    expect(readdirSync(pasta).filter((f) => !f.startsWith('.')).sort()).toEqual(['agenda.csv', 'financeiro.csv', nomeDoZip(ana.id)].sort());
    expect(nomeDoZip(ana.id)).toBe(`paciente-${ana.id}.zip`);
    const zip = unzipSync(readFileSync(path.join(pasta, nomeDoZip(ana.id))));
    expect(Object.keys(zip)).toEqual(expect.arrayContaining(['dados.json', 'prontuario.pdf']));
    expect(JSON.parse(strFromU8(zip['dados.json'])).paciente.nome).toBe('Ana Souza');

    const agenda = readFileSync(path.join(pasta, 'agenda.csv'), 'utf8');
    expect(agenda.startsWith('\uFEFF')).toBe(true);
    const linhas = agenda.slice(1).split('\r\n');
    expect(linhas[0]).toBe('Data;Hora;Paciente;Situação;Local;Tipo');
    // a consulta da cobrança (10/09) vem antes: da mais antiga à mais nova
    expect(linhas).toContain('14/09/2026;23:30;Ana Souza;Realizada;"Clínica; Centro";Presencial');

    const financeiro = readFileSync(path.join(pasta, 'financeiro.csv'), 'utf8');
    expect(financeiro.startsWith('\uFEFF')).toBe(true);
    const fin = financeiro.slice(1).split('\r\n');
    expect(fin[0]).toBe('Data;Tipo;Categoria;Descrição;Paciente;Valor;Situação;Forma de pagamento');
    expect(fin).toContain('10/09/2026;Entrada;Consultas;Consulta de retorno;Ana Souza;250,00;Recebido;Pix');

    const p = await pedido(T, id);
    expect(p.status).toBe('pronta');
    expect(p.expiraEm).toEqual(new Date(now.getTime() + 7 * DIA));
    expect(p.prontaEm).toEqual(now);
    const tamanho = (nome: string) => statSync(path.join(pasta, nome)).size;
    expect(p.arquivos).toEqual([
      { nome: 'agenda.csv', bytes: tamanho('agenda.csv') },
      { nome: 'financeiro.csv', bytes: tamanho('financeiro.csv') },
      { nome: nomeDoZip(ana.id), bytes: tamanho(nomeDoZip(ana.id)), patientId: ana.id },
    ]);
    expect(e.enviados).toEqual([
      { tipo: 'exportacao_consultorio_pronta', para: expect.stringMatching(/^nutri-.*@teste\.dev$/), link: 'https://app.nutridebby.test/conta/exportacao-completa', validoAte: '06/01/2027' },
    ]);
    // pedido já pronto: a nova tentativa não faz nada
    expect(await gerarExportacaoCompleta({ tenantId: T.tenantId, exportacaoId: id }, deps())).toBe('ignorada');
    expect(await ultimaExportacaoCompleta(T.ctx, { db: app.db, now })).toEqual({ id, status: 'pronta', arquivos: p.arquivos, expiraEm: p.expiraEm });
  });

  it('(E2-09) em "só exportar" perto do fim, o "válido até" do e-mail é o último dia do estado, não o dia da expiração', async () => {
    const T = await novoTenant(app.db);
    // estado desde 05/12/2026: o último dia é 03/01/2027 (a conta é encerrada no dia 30, 04/01); a expiração seria 06/01
    await assinatura(T, { assinaturaEstado: 'so_exportar', assinaturaEstadoEm: new Date('2026-12-05T15:00:00Z') });
    await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' });
    const id = await pedirExportacaoCompleta(T.ctx, { db: app.db, now });
    const e = emails();
    expect(await gerarExportacaoCompleta({ tenantId: T.tenantId, exportacaoId: id }, deps({ enfileirar: e.enfileirar }))).toBe('pronta');
    expect(e.enviados).toEqual([expect.objectContaining({ tipo: 'exportacao_consultorio_pronta', validoAte: '03/01/2027' })]);
  });

  it('o ZIP do paciente é o da exportação da equipe (zipDoPaciente)', async () => {
    const T = await novoTenant(app.db);
    const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' });
    const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    const zip = unzipSync(await zipDoPaciente(app.db, tenant, ana.id, { dataDir, now }));
    expect(Object.keys(zip)).toEqual(expect.arrayContaining(['dados.json', 'prontuario.pdf']));
    expect(JSON.parse(strFromU8(zip['dados.json'])).paciente.nome).toBe('Ana Souza');
  });

  it('a nova tentativa continua de onde parou: não refaz o ZIP que já está na pasta com o tamanho certo', async () => {
    const T = await novoTenant(app.db);
    const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' });
    const bia = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const id = await pedirExportacaoCompleta(T.ctx, { db: app.db, now });
    let chamadas = 0;
    const cai = async (...a: Parameters<typeof renderizarProntuario>) => {
      if (++chamadas === 2) throw new Error('queda no meio');
      return renderizarProntuario(...a);
    };
    await expect(gerarExportacaoCompleta({ tenantId: T.tenantId, exportacaoId: id }, deps({ renderizar: cai }))).rejects.toThrow('queda no meio');
    expect((await pedido(T, id)).status).toBe('pendente');
    const conta = vi.fn(renderizarProntuario);
    expect(await gerarExportacaoCompleta({ tenantId: T.tenantId, exportacaoId: id }, deps({ renderizar: conta }))).toBe('pronta');
    expect(conta).toHaveBeenCalledTimes(1);
    const nomes = (await pedido(T, id)).arquivos!.map((a) => a.nome);
    expect(nomes).toEqual(expect.arrayContaining([nomeDoZip(ana.id), nomeDoZip(bia.id)]));
  });

  it('consultório com o acesso fechado na hora da geração: "falhou", sem e-mail', async () => {
    const T = await novoTenant(app.db);
    await novoPaciente(app.db, T.ctx);
    const id = await pedirExportacaoCompleta(T.ctx, { db: app.db, now });
    await assinatura(T, { status: 'suspensa' });
    const e = emails();
    expect(await gerarExportacaoCompleta({ tenantId: T.tenantId, exportacaoId: id }, deps({ enfileirar: e.enfileirar }))).toBe('falhou');
    expect((await pedido(T, id)).status).toBe('falhou');
    expect(e.enviados).toEqual([]);
  });
});

describe('expirarExportacoesCompletas (E2-06)', () => {
  it('a pronta vencida perde a pasta e vira "expirada"; a pendente com mais de 2 horas vira "falhou"', async () => {
    const T = await novoTenant(app.db);
    await novoPaciente(app.db, T.ctx);
    const id = await pedirExportacaoCompleta(T.ctx, { db: app.db, now });
    expect(await gerarExportacaoCompleta({ tenantId: T.tenantId, exportacaoId: id }, deps())).toBe('pronta');
    const pasta = path.join(dataDir, pastaDaExportacao(T.tenantId, id));
    expect(existsSync(pasta)).toBe(true);
    // ainda no prazo: nada muda
    varreduraSo(T);
    expect(await expirarExportacoesCompletas(app.db, new Date(now.getTime() + 6 * DIA), { dataDir })).toBe(0);
    expect((await pedido(T, id)).status).toBe('pronta');

    const depois = new Date(now.getTime() + 8 * DIA);
    const perdida = await pedirExportacaoCompleta(T.ctx, { db: app.db, now: new Date(depois.getTime() - 3 * 60 * 60_000) });
    const recente = await pedirExportacaoCompleta(T.ctx, { db: app.db, now: new Date(depois.getTime() - 60 * 60_000) });
    varreduraSo(T);
    expect(await expirarExportacoesCompletas(app.db, depois, { dataDir })).toBe(1);
    expect(existsSync(pasta)).toBe(false);
    expect((await pedido(T, id)).status).toBe('expirada');
    expect((await pedido(T, perdida)).status).toBe('falhou');
    expect((await pedido(T, recente)).status).toBe('pendente');
    expect(await ultimaExportacaoCompleta(T.ctx, { db: app.db, now: depois })).toMatchObject({ id: recente, status: 'pendente' });
  });

  it('(E2-09) paciente anonimizado depois da geração: a varredura expira a pronta ainda no prazo e apaga a pasta', async () => {
    const T = await novoTenant(app.db);
    const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' });
    await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const id = await pedirExportacaoCompleta(T.ctx, { db: app.db, now });
    expect(await gerarExportacaoCompleta({ tenantId: T.tenantId, exportacaoId: id }, deps())).toBe('pronta');
    const pasta = path.join(dataDir, pastaDaExportacao(T.tenantId, id));
    // anonimizada antes da geração não conta
    const outro = await novoTenant(app.db);
    const velha = await novoPaciente(app.db, outro.ctx);
    await withTenant(outro.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizadoEm: new Date(now.getTime() - DIA) }).where(eq(patients.id, velha.id)), app.db);
    const idOutro = await pedirExportacaoCompleta(outro.ctx, { db: app.db, now });
    expect(await gerarExportacaoCompleta({ tenantId: outro.tenantId, exportacaoId: idOutro }, deps())).toBe('pronta');

    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizadoEm: new Date(now.getTime() + 2 * DIA) }).where(eq(patients.id, ana.id)), app.db);
    const dia3 = new Date(now.getTime() + 3 * DIA);
    varreduraSo(T, outro);
    expect(await expirarExportacoesCompletas(app.db, dia3, { dataDir })).toBe(1);
    expect(existsSync(pasta)).toBe(false);
    expect(await pedido(T, id)).toMatchObject({ status: 'expirada', arquivos: null });
    expect((await pedido(outro, idOutro)).status).toBe('pronta');
  });
});
