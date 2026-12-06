import { afterAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoTenant } from '../../../test/pacientes';
import { relatorioPendente, tarefaDe } from '../../../test/bia';
import { geracaoNoBanco, pacienteAutorizado, tarefaNoBanco } from '../../../test/ia';
import { closeDb, type Tx } from '@/db/client';
import { iaGastoPlataforma, iaGeracoesModelos, iaTarefas, iaUso, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { desativarIa } from './ativacao';
import { encerrarImportacao, travarImportacao } from './bioimpedancia/conferencia';
import { registrarRetiradaPelaNutri } from './autorizacao';
import { cancelarGeracoes, cancelarTarefas } from './cancelar';
import { FUSO_DA_PLATAFORMA, mesNoFuso, reservar } from './cota';
import { expirarTarefasDoTenant } from './leitura-job';
import { expirarGeracoesDoTenant } from './modelos-job';

/**
 * Revisão final do Plano 11 (Important "deadlock" e Minors 10 e 11): ciclos de travas entre a equipe, o worker e a
 * varredura. Cada teste para uma transação no ponto exato da corrida (a linha travada, antes da escrita), espera a
 * outra ficar bloqueada por ela (pg_blocking_pids) e então solta. Com a ordem de travas errada, o Postgres aborta uma
 * das duas com 40P01 (deadlock_timeout de 1 s); com a certa, as duas terminam.
 */
const app = makeDb(inject('appDatabaseUrl'));
const dono = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await dono.pool.end();
});

const agora = new Date(Math.floor(Date.now() / 1000) * 1000);
const codigo = (e: unknown) => ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string })).code;

function sinal() {
  let soltar!: () => void;
  const solto = new Promise<void>((r) => (soltar = r));
  return { solto, soltar };
}

/** Espera alguma sessão ficar bloqueada pela sessão `pid` (até 10 s). */
async function esperarBloqueadoPor(pid: number): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const r = await dono.db.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where ${pid}::int = any(pg_blocking_pids(pid))`);
    if (r.rows[0].n > 0) return;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw new Error('a outra transação não chegou a esperar');
}

/** Abre uma transação, roda `antes` (as travas), avisa o pid e espera `solto` para rodar `depois` (a escrita). */
async function parada(ctx: TenantContext, antes: (tx: Tx) => Promise<unknown>, depois: (tx: Tx) => Promise<unknown>) {
  const s = sinal();
  let avisar!: (pid: number) => void;
  const pid = new Promise<number>((r) => (avisar = r));
  const fim = withTenant(
    ctx,
    async (tx) => {
      await antes(tx);
      const r = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      avisar(r.rows[0].pid);
      await s.solto;
      await depois(tx);
    },
    app.db,
  );
  return { pid: await pid, soltar: s.soltar, fim };
}

describe('Plano 11 — ordem de travas sem ciclo (revisão final)', () => {
  it('worker no passo 1 (tarefa travada, antes do UPDATE auditado) × retirada pela nutricionista: as duas terminam, sem 40P01', async () => {
    const T = await novoTenant(app.db);
    const p = await pacienteAutorizado(app.db, T.ctx);
    const id = await tarefaNoBanco(app.db, T.ctx, p.id, null);
    // o passo 1 de processarTarefaIA: SELECT … FOR UPDATE da tarefa e, depois, o UPDATE para "processando" (gatilho de
    // auditoria → INSERT em audit_log → FK para tenants, que pede FOR KEY SHARE na linha do tenant)
    const worker = await parada(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, id)).for('update'),
      (tx) => tx.update(iaTarefas).set({ status: 'processando', iniciadoEm: agora, tentativas: 1, updatedAt: agora }).where(eq(iaTarefas.id, id)),
    );
    // a nutricionista (Plano 14A, US-109): paciente → (evento retirou) → tenant → cancelarTarefas, que espera a tarefa
    // travada pelo worker
    const retirada = registrarRetiradaPelaNutri(T.ctx, p.id, { db: app.db, agora });
    await esperarBloqueadoPor(worker.pid);
    worker.soltar();
    const r = await Promise.allSettled([worker.fim, retirada]);
    expect(r.map((x) => (x.status === 'rejected' ? codigo(x.reason) : 'ok'))).toEqual(['ok', 'ok']);
    // o worker confirmou "processando" antes: o cancelamento não a pega (o portão do envio recusa depois — sem autorização)
    const [t] = await withTenant(T.ctx, (tx) => tx.select({ status: iaTarefas.status }).from(iaTarefas).where(eq(iaTarefas.id, id)), app.db);
    expect(t.status).toBe('processando');
  });

  it('code review do PR #23 (item 7): cancelarTarefas trava o próprio tenant — espera o portão do envio (tenant FOR SHARE) antes de mexer nas tarefas', async () => {
    const T = await novoTenant(app.db);
    const p = await pacienteAutorizado(app.db, T.ctx);
    const pronta = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'pronta', expiraEm: new Date(agora.getTime() + 86_400_000), resultado: { versao: 1, dataColeta: null, linhas: [], descartadas: 0 } });
    const portao = await parada(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) => tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, T.tenantId)).for('share'),
      async () => undefined,
    );
    const cancela = withTenant(T.ctx, (tx) => cancelarTarefas(tx, { tenantId: T.tenantId, patientId: p.id, agora }), app.db);
    await esperarBloqueadoPor(portao.pid);
    portao.soltar();
    const r = await Promise.allSettled([portao.fim, cancela]);
    expect(r.map((x) => (x.status === 'rejected' ? codigo(x.reason) : 'ok'))).toEqual(['ok', 'ok']);
    expect(r[1].status === 'fulfilled' && r[1].value).toBe(1);
    const [t] = await withTenant(T.ctx, (tx) => tx.select({ status: iaTarefas.status }).from(iaTarefas).where(eq(iaTarefas.id, pronta)), app.db);
    expect(t.status).toBe('cancelada');
  });

  it('varredura × cancelamento: a varredura trava todas as tarefas antes do contador da plataforma (sem ciclo tarefa ↔ plataforma)', async () => {
    const T = await novoTenant(app.db);
    const p = await pacienteAutorizado(app.db, T.ctx);
    const velho = new Date(agora.getTime() - 60 * 60_000);
    // uma esquecida na fila (com reserva: o estorno vai ao contador da plataforma) e uma pronta vencida
    const esquecida = await tarefaNoBanco(app.db, T.ctx, p.id, null, { criadoEm: velho });
    await withTenant(T.ctx, (tx) => reservar(tx, { tenantId: T.tenantId, tarefaId: esquecida, tipo: 'leitura_exame', modelo: 'claude-opus-5-5', promptVersao: 'teste', microUsd: 1, agora, tetoGlobalMicroUsd: Number.MAX_SAFE_INTEGER }), app.db);
    const vencida = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'pronta', expiraEm: velho, resultado: { versao: 1, dataColeta: null, linhas: [], descartadas: 0 } });
    const mes = mesNoFuso(agora, FUSO_DA_PLATAFORMA);
    // quem cancela (cancelarTarefas): já travou a pronta e vai estornar (linha do mês da plataforma)
    const cancela = await parada(
      T.ctx,
      (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, vencida)).for('update'),
      (tx) => tx.update(iaGastoPlataforma).set({ updatedAt: agora }).where(eq(iaGastoPlataforma.mes, mes)),
    );
    const varredura = withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => expirarTarefasDoTenant(tx, agora, 'teste'), app.db);
    await esperarBloqueadoPor(cancela.pid);
    cancela.soltar();
    const r = await Promise.allSettled([cancela.fim, varredura]);
    expect(r.map((x) => (x.status === 'rejected' ? codigo(x.reason) : 'ok'))).toEqual(['ok', 'ok']);
    expect(r[1].status === 'fulfilled' && r[1].value).toEqual({ interrompidas: 1, expiradas: 1, canceladas: 0 });
  });
});

describe('Plano 14B — ordem de travas das gerações de modelos (revisão da T4)', () => {
  it('"Desativar" × varredura das gerações: a varredura trava o tenant antes das gerações e espera o desativar (sem ciclo geração ↔ plataforma)', async () => {
    const T = await novoTenant(app.db);
    const p = await pacienteAutorizado(app.db, T.ctx);
    // uma tarefa na fila (o estorno do desativar trava a linha do mês da plataforma) e uma geração esquecida na fila
    const tarefa = await tarefaNoBanco(app.db, T.ctx, p.id, null);
    await withTenant(T.ctx, (tx) => reservar(tx, { tenantId: T.tenantId, tarefaId: tarefa, tipo: 'leitura_exame', modelo: 'claude-opus-5-5', promptVersao: 'teste', microUsd: 1, agora, tetoGlobalMicroUsd: Number.MAX_SAFE_INTEGER }), app.db);
    const geracaoId = await geracaoNoBanco(app.db, T.ctx);
    await withTenant(T.ctx, (tx) => reservar(tx, { tenantId: T.tenantId, tarefaId: geracaoId, tipo: 'modelos_area', modelo: 'claude-sonnet-5-5', promptVersao: 'teste', microUsd: 1, agora, tetoGlobalMicroUsd: Number.MAX_SAFE_INTEGER }), app.db);
    // desativarIa: tenant (UPDATE) → cancelarTarefas (estorno: linha do mês da plataforma); para antes de cancelarGeracoes
    const desativa = await parada(
      T.ctx,
      async (tx) => {
        await tx.update(tenants).set({ iaAtivadaEm: null, updatedAt: agora }).where(eq(tenants.id, T.tenantId));
        expect(await cancelarTarefas(tx, { tenantId: T.tenantId, agora })).toBe(1);
      },
      (tx) => cancelarGeracoes(tx, { tenantId: T.tenantId, agora }),
    );
    // a varredura roda 31 min depois do pedido (criado_em é fixo): a geração na fila está esquecida
    const varredura = withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => expirarGeracoesDoTenant(tx, T.tenantId, new Date(agora.getTime() + 31 * 60_000)), app.db);
    await esperarBloqueadoPor(desativa.pid);
    desativa.soltar();
    const r = await Promise.allSettled([desativa.fim, varredura]);
    expect(r.map((x) => (x.status === 'rejected' ? codigo(x.reason) : 'ok'))).toEqual(['ok', 'ok']);
    // o desativar chegou primeiro ao tenant: cancelou a geração; a varredura não a encontra mais na fila
    expect(r[1].status === 'fulfilled' && r[1].value).toEqual({ interrompidas: 0 });
    const [g] = await withTenant(T.ctx, (tx) => tx.select({ status: iaGeracoesModelos.status }).from(iaGeracoesModelos).where(eq(iaGeracoesModelos.id, geracaoId)), app.db);
    expect(g.status).toBe('cancelada');
    const [u] = await withTenant(T.ctx, (tx) => tx.select({ situacao: iaUso.situacao }).from(iaUso).where(eq(iaUso.tarefaId, geracaoId)), app.db);
    expect(u.situacao).toBe('estornado');
  });
});

describe('Plano 21B (T3, RN-664): a ordem paciente → tenant → tarefa do relatório da balança', () => {
  it('"Remover" (o naMesmaTransacao: paciente → tenant → tarefa) × "Desativar a IA" (tenant → tarefas), nas duas ordens de chegada: as duas terminam, sem 40P01', async () => {
    for (const quemChegaPrimeiro of ['remover', 'desativar'] as const) {
      const T = await novoTenant(app.db);
      const p = await pacienteAutorizado(app.db, T.ctx);
      const r = await relatorioPendente(app.db, T.ctx, p.id, { status: 'pronta', extra: { resultado: { versao: 1, dataColeta: null, linhas: [], descartadas: 0 } as never } });
      const remover = (tx: Tx) =>
        tx
          .execute(sql`select 1 from patients where id = ${p.id} for update`)
          .then(() => travarImportacao(tx, { tenantId: T.tenantId, patientId: p.id, tarefaId: r.tarefaId }))
          .then((t) => encerrarImportacao(tx, t!, { agora, por: T.nutriId }));
      if (quemChegaPrimeiro === 'remover') {
        // o "Remover" já travou paciente, tenant e tarefa; o "Desativar" espera o tenant
        const a = await parada(T.ctx, (tx) => tx.execute(sql`select 1 from patients where id = ${p.id} for update`).then(() => tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, T.tenantId)).for('no key update')), remover);
        const b = desativarIa(T.ctx, { db: app.db, agora });
        await esperarBloqueadoPor(a.pid);
        a.soltar();
        const res = await Promise.allSettled([a.fim, b]);
        expect(res.map((x) => (x.status === 'rejected' ? codigo(x.reason) : 'ok'))).toEqual(['ok', 'ok']);
      } else {
        // o "Desativar" já travou o tenant; o "Remover" trava o paciente e espera o tenant
        const a = await parada(T.ctx, (tx) => tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, T.tenantId)).for('no key update'), async () => undefined);
        const b = withTenant(T.ctx, remover, app.db);
        await esperarBloqueadoPor(a.pid);
        a.soltar();
        const res = await Promise.allSettled([a.fim, b]);
        expect(res.map((x) => (x.status === 'rejected' ? codigo(x.reason) : 'ok'))).toEqual(['ok', 'ok']);
      }
      // o ponteiro nunca fica num estado que o CHECK recusa: a tarefa terminou sem relatório ou cancelada
      const t = await tarefaDe(app.db, T.ctx, r.tarefaId);
      expect(['cancelada', 'descartada']).toContain(t.status);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// PR 2 (T6 e T7): o "um dono só" nos caminhos reais — paciente → tenant → tarefa em todo lugar (revisão do PR 1, itens 3 e 4)
describe('Plano 21B (PR 2, RN-664): "Salvar", "Remover" e "Desativar a IA" com os serviços de verdade', () => {
  async function cena() {
    const { cenaDeBia, reservaDaTarefa } = await import('../../../test/bia');
    const { pdfDeTeste } = await import('../../../test/ia');
    const C = await cenaDeBia(app.db);
    const r = await relatorioPendente(app.db, C.T.ctx, C.p.id, { conteudo: await pdfDeTeste({ paginas: 1 }), status: 'falhou', extra: { erro: 'provedor_indisponivel' } });
    await reservaDaTarefa(app.db, C.T.ctx, r.tarefaId);
    return { C, ...r };
  }
  const FORM = { data: '2026-09-01', pesoKg: '81,2', alturaCm: '170', fase: 'adulto', metodo: 'bioimpedancia', bia_equipamento: 'Balança fictícia', bia_perc_gordura: '24,4' };
  const sinais = (res: PromiseSettledResult<unknown>[]) => res.map((x) => (x.status === 'rejected' ? (codigo(x.reason) ?? (x.reason as Error).name) : 'ok'));
  const semDono = async (T: Awaited<ReturnType<typeof cena>>['C']['T']) => {
    const r = await dono.pool.query(
      `select count(*)::int as n from stored_files s where s.tenant_id = $1 and s.tipo = 'avaliacao_laudo'
         and not exists (select 1 from anthropometry_files f where f.arquivo_path = s.caminho)
         and not exists (select 1 from ia_tarefas t where t.laudo_path = s.caminho)`,
      [T.tenantId],
    );
    const dois = await dono.pool.query(
      `select count(*)::int as n from stored_files s where s.tenant_id = $1 and s.tipo = 'avaliacao_laudo'
         and exists (select 1 from anthropometry_files f where f.arquivo_path = s.caminho)
         and exists (select 1 from ia_tarefas t where t.laudo_path = s.caminho)`,
      [T.tenantId],
    );
    return { semDono: r.rows[0].n as number, comDoisDonos: dois.rows[0].n as number };
  };

  it('"Salvar" com importação × "Desativar a IA", nas duas ordens: as duas terminam, sem deadlock e sem relatório sem dono', async () => {
    const { registrarAntropometria, entradaDoFormulario } = await import('@/modules/pacientes/antropometria');
    for (const primeiro of ['desativar', 'salvar'] as const) {
      const { C, tarefaId } = await cena();
      const salvar = () => registrarAntropometria(C.T.ctx, C.T.tenant, C.p.id, entradaDoFormulario(FORM), { db: app.db, now: agora, destino: 'teste', importacao: { tarefaId, iaCampos: [], anexarRelatorio: false } });
      if (primeiro === 'desativar') {
        // o "Desativar" já travou o tenant; o "Salvar" trava o paciente e espera o tenant
        const a = await parada(C.T.ctx, (tx) => tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, C.T.tenantId)).for('no key update'), async () => undefined);
        const b = salvar();
        await esperarBloqueadoPor(a.pid);
        a.soltar();
        expect(sinais(await Promise.allSettled([a.fim, b]))).toEqual(['ok', 'ok']);
      } else {
        const res = await Promise.allSettled([salvar(), desativarIa(C.T.ctx, { db: app.db, agora })]);
        expect(sinais(res)).toEqual(['ok', 'ok']);
      }
      expect(await semDono(C.T)).toEqual({ semDono: 0, comDoisDonos: 0 });
    }
  });

  it('"Remover" × "Salvar" do MESMO relatório (o paciente travado por uma terceira transação): serializam, um dono só, nenhum arquivo sem dono', async () => {
    const { registrarAntropometria, entradaDoFormulario } = await import('@/modules/pacientes/antropometria');
    const { removerRelatorio } = await import('./bioimpedancia/pedido');
    for (const quemChega of ['remover', 'salvar'] as const) {
      const { C, tarefaId } = await cena();
      const dataDir = (await import('node:os')).tmpdir();
      const trava = await parada(C.T.ctx, (tx) => tx.execute(sql`select 1 from patients where id = ${C.p.id} for update`), async () => undefined);
      const remover = () => removerRelatorio(C.T.ctx, C.p.id, tarefaId, { db: app.db, dataDir, agora });
      const salvar = () => registrarAntropometria(C.T.ctx, C.T.tenant, C.p.id, entradaDoFormulario(FORM), { db: app.db, now: agora, dataDir, destino: 'teste', importacao: { tarefaId, iaCampos: [], anexarRelatorio: true } });
      const fila = quemChega === 'remover' ? [remover(), salvar()] : [salvar(), remover()];
      await new Promise((r) => setTimeout(r, 300));
      await esperarBloqueadoPor(trava.pid);
      trava.soltar();
      expect(sinais(await Promise.allSettled([trava.fim, ...fila]))).toEqual(['ok', 'ok', 'ok']);
      expect(await semDono(C.T)).toEqual({ semDono: 0, comDoisDonos: 0 });
      const t = await tarefaDe(app.db, C.T.ctx, tarefaId);
      expect(t.laudoPath).toBeNull();
    }
  });
});
