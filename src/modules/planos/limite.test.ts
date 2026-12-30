import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../test/planos';
import { sanitizarErroDeBanco } from '@/db/errors';
import { withTenant } from '@/db/tenant';
import { ehLimiteDePacientes, LimiteDePacientesError, mensagemDoLimite, MENSAGEM_LIMITE_PACIENTES, MENSAGEM_LIMITE_PACIENTES_RECEPCAO, pacientesAtivos } from './limite';

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
});

async function essencialNoLimite() {
  const A = await novoTenant(app.db);
  await definirAssinaturaDeTeste(app.db, A.tenantId, 'ativa', 'essencial');
  const marca = randomUUID().slice(0, 8);
  await withTenant(
    A.ctx,
    (tx) =>
      tx.execute(sql`insert into patients (tenant_id, nome, data_nascimento, sexo, email)
        select ${A.tenantId}, 'Paciente ' || g, '1990-01-01', 'F', 'l' || g || '-' || ${marca} || '@ex.com' from generate_series(1, 30) g`),
    app.db,
  );
  return A;
}

describe('limite de pacientes no módulo', () => {
  it('ehLimiteDePacientes reconhece o erro real do banco, cru e sanitizado', async () => {
    const A = await essencialNoLimite();
    const err = await novoPaciente(app.db, A.ctx).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).not.toBeNull();
    expect(ehLimiteDePacientes(err)).toBe(true); // o withTenant já devolve o DbError (a mensagem fica na cause)
    const cru = { name: 'DrizzleQueryError', message: 'Failed query: insert ...', cause: { code: 'P0001', severity: 'ERROR', message: 'limite de pacientes ativos do plano' } };
    expect(ehLimiteDePacientes(cru)).toBe(true);
    expect(ehLimiteDePacientes(sanitizarErroDeBanco(cru))).toBe(true);
  });
  it('outro P0001 e outros erros não contam', () => {
    expect(ehLimiteDePacientes(Object.assign(new Error('outra regra'), { code: 'P0001' }))).toBe(false);
    expect(ehLimiteDePacientes(Object.assign(new Error('limite de pacientes ativos do plano'), { code: '23514' }))).toBe(false);
    expect(ehLimiteDePacientes(null)).toBe(false);
    expect(ehLimiteDePacientes(new LimiteDePacientesError())).toBe(true);
  });
  it('a recepção recebe o aviso sem o caminho da nutricionista', () => {
    expect(mensagemDoLimite('nutri')).toBe(MENSAGEM_LIMITE_PACIENTES);
    expect(mensagemDoLimite('recepcao')).toBe(MENSAGEM_LIMITE_PACIENTES_RECEPCAO);
    expect(MENSAGEM_LIMITE_PACIENTES_RECEPCAO).toBe('O plano Essencial do consultório permite até 30 pacientes ativos. Fale com a nutricionista responsável para liberar uma vaga.');
  });
  it('LimiteDePacientesError leva a mensagem da tela', () => {
    expect(new LimiteDePacientesError().message).toBe(MENSAGEM_LIMITE_PACIENTES);
    expect(MENSAGEM_LIMITE_PACIENTES).toBe(
      'Seu plano Essencial permite até 30 pacientes ativos. Arquive um paciente para liberar uma vaga ou veja os planos em Configurações › Plano e cobrança.',
    );
  });
  it('pacientesAtivos conta só os ativos', async () => {
    const A = await novoTenant(app.db);
    await novoPaciente(app.db, A.ctx);
    await novoPaciente(app.db, A.ctx);
    await novoPaciente(app.db, A.ctx, { status: 'arquivado' });
    expect(await withTenant(A.ctx, (tx) => pacientesAtivos(tx, A.tenantId), app.db)).toBe(2);
  });
});
