import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { em } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { ligarNps, pesquisaDireta, pesquisaExpirada, respostaDireta } from '../../../test/nps';
import { novoTenant } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { RelatorioSemPermissaoError } from '@/modules/relatorios/acesso';
import { linhasCsv, montarCsv, nomeDoArquivo } from '@/modules/relatorios/csv';
import { lerSecao } from '@/modules/relatorios/leitura';
import type { Periodo } from '@/modules/relatorios/periodo';
import { exportacaoNaLeitura } from '@/modules/relatorios/registro';
import { relatorioNps } from './relatorio';

/**
 * PD-135 (RN-NPS-10 a RN-NPS-12): Relatórios › Satisfação (NPS) — o NPS e as contagens do período (pelo mês da resposta, no
 * fuso do consultório), o NPS por mês, a lista com nome, data, nota e motivo, a leitura auditada (um `ler` por visualização
 * da lista), o `exportar` por paciente no CSV e na impressão, o titular anonimizado sem nome nem motivo e a recusa da recepção.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const SP = 'America/Sao_Paulo';
const P: Periodo = { de: '2026-01', ate: '2026-03', meses: ['2026-01', '2026-02', '2026-03'] };
const NUTRI = { papel: 'nutri' as const, financeiro: true };
const opcoes = { acesso: NUTRI, localId: null, por: 'consultas' as const };
const leiturasDe = async (tenantId: string, acao: string) =>
  (
    await owner.db.execute<{ patient_id: string; entidade_id: string }>(
      sql`select patient_id, entidade_id from audit_log where tenant_id = ${tenantId} and acao = ${acao} and entidade = ${acao === 'ler' ? 'nps' : 'relatorios'} order by patient_id`,
    )
  ).rows;

async function cenario() {
  const T = await novoTenant(app.db);
  await ligarNps(owner.db, T.tenantId);
  const [ana, bia, cris, davi] = [
    await pacienteComConta(app.db, T, { nome: 'Ana Souza' }),
    await pacienteComConta(app.db, T, { nome: 'Bia Lima' }),
    await pacienteComConta(app.db, T, { nome: 'Cris Rocha' }),
    await pacienteComConta(app.db, T, { nome: 'Davi Melo' }),
  ];
  // janeiro: 10 (promotor) e 6 (detrator); fevereiro: 9 e 8; março: nenhuma; abril (fora do período): 0
  await respostaDireta(owner.db, T, ana.paciente.id, { nota: 10, motivo: 'Muito atenciosa', respondidoEm: em('2026-01-10', '10:00') });
  await respostaDireta(owner.db, T, bia.paciente.id, { nota: 6, motivo: null, respondidoEm: em('2026-01-31', '23:30') }); // 31/01 no fuso (02:30Z de 01/02)
  await respostaDireta(owner.db, T, cris.paciente.id, { nota: 9, motivo: '=HYPERLINK("x")', respondidoEm: em('2026-02-15', '09:00') });
  await respostaDireta(owner.db, T, davi.paciente.id, { nota: 8, motivo: 'Bom', respondidoEm: em('2026-02-20', '09:00') });
  await respostaDireta(owner.db, T, ana.paciente.id, { nota: 0, motivo: 'fora', respondidoEm: em('2026-04-02', '09:00') });
  return { T, ana, bia, cris, davi };
}

describe('Relatórios › Satisfação (NPS): números do período (RN-NPS-10)', () => {
  it('NPS = % promotores − % detratores, as contagens e o NPS por mês (pelo mês da resposta no fuso do consultório)', async () => {
    const C = await cenario();
    const d = await relatorioNps(C.T.ctx, { fuso: SP }, P, opcoes, { db: app.db });
    // 4 respostas: 2 promotores (10, 9), 1 neutro (8), 1 detrator (6) → 50% − 25% = +25
    expect(d.resumo).toMatchObject({ respostas: 4, promotores: 2, neutros: 1, detratores: 1, nps: 25 });
    expect(d.meses).toEqual([
      { mes: '2026-01', respostas: 2, promotores: 1, neutros: 0, detratores: 1, nps: 0 },
      { mes: '2026-02', respostas: 2, promotores: 1, neutros: 1, detratores: 0, nps: 50 },
      { mes: '2026-03', respostas: 0, promotores: 0, neutros: 0, detratores: 0, nps: null },
    ]);
    // as mais recentes primeiro, com o dia no fuso
    expect(d.respostas.map((r) => [r.nomeRegistro, r.dia, r.nota, r.motivo])).toEqual([
      ['Davi Melo', '2026-02-20', 8, 'Bom'],
      ['Cris Rocha', '2026-02-15', 9, '=HYPERLINK("x")'],
      ['Bia Lima', '2026-01-31', 6, null],
      ['Ana Souza', '2026-01-10', 10, 'Muito atenciosa'],
    ]);
    expect(d.limitada).toBe(false);
  });

  it('enviadas, dispensadas e vencidas pelo mês de cada data; sem resposta, NPS nulo', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p } = await pacienteComConta(app.db, T);
    const { paciente: q } = await pacienteComConta(app.db, T);
    await pesquisaExpirada(owner.db, T, p.id, em('2026-02-01', '10:00'));
    await pesquisaDireta(owner.db, T, q.id, { enviadoEm: em('2026-03-01', '10:00'), expiraEm: new Date(Date.now() + 86_400_000) });
    const d = await relatorioNps(T.ctx, { fuso: SP }, P, opcoes, { db: app.db });
    expect(d.resumo).toMatchObject({ respostas: 0, nps: null, enviadas: 2, expiradas: 1, dispensadas: 0 });
    expect(d.respostas).toEqual([]);
  });

  it('o titular anonimizado aparece sem nome e sem motivo (falha fechada), e a nota continua contando', async () => {
    const C = await cenario();
    await owner.db.execute(sql`update patients set nome = 'Paciente anonimizado', status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2020-01-01', anonimizado_em = now() where id = ${C.cris.paciente.id}`);
    const d = await relatorioNps(C.T.ctx, { fuso: SP }, P, opcoes, { db: app.db });
    const linha = d.respostas.find((r) => r.patientId === C.cris.paciente.id)!;
    expect(linha).toMatchObject({ anonimizado: true, nomeExibido: 'Paciente anonimizado', nomeRegistro: 'Paciente anonimizado', motivo: null, nota: 9 });
    expect(d.resumo.respostas).toBe(4);
  });
});

describe('Relatórios › Satisfação (NPS): auditoria e acesso (RN-NPS-11, RN-NPS-12)', () => {
  it('a tela grava UM "ler" (entidade nps) por visualização da lista, com o período e sem paciente; nada se a lista está vazia', async () => {
    const C = await cenario();
    await relatorioNps(C.T.ctx, { fuso: SP }, P, opcoes, { db: app.db });
    expect(await leiturasDe(C.T.tenantId, 'ler')).toEqual([{ patient_id: null, entidade_id: 'lista|2026-01..2026-03' }]);
    await relatorioNps(C.T.ctx, { fuso: SP }, P, opcoes, { db: app.db });
    expect(await leiturasDe(C.T.tenantId, 'ler')).toHaveLength(2); // uma por visualização
    const vazio = await novoTenant(app.db);
    await relatorioNps(vazio.ctx, { fuso: SP }, P, opcoes, { db: app.db });
    expect(await leiturasDe(vazio.tenantId, 'ler')).toEqual([]);
  });

  it('CSV e impressão: um "exportar" (Relatórios) por paciente da lista, na transação da leitura; o arquivo tem o nome de registro, a nota e o motivo escapado', async () => {
    const C = await cenario();
    let arquivo = '';
    await lerSecao('nps', C.T.ctx, { fuso: SP }, P, opcoes, {
      db: app.db,
      naMesmaTransacao: async (tx, dados) => {
        await exportacaoNaLeitura('nps', P, null)(tx, dados);
        arquivo = montarCsv(linhasCsv('nps', dados));
      },
    });
    const exportados = await leiturasDe(C.T.tenantId, 'exportar');
    expect(exportados).toHaveLength(4);
    expect(new Set(exportados.map((e) => e.entidade_id))).toEqual(new Set(['nps|2026-01..2026-03|todos']));
    expect(arquivo).toContain('Davi Melo;20/02/2026;8;Bom\r\n');
    expect(arquivo).toContain(`Cris Rocha;15/02/2026;9;"'=HYPERLINK(""x"")"\r\n`); // fórmula neutralizada
    expect(arquivo).toContain('NPS;25;\r\n');
    expect(arquivo).toContain('Poucas respostas (4 respostas): cada uma muda muito a nota. Leia junto com as respostas abaixo.\r\n');
    expect(nomeDoArquivo('nps', P)).toBe('relatorio-nps-2026-01-a-2026-03.csv');
  });

  it('a recepção (mesmo com o Financeiro) é recusada antes de abrir a transação; a sessão de paciente e o worker também', async () => {
    const C = await cenario();
    const rec = { tenantId: C.T.tenantId, role: 'recepcao' as const, actorUserId: randomUUID() };
    await expect(relatorioNps(rec, { fuso: SP }, P, { acesso: { papel: 'recepcao', financeiro: true }, localId: null }, { db: app.db })).rejects.toBeInstanceOf(RelatorioSemPermissaoError);
    await expect(relatorioNps(rec, { fuso: SP }, P, { acesso: NUTRI, localId: null }, { db: app.db })).rejects.toBeInstanceOf(RelatorioSemPermissaoError);
    await expect(relatorioNps({ tenantId: C.T.tenantId, role: 'worker' }, { fuso: SP }, P, { acesso: NUTRI, localId: null }, { db: app.db })).rejects.toBeInstanceOf(RelatorioSemPermissaoError);
    expect(await leiturasDe(C.T.tenantId, 'ler')).toEqual([]);
  });
});
