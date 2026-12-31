import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { envioDireto, leiturasDo } from '../../../test/questionarios';
import { anamneses, questionarioEnvios, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { Pergunta, Resposta, TipoPergunta } from '@/modules/pacientes/anamnese-tipos';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { alergiasRegistradas } from './alergias';

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const pergunta = (rotulo: string, tipo: TipoPergunta = 'texto_curto'): Pergunta => ({ id: randomUUID(), tipo, rotulo, obrigatoria: false });
const ALERGIA = pergunta('Alergias/intolerâncias', 'texto_longo');

async function cenario() {
  const T = await novoTenant(app.db);
  const p = await novoPaciente(app.db, T.ctx);
  return { T, id: p.id };
}

async function anamnese(T: TenantDeTeste, patientId: string, data: string, itens: [Pergunta, Resposta | undefined][]) {
  const [a] = await withTenant(
    T.ctx,
    (tx) =>
      tx
        .insert(anamneses)
        .values({
          tenantId: T.tenantId,
          patientId,
          templateSnapshot: { nome: 'Anamnese', perguntas: itens.map(([p]) => p) },
          respostas: Object.fromEntries(itens.flatMap(([p, r]) => (r === undefined ? [] : [[p.id, r]]))),
          data,
        })
        .returning({ id: anamneses.id }),
    app.db,
  );
  return a.id;
}

/** Envia e, com `respostas`, responde pela sessão do paciente (o `respondido_em` é do gatilho: agora). */
async function envio(T: TenantDeTeste, patientId: string, perguntas: Pergunta[], respostas?: Record<string, Resposta>) {
  const id = await envioDireto(app.db, T, patientId, { snapshot: { nome: 'Pré-consulta', perguntas } });
  if (respostas)
    await withTenant(
      ctxPaciente(T.tenantId, patientId),
      (tx) => tx.execute(sql`update questionario_envios set situacao = 'respondido', respostas = ${JSON.stringify(respostas)}::jsonb, respondido_via = 'app' where id = ${id}`),
      app.db,
    );
  return id;
}

const ler = (T: TenantDeTeste, patientId: string) => alergiasRegistradas(T.ctx, patientId, app.db);
const hoje = (T: TenantDeTeste) => hojeNoFuso(T.tenant.fuso);

describe('alergiasRegistradas (BB-09)', () => {
  it('acha na anamnese e no questionário respondido, pelo rótulo do snapshot, sem acento nem maiúscula; mais nova primeiro', async () => {
    const { T, id } = await cenario();
    const outra = pergunta('INTOLERANCIA à lactose?');
    await anamnese(T, id, '2020-05-10', [[ALERGIA, 'castanha de caju'], [pergunta('Usa remédio?'), 'dipirona']]);
    await anamnese(T, id, '2021-01-02', [[outra, 'sim, pouca'], [pergunta('Alérgico a algo?'), 'camarão']]);
    const q = pergunta('Tem alergia ou intolerância a algum alimento?');
    await envio(T, id, [q], { [q.id]: 'amendoim' });
    expect(await ler(T, id)).toEqual([
      { origem: 'questionario', data: hoje(T), pergunta: q.rotulo, resposta: 'amendoim' },
      { origem: 'anamnese', data: '2021-01-02', pergunta: outra.rotulo, resposta: 'sim, pouca' },
      { origem: 'anamnese', data: '2021-01-02', pergunta: 'Alérgico a algo?', resposta: 'camarão' },
      { origem: 'anamnese', data: '2020-05-10', pergunta: ALERGIA.rotulo, resposta: 'castanha de caju' },
    ]);
  });

  it('a anamnese antiga com a pergunta aparece mesmo com uma nova sem ela', async () => {
    const { T, id } = await cenario();
    await anamnese(T, id, '2019-03-01', [[ALERGIA, 'ovo']]);
    await anamnese(T, id, '2024-03-01', [[pergunta('Objetivo'), 'emagrecer']]);
    expect(await ler(T, id)).toEqual([{ origem: 'anamnese', data: '2019-03-01', pergunta: ALERGIA.rotulo, resposta: 'ovo' }]);
  });

  it('todo tipo de resposta não vazia aparece; "não" é resposta; vazio fica fora', async () => {
    const { T, id } = await cenario();
    const p = (n: string, tipo: TipoPergunta) => pergunta(`Alergia ${n}`, tipo);
    await anamnese(T, id, '2022-01-01', [
      [p('nao', 'sim_nao'), false],
      [p('sim', 'sim_nao'), true],
      [p('varias', 'multipla_escolha'), ['Leite', 'Ovo']],
      [p('uma', 'escolha_unica'), 'Glúten'],
      [p('zero', 'numero'), 0],
      [p('quantas', 'numero'), 1.5],
      [p('desde', 'data'), '2010-02-03'],
      [p('solta', 'multipla_escolha'), 'Soja'],
      [p('estranha', 'texto_curto'), { item: 'kiwi' } as unknown as Resposta],
      [p('vazia', 'texto_longo'), ''],
      [p('brancos', 'texto_longo'), '  \n '],
      [p('lista vazia', 'multipla_escolha'), []],
      [p('sem resposta', 'texto_curto'), undefined],
    ]);
    expect((await ler(T, id)).map((x) => [x.pergunta.slice(8), x.resposta])).toEqual([
      ['nao', 'Não'],
      ['sim', 'Sim'],
      ['varias', 'Leite, Ovo'],
      ['uma', 'Glúten'],
      ['zero', '0'],
      ['quantas', '1,5'],
      ['desde', '03/02/2010'],
      ['solta', 'Soja'],
      ['estranha', '{"item":"kiwi"}'],
    ]);
  });

  it('questionário não respondido não entra; a data da resposta é o dia no fuso do consultório', async () => {
    const { T, id } = await cenario();
    // um fuso cujo dia, agora, é diferente do dia UTC
    const fuso = new Date().getUTCHours() >= 10 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago';
    await owner.db.update(tenants).set({ fuso }).where(eq(tenants.id, T.tenantId));
    await envio(T, id, [ALERGIA]);
    expect(await ler(T, id)).toEqual([]);
    const envioId = await envio(T, id, [ALERGIA], { [ALERGIA.id]: 'mel' });
    const [e] = await owner.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.id, envioId));
    const [r] = await ler(T, id);
    expect(r.data).toBe(hojeNoFuso(fuso, e.respondidoEm!));
    expect(r.data).not.toBe(e.respondidoEm!.toISOString().slice(0, 10));
  });

  it('resposta copiada do questionário para a anamnese e igual aparece uma vez; corrigida na anamnese, aparecem as duas', async () => {
    const { T, id } = await cenario();
    const outra = pergunta('Intolerância');
    const envioId = await envio(T, id, [ALERGIA, outra], { [ALERGIA.id]: 'peixe ', [outra.id]: 'lactose' });
    const anamneseId = await anamnese(T, id, '2023-04-05', [[ALERGIA, 'peixe'], [outra, 'lactose e frutose']]);
    await withTenant(T.ctx, (tx) => tx.update(questionarioEnvios).set({ anamneseId }).where(eq(questionarioEnvios.id, envioId)), app.db);
    expect(await ler(T, id)).toEqual([
      { origem: 'questionario', data: hoje(T), pergunta: outra.rotulo, resposta: 'lactose' },
      { origem: 'anamnese', data: '2023-04-05', pergunta: ALERGIA.rotulo, resposta: 'peixe' },
      { origem: 'anamnese', data: '2023-04-05', pergunta: outra.rotulo, resposta: 'lactose e frutose' },
    ]);
  });

  it('a mesma resposta sem vínculo de cópia aparece nas duas origens', async () => {
    const { T, id } = await cenario();
    await envio(T, id, [ALERGIA], { [ALERGIA.id]: 'ovo' });
    await anamnese(T, id, '2023-04-05', [[ALERGIA, 'ovo']]);
    expect((await ler(T, id)).map((x) => x.origem)).toEqual(['questionario', 'anamnese']);
  });

  it('paciente de outro consultório ou id inválido → []', async () => {
    const { T, id } = await cenario();
    await anamnese(T, id, '2022-01-01', [[ALERGIA, 'ovo']]);
    await envio(T, id, [ALERGIA], { [ALERGIA.id]: 'mel' });
    const B = await novoTenant(app.db);
    expect(await ler(B, id)).toEqual([]);
    expect(await ler(T, 'x')).toEqual([]);
    expect(await leiturasDo(owner.db, id)).not.toContainEqual(expect.objectContaining({ ator: B.nutriId }));
  });

  it('só a sessão da nutricionista', async () => {
    const { T, id } = await cenario();
    for (const ctx of [{ ...T.ctx, role: 'recepcao' as const }, ctxPaciente(T.tenantId, id)]) {
      await expect(alergiasRegistradas(ctx, id, app.db)).rejects.toThrow('só a sessão nutri');
    }
  });

  it('leitura auditada de cada origem com linha lida, mesmo sem pergunta de alergia; sem linha, nada', async () => {
    const { T, id } = await cenario();
    const lidas = async () => (await leiturasDo(owner.db, id)).filter((l) => l.entidade !== 'patients').map((l) => [l.entidade, l.ator]);
    await ler(T, id);
    expect(await lidas()).toEqual([]);
    await anamnese(T, id, '2022-01-01', [[pergunta('Objetivo'), 'x']]);
    await ler(T, id);
    expect(await lidas()).toEqual([['anamnese', T.nutriId]]);
    await envio(T, id, [ALERGIA], { [ALERGIA.id]: 'mel' });
    await ler(T, id);
    expect((await lidas()).slice(1).sort()).toEqual([['anamnese', T.nutriId], ['questionario', T.nutriId]]);
  });
});
