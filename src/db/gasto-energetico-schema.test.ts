import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import { makeDb } from '../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../test/pacientes';
import { withTenant, type TenantContext } from '@/db/tenant';

/**
 * Plano 21 (spec §9.4, RN-358 a RN-366, AF-D56, AF-D62): o gasto energético no banco — colunas e CHECKs novos de
 * `energy_calcs` e o gatilho `energy_calcs_imutavel` (migration `gasto_energetico_2`). Tudo por SQL cru, com o papel do app:
 * é o que o banco garante sozinho, sem o serviço. A linha de antes do Plano 21 continua válida (expand, CS-335).
 */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

type Row = Record<string, unknown>;
const em = async (ctx: TenantContext, q: SQL): Promise<Row[]> => (await withTenant(ctx, (tx) => tx.execute(q), app.db)).rows as Row[];
const erro = (e: unknown) => {
  const x = e as { code?: string; constraint?: string; message?: string; cause?: { code?: string; constraint?: string; message?: string } };
  return { code: x.code ?? x.cause?.code, constraint: x.constraint ?? x.cause?.constraint, message: x.cause?.message ?? x.message ?? '' };
};
const checkViolado = (nome: string) => (e: unknown) => {
  const { code, constraint } = erro(e);
  return code === '23514' && constraint === nome;
};
const doGatilho = (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && /cálculo de gasto energético não muda/.test(message);
};
const lista = (vals: unknown[]) => sql.join(vals.map((v) => sql`${v}`), sql`, `);
const colunas = (nomes: string[]) => sql.join(nomes.map((n) => sql.identifier(n)), sql`, `);

type Cenario = TenantDeTeste & { p: string };
async function cenario(): Promise<Cenario> {
  const T = await novoTenant(app.db);
  return { ...T, p: (await novoPaciente(app.db, T.ctx)).id };
}

/** A linha de antes do Plano 21: só as colunas de hoje (os defaults cobrem as novas). */
const ANTIGA = { formula: 'mifflin', peso_kg: 60, altura_cm: 165, idade: 35, sexo: 'F', fator_atividade: 1.55, tmb: 1295.25, get: 2007.6375 };
const EER = { formula: 'eer_2005', peso_kg: 60, altura_cm: 165, idade: 35, sexo: 'F', fator_atividade: null, tmb: null, get: 2100.5, nivel_atividade: 'ativo' };
const calculo = (C: Cenario, v: Record<string, unknown>) => {
  const todas: Record<string, unknown> = { tenant_id: C.tenantId, patient_id: C.p, ...v };
  for (const k of Object.keys(todas)) if (todas[k] === undefined) delete todas[k];
  return em(C.ctx, sql`insert into energy_calcs (${colunas(Object.keys(todas))}) values (${lista(Object.values(todas))}) returning *`);
};

describe('Plano 21 (§9.4): energy_calcs — colunas e CHECKs do gasto 2', () => {
  it('a linha de antes do Plano 21 continua válida, com os defaults novos (expand)', async () => {
    const C = await cenario();
    const [r] = await calculo(C, ANTIGA);
    expect(r).toMatchObject({ peso_estimado: false, altura_estimada: false, atividades: [], versao_formula: 1, nivel_atividade: null, fase: null, energia_objetivo: null });
  });

  it('EER sem TMB e sem fator, com nível; as outras com TMB e fator (energy_calcs_eer_sem_tmb, _sem_fator, _nivel)', async () => {
    const C = await cenario();
    await calculo(C, EER);
    await expect(calculo(C, { ...EER, tmb: 1300 })).rejects.toSatisfy(checkViolado('energy_calcs_eer_sem_tmb'));
    await expect(calculo(C, { ...EER, fator_atividade: 1.5 })).rejects.toSatisfy(checkViolado('energy_calcs_eer_sem_fator'));
    await expect(calculo(C, { ...EER, nivel_atividade: null })).rejects.toSatisfy(checkViolado('energy_calcs_eer_nivel'));
    await expect(calculo(C, { ...EER, nivel_atividade: 'atleta' })).rejects.toSatisfy(checkViolado('energy_calcs_eer_nivel'));
    await expect(calculo(C, { ...ANTIGA, tmb: null })).rejects.toSatisfy(checkViolado('energy_calcs_eer_sem_tmb'));
    await expect(calculo(C, { ...ANTIGA, fator_atividade: null })).rejects.toSatisfy(checkViolado('energy_calcs_eer_sem_fator'));
    await expect(calculo(C, { ...ANTIGA, nivel_atividade: 'ativo' })).rejects.toSatisfy(checkViolado('energy_calcs_eer_nivel'));
    await expect(calculo(C, { ...ANTIGA, formula: 'x' })).rejects.toSatisfy(checkViolado('energy_calcs_formula_valida'));
    await expect(calculo(C, { ...ANTIGA, fator_atividade: 2.6 })).rejects.toSatisfy(checkViolado('energy_calcs_fator_faixa'));
  });

  it('EER aos 18 anos → energy_calcs_eer_idade; o idade >= 18 de hoje continua', async () => {
    const C = await cenario();
    await expect(calculo(C, { ...EER, idade: 18 })).rejects.toSatisfy(checkViolado('energy_calcs_eer_idade'));
    await calculo(C, { ...ANTIGA, idade: 18 });
    await expect(calculo(C, { ...ANTIGA, idade: 17 })).rejects.toSatisfy(checkViolado('energy_calcs_idade_adulto'));
  });

  it('Katch-McArdle exige MLG, método e a avaliação da MLG; as outras não aceitam (energy_calcs_mlg, _mlg_avaliacao)', async () => {
    const C = await cenario();
    const katch = { ...ANTIGA, formula: 'katch_mcardle', mlg_kg: 45.5, mlg_metodo: 'dobras', mlg_anthropometry_id: randomUUID() };
    await calculo(C, katch);
    await expect(calculo(C, { ...katch, mlg_kg: null })).rejects.toSatisfy(checkViolado('energy_calcs_mlg'));
    await expect(calculo(C, { ...katch, mlg_metodo: null })).rejects.toSatisfy(checkViolado('energy_calcs_mlg'));
    await expect(calculo(C, { ...katch, mlg_metodo: 'nenhum' })).rejects.toSatisfy(checkViolado('energy_calcs_mlg'));
    await expect(calculo(C, { ...katch, mlg_kg: 9.99 })).rejects.toSatisfy(checkViolado('energy_calcs_mlg'));
    await expect(calculo(C, { ...katch, mlg_anthropometry_id: null })).rejects.toSatisfy(checkViolado('energy_calcs_mlg_avaliacao'));
    await expect(calculo(C, { ...ANTIGA, mlg_kg: 45.5, mlg_metodo: 'dobras' })).rejects.toSatisfy(checkViolado('energy_calcs_mlg'));
    await expect(calculo(C, { ...ANTIGA, mlg_anthropometry_id: randomUUID() })).rejects.toSatisfy(checkViolado('energy_calcs_mlg_avaliacao'));
  });

  it('gestante só com eer_2005 e com a idade gestacional (energy_calcs_gestante_eer_2005, _gestacao_ig, _fase_valida)', async () => {
    const C = await cenario();
    await calculo(C, { ...EER, fase: 'gestante', idade_gestacional_dias: 140 });
    await expect(calculo(C, { ...ANTIGA, fase: 'gestante', idade_gestacional_dias: 140 })).rejects.toSatisfy(checkViolado('energy_calcs_gestante_eer_2005'));
    await expect(calculo(C, { ...EER, formula: 'eer_2023', fase: 'gestante', idade_gestacional_dias: 140 })).rejects.toSatisfy(checkViolado('energy_calcs_gestante_eer_2005'));
    await expect(calculo(C, { ...EER, fase: 'gestante' })).rejects.toSatisfy(checkViolado('energy_calcs_gestacao_ig'));
    await expect(calculo(C, { ...EER, fase: 'adulto', idade_gestacional_dias: 140 })).rejects.toSatisfy(checkViolado('energy_calcs_gestacao_ig'));
    await expect(calculo(C, { ...EER, fase: 'gestante', idade_gestacional_dias: 301 })).rejects.toSatisfy(checkViolado('energy_calcs_gestacao_ig'));
    await expect(calculo(C, { ...ANTIGA, fase: 'crianca' })).rejects.toSatisfy(checkViolado('energy_calcs_fase_valida'));
    await calculo(C, { ...ANTIGA, fase: 'idoso' });
  });

  it('injúria com motivo e fator juntos, nunca no EER (energy_calcs_injuria, _injuria_faixa)', async () => {
    const C = await cenario();
    await calculo(C, { ...ANTIGA, fator_injuria: 1.2, injuria_motivo: 'cirurgia_eletiva' });
    await expect(calculo(C, { ...ANTIGA, fator_injuria: 1.2 })).rejects.toSatisfy(checkViolado('energy_calcs_injuria'));
    await expect(calculo(C, { ...ANTIGA, injuria_motivo: 'sepse' })).rejects.toSatisfy(checkViolado('energy_calcs_injuria'));
    await expect(calculo(C, { ...EER, fator_injuria: 1.2, injuria_motivo: 'sepse' })).rejects.toSatisfy(checkViolado('energy_calcs_injuria'));
    await expect(calculo(C, { ...ANTIGA, fator_injuria: 2.6, injuria_motivo: 'sepse' })).rejects.toSatisfy(checkViolado('energy_calcs_injuria_faixa'));
  });

  it('objetivo pela metade → energy_calcs_objetivo; os três juntos passam', async () => {
    const C = await cenario();
    await calculo(C, { ...ANTIGA, peso_desejado_kg: 55, prazo_dias: 90, energia_objetivo: 1580.304 });
    await expect(calculo(C, { ...ANTIGA, peso_desejado_kg: 55 })).rejects.toSatisfy(checkViolado('energy_calcs_objetivo'));
    await expect(calculo(C, { ...ANTIGA, peso_desejado_kg: 55, prazo_dias: 90 })).rejects.toSatisfy(checkViolado('energy_calcs_objetivo'));
    await expect(calculo(C, { ...ANTIGA, energia_objetivo: 1500 })).rejects.toSatisfy(checkViolado('energy_calcs_objetivo'));
    await expect(calculo(C, { ...ANTIGA, peso_desejado_kg: 29, prazo_dias: 90, energia_objetivo: 1500 })).rejects.toSatisfy(checkViolado('energy_calcs_objetivo'));
    await expect(calculo(C, { ...ANTIGA, peso_desejado_kg: 55, prazo_dias: 6, energia_objetivo: 1500 })).rejects.toSatisfy(checkViolado('energy_calcs_objetivo'));
  });

  it('atividades: array de até 10 itens, vazio no EER (energy_calcs_atividades); versão >= 1', async () => {
    const C = await cenario();
    const uma = { id: 'caminhada_moderada', met: 3.5, minutosDia: 30, diasSemana: 5 };
    await calculo(C, { ...ANTIGA, atividades: sql`${JSON.stringify(Array(10).fill(uma))}::jsonb` });
    await expect(calculo(C, { ...ANTIGA, atividades: sql`${JSON.stringify(Array(11).fill(uma))}::jsonb` })).rejects.toSatisfy(checkViolado('energy_calcs_atividades'));
    await expect(calculo(C, { ...ANTIGA, atividades: sql`${JSON.stringify(uma)}::jsonb` })).rejects.toSatisfy(checkViolado('energy_calcs_atividades'));
    await expect(calculo(C, { ...EER, atividades: sql`${JSON.stringify([uma])}::jsonb` })).rejects.toSatisfy(checkViolado('energy_calcs_atividades'));
    await expect(calculo(C, { ...ANTIGA, versao_formula: 0 })).rejects.toSatisfy(checkViolado('energy_calcs_versao_formula_valida'));
  });

  it('energy_calcs_imutavel: UPDATE de qualquer coluna → 42501 (para a nutri e para o worker); UPDATE sem efeito passa', async () => {
    const C = await cenario();
    const [r] = await calculo(C, ANTIGA);
    const w: TenantContext = { tenantId: C.tenantId, role: 'worker' };
    for (const [coluna, valor] of [
      ['get', 1],
      ['tmb', 1],
      ['fator_atividade', 1.2],
      ['peso_kg', 61],
      ['peso_estimado', true],
      ['energia_objetivo', 1500],
      ['versao_formula', 2],
      ['created_at', new Date('2020-01-01T00:00:00Z')],
    ] as const) {
      for (const ctx of [C.ctx, w]) {
        await expect(em(ctx, sql`update energy_calcs set ${sql.identifier(coluna)} = ${valor} where id = ${r.id}`), `${ctx.role}: ${coluna}`).rejects.toSatisfy(doGatilho);
      }
    }
    expect(await em(C.ctx, sql`update energy_calcs set tenant_id = tenant_id, get = get where id = ${r.id} returning id`)).toHaveLength(1);
    const [depois] = await em(C.ctx, sql`select * from energy_calcs where id = ${r.id}`);
    expect(depois).toEqual(r);
  });

  it('DELETE continua só com a RLS: a nutri do tenant apaga (sem DELETE no código); a de outro tenant não vê', async () => {
    const C = await cenario();
    const B = await novoTenant(app.db);
    const [r] = await calculo(C, ANTIGA);
    expect(await em(B.ctx, sql`delete from energy_calcs where id = ${r.id} returning id`)).toHaveLength(0);
    expect(await em(C.ctx, sql`delete from energy_calcs where id = ${r.id} returning id`)).toHaveLength(1);
  });
});
