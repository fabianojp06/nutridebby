import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { consultaDireta } from '../../../../../../test/agenda';
import { makeDb } from '../../../../../../test/db';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../test/pacientes';
import { ASSINATURA_ISENTA } from '../../../../../../test/planos';

/**
 * Plano 27, Tarefa 3 (RN-539; spec §6.2): o bloco "Questionário pré-consulta" da página da consulta, um caso por estado —
 * os textos da spec, o formulário só na consulta futura sem envio, "Cancelar envio", "Ver respostas" e "Reenviar".
 */
vi.mock('server-only', () => ({}));
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useActionState: (_acao: unknown, inicial: unknown) => [inicial, () => {}, false],
}));
vi.mock('../../../pacientes/[id]/anamnese/questionarios/actions', () => ({ enviarQuestionarioAction: vi.fn(), cancelarEnvioAction: vi.fn(), reenviarAction: vi.fn() }));
vi.mock('@/components/confirmar-botao', () => ({ ConfirmarBotao: ({ mensagem, children }: { mensagem: string; children: string }) => `[ConfirmarBotao ${mensagem} | ${children}]` }));

const { QuestionarioDaConsulta } = await import('./questionario-da-consulta');
const { closeDb } = await import('@/db/client');
const { appointments } = await import('@/db/schema');
const { withTenant } = await import('@/db/tenant');
const { stopBoss } = await import('@/jobs/boss');
const { cancelarEnvio, enviarQuestionario } = await import('@/modules/questionarios/envios');
const { listarQuestionarios } = await import('@/modules/questionarios/modelos');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const FUSO = 'America/Sao_Paulo';
const DIA = 86_400_000;
const deps = { db: app.db, appUrl: 'https://nutri.exemplo.com' };
let seq = 0;
const consulta = (T: TenantDeTeste, patientId: string, dias: number, extra: Partial<typeof appointments.$inferInsert> = {}) =>
  consultaDireta(app.db, T.ctx, patientId, new Date(Date.now() + dias * DIA + ++seq * 2 * 3_600_000), 60, extra);
async function cenario() {
  const T = await novoTenant(app.db);
  const [m] = await listarQuestionarios(T.ctx, app.db);
  const p = await novoPaciente(app.db, T.ctx);
  return { T, p, modeloId: m.id };
}
const render = async (T: TenantDeTeste, consultaId: string, aviso?: string) => {
  const el = await QuestionarioDaConsulta({ ctx: T.ctx, fuso: FUSO, assinatura: ASSINATURA_ISENTA, consultaId, paciente: 'Ana Souza', aviso });
  return el ? renderToStaticMarkup(el) : '';
};
const responder = (T: TenantDeTeste, patientId: string, envioId: string) =>
  withTenant(ctxPaciente(T.tenantId, patientId), (tx) => tx.execute(sql`update questionario_envios set situacao = 'respondido', respostas = '{"x":"y"}'::jsonb, respondido_via = 'app' where id = ${envioId}`), app.db);
const DATA = String.raw`\d{2}/\d{2}/\d{4}`;

describe('bloco "Questionário pré-consulta" da consulta (RN-539)', () => {
  it('"Nenhum questionário enviado." com o formulário (só o modelo: a consulta é a da página)', async () => {
    const { T, p } = await cenario();
    const h = await render(T, await consulta(T, p.id, 3));
    expect(h).toMatch(/<section aria-labelledby="questionario-pre-consulta"/);
    expect(h).toContain('<h2 id="questionario-pre-consulta" tabindex="-1" class="text-lg font-semibold">Questionário pré-consulta</h2>');
    expect(h).toContain('<p>Nenhum questionário enviado.</p>');
    expect(h).toContain('<label for="questionario-modelo" class="block font-medium">Questionário</label>');
    expect(h).not.toContain('Sem consulta ligada');
    expect(h).toContain('>Enviar questionário</button>');
  });

  it('"Aguardando resposta · enviado em {data}" com "Cancelar envio"; o aviso do envio pelo `?questionario=enviado`', async () => {
    const { T, p, modeloId } = await cenario();
    const c = await consulta(T, p.id, 3);
    await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c }, deps);
    const h = await render(T, c, 'enviado');
    expect(h).toMatch(new RegExp(`<p>Aguardando resposta · enviado em ${DATA}</p>`));
    expect(h).toContain('[ConfirmarBotao Cancelar este envio? O link deixa de funcionar. | Cancelar envio]');
    expect(h).toContain('Questionário enviado. Ana recebe o link por e-mail e, se usar o app, um aviso no celular.');
    expect(h).not.toContain('>Enviar questionário</button>');
  });

  it('"Respondido em {data}" com "Ver respostas" (a tela do envio na ficha)', async () => {
    const { T, p, modeloId } = await cenario();
    const c = await consulta(T, p.id, 3);
    const { id } = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c }, deps);
    await responder(T, p.id, id);
    const h = await render(T, c);
    expect(h).toMatch(new RegExp(`<p>Respondido em ${DATA}</p>`));
    expect(h).toContain(`<a class="text-link underline" href="/painel/pacientes/${p.id}/anamnese/questionarios/${id}">Ver respostas</a>`);
  });

  it('"Vencido" e "Cancelado" com "Reenviar"', async () => {
    const { T, p, modeloId } = await cenario();
    const c = await consulta(T, p.id, 3);
    const { id } = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c }, deps);
    await cancelarEnvio(T.ctx, p.id, id, deps);
    const cancelado = await render(T, c, 'cancelado');
    expect(cancelado).toContain('<p>Cancelado</p>');
    expect(cancelado).toContain('>Reenviar</button>');
    expect(cancelado).toContain('Envio cancelado.');
    const c2 = await consulta(T, p.id, 4);
    const v = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c2 }, deps);
    await owner.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`update questionario_envios set situacao = 'expirado' where id = ${v.id}`);
    });
    const vencido = await render(T, c2);
    expect(vencido).toContain('<p>Vencido</p>');
    expect(vencido).toContain('>Reenviar</button>');
    expect(vencido).not.toContain('anamnese/questionarios#enviar');
  });

  it('"Vencido" e "Cancelado" numa consulta passada ou cancelada: sem "Reenviar"; o link para Anamnese › Questionários (#enviar)', async () => {
    const { T, p, modeloId } = await cenario();
    const ficha = `<p><a class="text-link underline" href="/painel/pacientes/${p.id}/anamnese/questionarios#enviar">Enviar questionário</a></p>`;
    const passar = (consultaId: string, envioId: string, situacao: 'expirado' | 'cancelado') =>
      owner.db.transaction(async (tx) => {
        await tx.execute(sql`set local session_replication_role = replica`);
        await tx.execute(sql`update appointments set inicio = inicio - interval '30 days', fim = fim - interval '30 days' where id = ${consultaId}`);
        await tx.execute(sql`update questionario_envios set situacao = ${situacao} where id = ${envioId}`);
      });
    // vencido: a consulta já passou
    const c1 = await consulta(T, p.id, 3);
    const v = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c1 }, deps);
    await passar(c1, v.id, 'expirado');
    const vencido = await render(T, c1);
    expect(vencido).toContain('<p>Vencido</p>');
    expect(vencido).not.toContain('>Reenviar</button>');
    expect(vencido).toContain(ficha);
    // cancelado numa consulta passada
    const c2 = await consulta(T, p.id, 4);
    const a = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c2 }, deps);
    await cancelarEnvio(T.ctx, p.id, a.id, deps);
    await passar(c2, a.id, 'cancelado');
    const passada = await render(T, c2);
    expect(passada).toContain('<p>Cancelado</p>');
    expect(passada).not.toContain('>Reenviar</button>');
    expect(passada).toContain(ficha);
    // consulta cancelada
    const c3 = await consulta(T, p.id, 5);
    const e = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c3 }, deps);
    await cancelarEnvio(T.ctx, p.id, e.id, deps);
    await withTenant(T.ctx, (tx) => tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() }).where(eq(appointments.id, c3)), app.db);
    const cancelada = await render(T, c3);
    expect(cancelada).toContain('<p>Cancelado</p>');
    expect(cancelada).not.toContain('>Reenviar</button>');
    expect(cancelada).not.toContain('>Enviar questionário</button>');
    expect(cancelada).toContain(ficha);
  });

  it('consulta passada, cancelada ou realizada: sem formulário', async () => {
    const { T, p } = await cenario();
    for (const c of [
      await consulta(T, p.id, -2),
      await consulta(T, p.id, 3, { status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() }),
      await consulta(T, p.id, -3, { status: 'realizada' }),
    ]) {
      const h = await render(T, c);
      expect(h, c).toContain('<p>Nenhum questionário enviado.</p>');
      expect(h, c).not.toContain('>Enviar questionário</button>');
    }
  });

  it('consulta nova de remarcação com o envio respondido da antiga: "Respondido para a consulta de {data}" com "Ver respostas"', async () => {
    const { T, p, modeloId } = await cenario();
    const antiga = await consulta(T, p.id, 2);
    const { id } = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: antiga }, deps);
    await responder(T, p.id, id);
    await withTenant(T.ctx, (tx) => tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'paciente', canceladaEm: new Date() }).where(eq(appointments.id, antiga)), app.db);
    const nova = await consulta(T, p.id, 6, { remarcadaDe: antiga });
    const h = await render(T, nova);
    expect(h).toMatch(new RegExp(`<p>Respondido para a consulta de ${DATA}</p>`));
    expect(h).toContain(`/anamnese/questionarios/${id}">Ver respostas</a>`);
    expect(h).not.toContain('>Enviar questionário</button>');
  });

  it('paciente sem e-mail: o texto da §6.2 no lugar do formulário; consulta de outro consultório → nada', async () => {
    const { T } = await cenario();
    const semEmail = await novoPaciente(app.db, T.ctx, { email: '' });
    const h = await render(T, await consulta(T, semEmail.id, 3));
    expect(h).toContain('<p>Cadastre o e-mail do paciente para enviar questionários.</p>');
    expect(h).not.toContain('>Enviar questionário</button>');
    const outro = await cenario();
    expect(await render(outro.T, await consulta(T, semEmail.id, 5))).toBe('');
  });
});

describe('prefetch (revisão da T3, feita na T4)', () => {
  it('guarda de fonte: os links para a tela do envio (lista da ficha e "Ver respostas" do bloco) têm prefetch={false} — o destino grava auditRead', () => {
    const arquivos = ['src/app/painel/pacientes/[id]/anamnese/questionarios/page.tsx', 'src/app/painel/agenda/consultas/[id]/questionario-da-consulta.tsx'];
    const links = arquivos.flatMap((f) =>
      (readFileSync(path.resolve(f), 'utf8').match(/<Link\b[^>]*>/g) ?? []).filter((l) => l.includes('${base}/${e.id}') || l.includes('respostas(')).map((l) => [f, l] as const),
    );
    expect(links.length).toBe(4); // dois na lista (tabela e cartões) e dois no bloco (respondido e respondido na remarcada)
    for (const [f, l] of links) expect(l, f).toContain('prefetch={false}');
  });
});

describe('plano do consultório (Planos e Cobrança, E1-03/E1-05)', () => {
  it('ativa/essencial: o bloco vira o convite, sem ler nem mostrar o envio da consulta', async () => {
    const { T, p, modeloId } = await cenario();
    const c = await consulta(T, p.id, 3);
    await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c }, deps);
    const el = await QuestionarioDaConsulta({ ctx: T.ctx, fuso: FUSO, assinatura: { plano: 'essencial', assinaturaEstado: 'ativa' }, consultaId: c, paciente: 'Ana Souza', aviso: undefined });
    const h = renderToStaticMarkup(el);
    expect(h).toContain('Este recurso faz parte do plano Consultório');
    expect(h).not.toContain('Aguardando resposta');
    expect(h).not.toContain('Cancelar envio');
  });
});
