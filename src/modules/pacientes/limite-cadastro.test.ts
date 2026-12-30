import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../test/planos';
import { closeDb } from '@/db/client';
import { patients } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { ehLimiteDePacientes, LimiteDePacientesError, MENSAGEM_LIMITE_PACIENTES, pacientesAtivos, MENSAGEM_LIMITE_PACIENTES_RECEPCAO } from '@/modules/planos/limite';
import { arquivarPaciente, desarquivarPaciente } from './lgpd';
import { criarPaciente, PacienteError } from './pacientes';

/** Planos e Cobrança (E1-04, Review Focus 2): os caminhos de cadastro e de desarquivar no limite de 30 ativos do Essencial. */
const app = makeDb(inject('appDatabaseUrl'));
const now = new Date('2026-10-01T15:00:00Z');
const deps = { db: app.db, now, appUrl: 'http://localhost:3000' };
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});

const ana = () => ({ nome: 'Ana Souza', dataNascimento: '1991-03-10', sexo: 'F', email: `ana-${randomUUID().slice(0, 8)}@ex.com`, telefone: '(11) 91234-5678', whatsappAutorizado: false });

async function comTrintaAtivos(estado: 'ativa' | 'isenta', n = 30) {
  const T = await novoTenant(app.db);
  if (estado === 'ativa') await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'essencial');
  const marca = randomUUID().slice(0, 8);
  await withTenant(
    T.ctx,
    (tx) =>
      tx.execute(sql`insert into patients (tenant_id, nome, data_nascimento, sexo, email)
        select ${T.tenantId}, 'Paciente ' || g, '1990-01-01', 'F', 'l' || g || '-' || ${marca} || '@ex.com' from generate_series(1, ${n}::int) g`),
    app.db,
  );
  return T;
}
const contar = (T: Awaited<ReturnType<typeof comTrintaAtivos>>) => withTenant(T.ctx, (tx) => pacientesAtivos(tx, T.tenantId), app.db);
const erroDe = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

describe('limite de 30 ativos do Essencial nos cadastros (E1-04)', () => {
  it('criarPaciente lança PacienteError com a mensagem do limite (nutricionista) e nada é gravado', async () => {
    const T = await comTrintaAtivos('ativa');
    const e = await erroDe(criarPaciente(T.ctx, T.tenant, ana(), deps));
    expect(e).toBeInstanceOf(PacienteError);
    expect((e as PacienteError).erros).toEqual({ geral: MENSAGEM_LIMITE_PACIENTES });
    expect(await contar(T)).toBe(30);
  });

  it('criarPaciente recusa também a recepção, com o aviso dela (sem o caminho de Plano e cobrança, que ela não abre)', async () => {
    const T = await comTrintaAtivos('ativa');
    const e = await erroDe(criarPaciente({ ...T.ctx, role: 'recepcao' }, T.tenant, ana(), deps));
    expect(e).toBeInstanceOf(PacienteError);
    expect((e as PacienteError).erros).toEqual({ geral: MENSAGEM_LIMITE_PACIENTES_RECEPCAO });
    expect(await contar(T)).toBe(30);
  });

  it('com 29 ativos o 30º entra', async () => {
    const T = await comTrintaAtivos('ativa', 29);
    await expect(criarPaciente(T.ctx, T.tenant, ana(), deps)).resolves.toMatchObject({ status: 'ativo' });
    expect(await contar(T)).toBe(30);
  });

  it('desarquivarPaciente lança LimiteDePacientesError com 30 ativos e o paciente continua arquivado (Review Focus 2)', async () => {
    const T = await comTrintaAtivos('ativa', 29);
    const x = await novoPaciente(app.db, T.ctx);
    await arquivarPaciente(T.ctx, x.id, app.db);
    await novoPaciente(app.db, T.ctx); // o 30º ocupa a vaga
    expect(await contar(T)).toBe(30);
    const e = await erroDe(desarquivarPaciente(T.ctx, x.id, app.db));
    expect(e).toBeInstanceOf(LimiteDePacientesError);
    expect(ehLimiteDePacientes(e)).toBe(true);
    expect((e as Error).message).toBe(MENSAGEM_LIMITE_PACIENTES);
    const [p] = await withTenant(T.ctx, (tx) => tx.select({ status: patients.status }).from(patients).where(eq(patients.id, x.id)), app.db);
    expect(p.status).toBe('arquivado');
  });

  it('desarquivar com vaga livre funciona', async () => {
    const T = await comTrintaAtivos('ativa', 28);
    const x = await novoPaciente(app.db, T.ctx);
    await arquivarPaciente(T.ctx, x.id, app.db);
    await expect(desarquivarPaciente(T.ctx, x.id, app.db)).resolves.toBeUndefined();
    expect(await contar(T)).toBe(29);
  });

  it('conta isenta com 31 ativos: criar e desarquivar passam (nada muda para as contas atuais)', async () => {
    const T = await comTrintaAtivos('isenta', 30);
    await expect(criarPaciente(T.ctx, T.tenant, ana(), deps)).resolves.toMatchObject({ status: 'ativo' });
    const x = await novoPaciente(app.db, T.ctx, { status: 'arquivado' });
    await expect(desarquivarPaciente(T.ctx, x.id, app.db)).resolves.toBeUndefined();
    expect(await contar(T)).toBe(32);
  });
});
