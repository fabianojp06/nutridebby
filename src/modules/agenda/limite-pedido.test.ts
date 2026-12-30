import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { em, semanaToda, tenantAgenda } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { emailsNaFila, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../test/planos';
import { closeDb } from '@/db/client';
import { appointments, patients, publicBookingRequests, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { TEXTO_AGENDAMENTO_ONLINE_INDISPONIVEL } from '@/modules/planos/catalogo';
import { MENSAGEM_LIMITE_PACIENTES } from '@/modules/planos/limite';
import { TERMO_PACIENTE } from '@/modules/pacientes/termo-paciente';
import { confirmarCodigo, PublicoError, solicitarCodigo, type DepsPublico } from './agendamento-publico';
import { ConsultaError } from './consultas';
import { aceitarSolicitacao } from './solicitacoes';
import { randomToken, sha256 } from '@/lib/crypto';

/** Planos e Cobrança (E1-04, Review Focus 3): a pessoa nova no limite do Essencial, pelo pedido público e pela fila da nutricionista. */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});
const agora = em('2026-10-14', '10:00');
const r254 = () => Math.floor(Math.random() * 254) + 1;
const deps = (): DepsPublico => ({ db: app.db, agora, ip: `10.${r254()}.${r254()}.${r254()}`, verificarTurnstile: async () => 'ok', appUrl: 'http://localhost:3000' });

type Consultorio = TenantDeTeste & { slug: string; localId: string };
async function consultorio(estado: 'ativa' | 'isenta', ativos: number, confirmarPedidos = false): Promise<Consultorio> {
  const T = await novoTenant(app.db);
  const [t] = await app.db.update(tenants).set({ enderecoConsultorio: 'Rua das Flores, 10', agendamentoPublicoAtivo: true }).where(eq(tenants.id, T.tenantId)).returning();
  const localId = await semanaToda(app.db, T.ctx);
  if (estado === 'ativa') await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'essencial');
  const marca = randomUUID().slice(0, 8);
  await withTenant(
    T.ctx,
    (tx) =>
      tx.execute(sql`insert into patients (tenant_id, nome, data_nascimento, sexo, email)
        select ${T.tenantId}, 'Paciente ' || g, '1990-01-01', 'F', 'l' || g || '-' || ${marca} || '@ex.com' from generate_series(1, ${ativos}::int) g`),
    app.db,
  );
  if (confirmarPedidos) await withTenant(T.ctx, (tx) => tx.update(tenants).set({ agendaConfirmarPedidos: true }).where(eq(tenants.id, T.tenantId)), app.db);
  return { ...T, slug: t.slug, localId };
}
const pedido = (localId: string, email = `ana-${randomUUID().slice(0, 8)}@ex.com`) => ({
  nome: 'Ana Souza', email, telefone: '(11) 91234-5678', maiorDeIdade: true, aceitouTermo: true, termoVersao: '1.0', whatsapp: true,
  inicio: em('2026-10-16', '09:00').toISOString(), localId, turnstileToken: 'tok',
});
const codigoDe = async (email: string) => (await emailsNaFila('codigo_agendamento', email)).at(-1)!.codigo;
const pacientesCom = (T: TenantDeTeste, email: string) => withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.email, email)), app.db);
const consultasDoTenant = (T: TenantDeTeste) => withTenant(T.ctx, (tx) => tx.select().from(appointments), app.db);
const erro = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

describe('pedido público de pessoa nova no limite (Review Focus 3)', () => {
  it('confirmação desligada, 30 ativos: texto neutro ao público, nada gravado (nem paciente nem consulta)', async () => {
    const T = await consultorio('ativa', 30);
    const e = pedido(T.localId);
    const { pedido: token } = await solicitarCodigo(T.slug, e, deps());
    const err = await erro(confirmarCodigo(T.slug, { pedido: token, codigo: await codigoDe(e.email) }, deps()));
    expect(err).toBeInstanceOf(PublicoError);
    expect(err).toMatchObject({ status: 409, erros: { geral: TEXTO_AGENDAMENTO_ONLINE_INDISPONIVEL } });
    expect(JSON.stringify((err as PublicoError).erros)).not.toMatch(/30|plano|Essencial|vaga/i);
    expect(await pacientesCom(T, e.email)).toEqual([]);
    expect(await consultasDoTenant(T)).toEqual([]);
  });

  it('com 30 ativos, quem já é paciente agenda normalmente', async () => {
    const T = await consultorio('ativa', 29);
    const ana = await novoPaciente(app.db, T.ctx); // o 30º
    const e = pedido(T.localId, ana.email);
    const { pedido: token } = await solicitarCodigo(T.slug, e, deps());
    expect(await confirmarCodigo(T.slug, { pedido: token, codigo: await codigoDe(e.email) }, deps())).toMatchObject({ estado: 'agendada' });
  });

  it('conta isenta com 31 ativos: a pessoa nova agenda (nada muda)', async () => {
    const T = await consultorio('isenta', 31);
    const e = pedido(T.localId);
    const { pedido: token } = await solicitarCodigo(T.slug, e, deps());
    expect(await confirmarCodigo(T.slug, { pedido: token, codigo: await codigoDe(e.email) }, deps())).toMatchObject({ estado: 'agendada' });
    expect(await pacientesCom(T, e.email)).toHaveLength(1);
  });
});

describe('aceitar pedido de pessoa nova no limite (nutricionista)', () => {
  async function aguardando(T: Consultorio) {
    const id = randomUUID();
    const email = `carla-${randomUUID().slice(0, 8)}@ex.com`;
    const verificadoEm = em('2026-10-14', '09:30');
    const inicio = em('2026-10-16', '09:00');
    await withTenant(
      T.ctx,
      (tx) =>
        tx.insert(publicBookingRequests).values({
          id, tenantId: T.tenantId, tokenHash: sha256(randomToken()), codigoHash: 'x', email, nome: 'Carla Dias', telefoneE164: '+5511912345678', whatsappOptin: false,
          inicio, fim: new Date(inicio.getTime() + 3_600_000), modalidade: 'presencial', localId: T.localId, termoVersao: TERMO_PACIENTE, ip: '198.51.100.7',
          expiraEm: new Date(verificadoEm.getTime() + 600_000), verificadoEm, aguardandoDesde: verificadoEm, createdAt: new Date(verificadoEm.getTime() - 60_000),
        }),
      app.db,
    );
    return { id, email };
  }
  const o = { db: app.db, agora, appUrl: 'http://localhost:3000' };

  it('30 ativos: ConsultaError com a mensagem do limite, nenhum paciente e o pedido continua aguardando', async () => {
    const T = await consultorio('ativa', 30, true);
    const p = await aguardando(T);
    const err = await erro(aceitarSolicitacao(T.ctx, tenantAgenda(T, { agendaConfirmarPedidos: true }), { tipo: 'pessoa_nova', id: p.id }, o));
    expect(err).toBeInstanceOf(ConsultaError);
    expect((err as ConsultaError).erros).toEqual({ geral: MENSAGEM_LIMITE_PACIENTES });
    expect(await pacientesCom(T, p.email)).toEqual([]);
    const [r] = await withTenant(T.ctx, (tx) => tx.select().from(publicBookingRequests).where(eq(publicBookingRequests.id, p.id)), app.db);
    expect(r).toMatchObject({ resolvidoEm: null, concluidoEm: null });
  });

  it('conta isenta com 31 ativos: o aceite passa', async () => {
    const T = await consultorio('isenta', 31, true);
    const p = await aguardando(T);
    await aceitarSolicitacao(T.ctx, tenantAgenda(T, { agendaConfirmarPedidos: true }), { tipo: 'pessoa_nova', id: p.id }, o);
    expect(await pacientesCom(T, p.email)).toHaveLength(1);
  });
});
