import { afterAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { comItem } from '../../../test/formulas';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { anthropometry, auditLog, energyCalcs } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { registrarAntropometria, entradaDoFormulario } from './antropometria';
import { MSG_CADASTRO_INCOMPLETO, PacienteNaoEncontradoError } from './base';
import { ATIVIDADES, calcularGasto, FATORES_INJURIA, FORMULAS, kcal, TETO_FATOR_COM_ATIVIDADES } from './formulas';
import { GastoError, listarCalculos, medidasRecentes, MSG_GASTO, salvarCalculo, ultimaComComposicao } from './gasto-energetico';

const app = makeDb(inject('appDatabaseUrl'));
const now = new Date('2026-10-01T15:00:00Z');
const deps = { db: app.db, now };
afterAll(() => app.pool.end());

const erros = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof GastoError) return e.erros;
    throw e;
  }
  throw new Error('esperava GastoError');
};

describe('gasto energético (US-014, RN-14)', () => {
  it('"Mifflin-St Jeor": paciente F, 35 anos, última antropometria 60 kg / 165 cm, fator 1,55 → TMB 1295, GET 2008', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx); // F, 1991-03-10 → 35 anos em 01/10/2026
    await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-09-15', pesoKg: '60', alturaCm: '165', protocolo: 'nenhum' }), deps);
    expect(await medidasRecentes(T.ctx, p.id, app.db)).toMatchObject({ pesoKg: 60, alturaCm: 165, pesoEstimado: false, alturaEstimada: false, fase: 'adulto', metodo: 'nenhum', percGordura: null });
    const r = await salvarCalculo(T.ctx, T.tenant, p.id, { formula: 'mifflin', pesoKg: '60', alturaCm: '165', fator: '1,55' }, deps);
    expect(r).toMatchObject({ tmb: 1295, get: 2008 });
    const [c] = await listarCalculos(T.ctx, p.id, app.db);
    expect(c).toMatchObject({ id: r.id, formula: 'mifflin', idade: 35, sexo: 'F', fatorAtividade: 1.55, tmb: 1295.25, get: 2007.6375 }); // sem arredondar (6 casas)
    const log = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(eq(auditLog.entidadeId, r.id)), app.db);
    expect(log[0]).toMatchObject({ acao: 'criar', entidade: 'gasto_energetico', actorUserId: T.nutriId });
  });

  it('"Fator inválido": 3,0 → "Fator de atividade deve estar entre 1,00 e 2,50"; peso e fórmula também são conferidos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { formula: 'mifflin', pesoKg: '60', alturaCm: '165', fator: '3,0' }, deps))).toEqual({
      fator: 'Fator de atividade deve estar entre 1,00 e 2,50',
    });
    // Review Focus 2 também no fator: lixo digitado vira a mensagem do campo, nunca NaN gravado
    for (const fator of ['1,5O', '', 'abc', '1,55 x']) {
      expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { formula: 'mifflin', pesoKg: '60', alturaCm: '165', fator }, deps)), fator).toEqual({
        fator: 'Fator de atividade deve estar entre 1,00 e 2,50',
      });
    }
    expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { formula: 'x', pesoKg: '0', alturaCm: '165', fator: '1,2' }, deps))).toEqual({
      formula: MSG_GASTO.formula,
      pesoKg: 'Peso deve estar entre 1 e 400 kg',
    });
    expect(await listarCalculos(T.ctx, p.id, app.db)).toEqual([]);
  });

  it('idade = anos completos na data do cálculo, no fuso do tenant', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { dataNascimento: '1991-10-02' }); // faz 35 em 02/10/2026
    await salvarCalculo(T.ctx, T.tenant, p.id, { formula: 'fao_oms', pesoKg: '60', alturaCm: '165', fator: '1' }, { db: app.db, now: new Date('2026-10-02T02:00:00Z') }); // 01/10 23h em SP
    await salvarCalculo(T.ctx, T.tenant, p.id, { formula: 'fao_oms', pesoKg: '60', alturaCm: '165', fator: '1' }, { db: app.db, now: new Date('2026-10-02T12:00:00Z') });
    expect((await listarCalculos(T.ctx, p.id, app.db)).map((c) => c.idade).sort()).toEqual([34, 35]);
  });

  it('cadastro incompleto não calcula; paciente de outro tenant = não encontrado', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const semCadastro = await novoPaciente(app.db, A.ctx, { origem: 'agendamento_publico', dataNascimento: null, sexo: null });
    expect(await erros(salvarCalculo(A.ctx, A.tenant, semCadastro.id, { formula: 'mifflin', pesoKg: '60', alturaCm: '165', fator: '1,2' }, deps))).toEqual({
      geral: MSG_CADASTRO_INCOMPLETO,
    });
    const deB = await novoPaciente(app.db, B.ctx);
    await expect(salvarCalculo(A.ctx, A.tenant, deB.id, { formula: 'mifflin', pesoKg: '60', alturaCm: '165', fator: '1,2' }, deps)).rejects.toBeInstanceOf(
      PacienteNaoEncontradoError,
    );
    expect(await medidasRecentes(A.ctx, deB.id, app.db)).toEqual({
      id: null,
      data: null,
      pesoKg: null,
      alturaCm: null,
      pesoEstimado: false,
      alturaEstimada: false,
      fase: null,
      idadeGestacionalDias: null,
      metodo: null,
      percGordura: null,
    });
  });

  it('menor de 18 anos (ou nascimento no futuro) não calcula, sem erro de banco', async () => {
    const T = await novoTenant(app.db);
    const novo = await novoPaciente(app.db, T.ctx, { dataNascimento: '2010-01-01' });
    expect(await erros(salvarCalculo(T.ctx, T.tenant, novo.id, { formula: 'harris_benedict', pesoKg: '60', alturaCm: '165', fator: '1,2' }, deps))).toEqual({
      geral: MSG_GASTO.menor,
    });
    expect(await listarCalculos(T.ctx, novo.id, app.db)).toEqual([]);
  });

  it('kcal da resposta = kcal da lista para o mesmo cálculo (sem arredondamento duplo)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await salvarCalculo(T.ctx, T.tenant, p.id, { formula: 'harris_benedict', pesoKg: '60,25', alturaCm: '165,5', fator: '1,4' }, deps);
    const [c] = await listarCalculos(T.ctx, p.id, app.db);
    expect(kcal(c.tmb!)).toBe(r.tmb);
    expect(kcal(c.get)).toBe(r.get);
  });
});

// ——— Plano 21 (T10): salvarCalculo 2, medidasRecentes 2 e ultimaComComposicao (RN-356 a RN-363, AF-D49) ———

type Avaliacao = Partial<typeof anthropometry.$inferInsert>;
async function avaliar(T: TenantDeTeste, patientId: string, v: Avaliacao): Promise<string> {
  const [a] = await withTenant(
    T.ctx,
    (tx) => tx.insert(anthropometry).values({ tenantId: T.tenantId, patientId, data: '2026-09-15', pesoKg: 60, alturaCm: 165, ...v }).returning({ id: anthropometry.id }),
    app.db,
  );
  return a.id;
}
const DOBRAS = { metodoComposicao: 'dobras', fase: 'adulto', protocolo: 'jp3', dobrasMm: { triceps: 12, suprailiaca: 14, coxa: 20 } } as const;
const linha = async (T: TenantDeTeste, id: string) => (await withTenant(T.ctx, (tx) => tx.select().from(energyCalcs).where(eq(energyCalcs.id, id)), app.db))[0];
const MIFFLIN = { formula: 'mifflin', pesoKg: '60', alturaCm: '165', fator: '1,55' };
const EER = { formula: 'eer_2005', pesoKg: '60', alturaCm: '165', nivel: 'ativo' };

describe('Plano 21 (T10): salvarCalculo 2', () => {
  it('cada fórmula validada grava com a versão e a avaliação das medidas; a não validada → "Fórmula indisponível." (CS-331)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const avaliacao = await avaliar(T, p.id, {});
    // as de TMB que não pedem MLG nem nível (a MLG e o EER têm testes próprios abaixo)
    const validadas = FORMULAS.filter((f) => f.validada && !f.daGetDireto && !f.entradas.includes('mlg'));
    expect(validadas.map((f) => f.id)).toEqual(['harris_benedict', 'mifflin', 'fao_oms', 'fao_oms_2001', 'tinsley_peso']);
    for (const f of validadas) {
      const r = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, formula: f.id }, deps);
      const c = await linha(T, r.id);
      expect(c, f.id).toMatchObject({ formula: f.id, versaoFormula: f.versao, anthropometryId: avaliacao, fase: 'adulto', nivelAtividade: null, mlgKg: null, atividades: [] });
      const esperado = calcularGasto(f.id, { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, mlgKg: null, nivel: null, fase: 'adulto', idadeGestacionalDias: null, imc: null }, { fator: 1.55, atividadesKcal: 0, injuria: null });
      if (!esperado.ok) throw new Error(f.id);
      expect(c.tmb, f.id).toBeCloseTo(esperado.tmb as number, 6); // gravado em 6 casas (RN-14)
      expect(r.objetivo).toBeNull();
    }
    // as não validadas (o Schofield com peso e altura e Henry e Rees, que aguarda conferência) e as que o formulário não manda por este caminho continuam recusadas
    const desligadas = FORMULAS.filter((f) => !f.validada).map((f) => f.id);
    expect(desligadas).toEqual(['schofield', 'henry_rees']);
    for (const id of desligadas) {
      expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, formula: id }, deps)), id).toEqual({ formula: MSG_GASTO.formulaIndisponivel });
    }
    // desligada de novo, a fórmula volta a ser recusada (CS-331)
    await comItem(FORMULAS, 'fao_oms_2001', { validada: false }, async () => {
      expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, formula: 'fao_oms_2001' }, deps))).toEqual({ formula: MSG_GASTO.formulaIndisponivel });
    });
    expect(await listarCalculos(T.ctx, p.id, app.db)).toHaveLength(validadas.length);
  });

  it('nível enviado numa fórmula que não é EER: salva e não grava o nível (CHECK energy_calcs_eer_nivel)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, nivel: 'ativo' }, deps);
    expect(await linha(T, r.id)).toMatchObject({ formula: 'mifflin', nivelAtividade: null, fatorAtividade: 1.55 });
  });

  it('EER (validada pelo comItem): grava tmb e fator nulos e o nível; nível obrigatório; 19 anos ou mais (RN-358)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const jovem = await novoPaciente(app.db, T.ctx, { dataNascimento: '2008-01-01' }); // 18 anos em 01/10/2026
    await comItem(FORMULAS, 'eer_2005', { validada: true }, async () => {
      const r = await salvarCalculo(T.ctx, T.tenant, p.id, EER, deps);
      expect(r.tmb).toBeNull();
      const c = await linha(T, r.id);
      expect(c).toMatchObject({ formula: 'eer_2005', tmb: null, fatorAtividade: null, nivelAtividade: 'ativo', atividades: [], fatorInjuria: null });
      const esperado = calcularGasto('eer_2005', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, mlgKg: null, nivel: 'ativo', fase: 'adulto', idadeGestacionalDias: null, imc: null }, { fator: null, atividadesKcal: 0, injuria: null });
      if (!esperado.ok) throw new Error('eer');
      expect(c.get).toBe(esperado.get);
      expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...EER, nivel: '' }, deps))).toEqual({ nivel: MSG_GASTO.escolhaNivel });
      expect(await erros(salvarCalculo(T.ctx, T.tenant, jovem.id, EER, deps))).toEqual({ formula: MSG_GASTO.precisa19Anos });
    });
  });

  it('T9-3: o EER recusa fator, atividades e injúria preenchidos com erro no campo (nunca ignora em silêncio)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await comItem(FORMULAS, 'eer_2005', { validada: true }, async () => {
      expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...EER, fator: '1,5' }, deps))).toEqual({ fator: MSG_GASTO.eerTotal });
      expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...EER, atividades: [{ id: 'caminhada_moderada', minutosDia: '30', diasSemana: '5' }] }, deps))).toEqual({
        atividades: MSG_GASTO.eerTotal,
      });
      expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...EER, injuria: { motivo: 'sepse', fator: '1,5' } }, deps))).toEqual({ injuria: MSG_GASTO.eerTotal });
      // campos vazios do formulário não são "preenchidos"
      const r = await salvarCalculo(T.ctx, T.tenant, p.id, { ...EER, fator: '', atividades: [], injuria: { motivo: '', fator: '' } }, deps);
      expect((await linha(T, r.id)).fatorAtividade).toBeNull();
    });
    expect(await listarCalculos(T.ctx, p.id, app.db)).toHaveLength(1);
  });

  it('MLG (RN-359): só da avaliação do próprio paciente com %G, calculada pelo servidor; o valor do formulário é ignorado', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx);
    const comG = await avaliar(T, p.id, { ...DOBRAS, data: '2026-09-01', pesoKg: 80, percGordura: 25 });
    const semG = await avaliar(T, p.id, { data: '2026-09-10' });
    const doOutro = await avaliar(T, outro.id, { ...DOBRAS, pesoKg: 70, percGordura: 20 });
    await comItem(FORMULAS, 'katch_mcardle', { validada: true }, async () => {
      const katch = { ...MIFFLIN, formula: 'katch_mcardle', mlgKg: '99' } as Parameters<typeof salvarCalculo>[3];
      for (const id of [doOutro, semG, 'nao-e-uuid', undefined]) {
        expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...katch, mlgAnthropometryId: id }, deps)), String(id)).toEqual({ mlg: MSG_GASTO.mlgInvalida });
      }
      const r = await salvarCalculo(T.ctx, T.tenant, p.id, { ...katch, mlgAnthropometryId: comG }, deps);
      const c = await linha(T, r.id);
      // 80 × (1 − 25/100) = 60 kg (o peso da avaliação da MLG, não o do formulário); 370 + 21,6 × 60 = 1666
      expect(c).toMatchObject({ mlgKg: 60, mlgMetodo: 'dobras', mlgAnthropometryId: comG, anthropometryId: semG, tmb: 1666 });
    });
    // RN-340: a MLG da avaliação com peso estimado marca o cálculo, mesmo com o peso do formulário medido
    const estimada = await avaliar(T, p.id, { ...DOBRAS, data: '2026-08-20', pesoKg: 70, pesoEstimado: true, percGordura: 20 });
    await comItem(FORMULAS, 'katch_mcardle', { validada: true }, async () => {
      const r = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, formula: 'katch_mcardle', mlgAnthropometryId: estimada }, deps);
      expect(await linha(T, r.id)).toMatchObject({ mlgKg: 56, mlgAnthropometryId: estimada, pesoEstimado: true });
    });
    // fórmula sem MLG: o id oculto não é gravado
    const r = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, mlgAnthropometryId: comG }, deps);
    expect(await linha(T, r.id)).toMatchObject({ mlgKg: null, mlgMetodo: null, mlgAnthropometryId: null });
  });

  it('marcas de estimado (RN-340, AF-D49): só quando o valor enviado é o da avaliação; trocar à mão limpa a marca', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await avaliar(T, p.id, { pesoKg: 70.4, alturaCm: 162.5, pesoEstimado: true, alturaEstimada: true, metodoComposicao: 'nenhum', fase: 'idoso' });
    const igual = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, pesoKg: '70,4', alturaCm: '162,5' }, deps);
    expect(await linha(T, igual.id)).toMatchObject({ pesoEstimado: true, alturaEstimada: true, fase: 'idoso' });
    const trocado = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, pesoKg: '71', alturaCm: '162,5' }, deps);
    expect(await linha(T, trocado.id)).toMatchObject({ pesoEstimado: false, alturaEstimada: true });
  });

  it('o anthropometryId do formulário só vale se for a avaliação mais recente; senão grava a mais recente', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const antiga = await avaliar(T, p.id, { data: '2026-08-01', pesoKg: 62, pesoEstimado: true });
    const recente = await avaliar(T, p.id, { data: '2026-09-01' });
    const r = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, pesoKg: '62', anthropometryId: antiga }, deps);
    expect(await linha(T, r.id)).toMatchObject({ anthropometryId: recente, pesoEstimado: false });
    const sem = await novoPaciente(app.db, T.ctx);
    const s = await salvarCalculo(T.ctx, T.tenant, sem.id, { ...MIFFLIN, anthropometryId: recente }, deps);
    expect(await linha(T, s.id)).toMatchObject({ anthropometryId: null, fase: null });
  });

  it('gestante (RN-362): só o eer_2005, com o acréscimo do trimestre (20 semanas → +340) e a fase gravada; Mifflin sem anthropometryId é recusada', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const g = await avaliar(T, p.id, { metodoComposicao: 'nenhum', fase: 'gestante', idadeGestacionalDias: 140, pesoPreGestacionalKg: 56 });
    expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, MIFFLIN, deps))).toEqual({ formula: MSG_GASTO.gestacaoNaoCalcula });
    await comItem(FORMULAS, 'eer_2023', { validada: true }, async () => {
      expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...EER, formula: 'eer_2023' }, deps))).toEqual({ formula: MSG_GASTO.gestacaoNaoCalcula });
    });
    await comItem(FORMULAS, 'eer_2005', { validada: true }, async () => {
      const r = await salvarCalculo(T.ctx, T.tenant, p.id, EER, deps);
      const c = await linha(T, r.id);
      const adulta = calcularGasto('eer_2005', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, mlgKg: null, nivel: 'ativo', fase: 'adulto', idadeGestacionalDias: null, imc: null }, { fator: null, atividadesKcal: 0, injuria: null });
      if (!adulta.ok) throw new Error('eer');
      expect(c).toMatchObject({ fase: 'gestante', idadeGestacionalDias: 140, anthropometryId: g, tmb: null });
      expect(c.get).toBeCloseTo(adulta.get + 340, 6);
    });
    expect(await listarCalculos(T.ctx, p.id, app.db)).toHaveLength(1);
  });

  it('energia para o objetivo (RN-363): gravada em 6 casas com o peso e o prazo; get continua o GET; os dois juntos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, objetivo: { pesoDesejadoKg: '55', prazoDias: '90' } }, deps);
    // 2007,6375 − (60 − 55) × 7.700 ÷ 90 = 1579,859722…
    expect(r).toMatchObject({ get: 2008, objetivo: 1580 });
    expect(await linha(T, r.id)).toMatchObject({ get: 2007.6375, pesoDesejadoKg: 55, prazoDias: 90, energiaObjetivo: 1579.859722 });
    expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, objetivo: { pesoDesejadoKg: '55', prazoDias: '' } }, deps))).toEqual({ objetivo: MSG_GASTO.objetivoJuntos });
    expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, objetivo: { pesoDesejadoKg: '20', prazoDias: '5' } }, deps))).toEqual({
      pesoDesejadoKg: MSG_GASTO.pesoDesejadoFaixa,
      prazoDias: MSG_GASTO.prazoFaixa,
    });
    const sem = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, objetivo: { pesoDesejadoKg: '', prazoDias: '' } }, deps);
    expect(await linha(T, sem.id)).toMatchObject({ energiaObjetivo: null, pesoDesejadoKg: null, prazoDias: null });
  });

  it('atividades (RN-360): só as validadas com o teto validado; MET do servidor; fator até o teto', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const caminhada = [{ id: 'caminhada_moderada', minutosDia: '30', diasSemana: '5', met: '99' }];
    // desligada, a atividade é recusada (lista fechada validada)
    await comItem(ATIVIDADES, 'caminhada_moderada', { validada: false }, async () => {
      expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, fator: '1,2', atividades: caminhada }, deps))).toEqual({ atividades: MSG_GASTO.atividadeIndisponivel });
    });
    await comItem(ATIVIDADES, 'caminhada_moderada', { validada: true }, async () => {
      // sem o teto validado, a seção não existe
      await comItem([TETO_FATOR_COM_ATIVIDADES], 'teto_fator_atividades', { validada: false }, async () => {
        expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, fator: '1,2', atividades: caminhada }, deps))).toEqual({ atividades: MSG_GASTO.atividadeIndisponivel });
      });
      await comItem([TETO_FATOR_COM_ATIVIDADES], 'teto_fator_atividades', { validada: true }, async () => {
        expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, fator: '1,55', atividades: caminhada }, deps))).toEqual({ fator: MSG_GASTO.fatorAcimaDoTeto('1,40') });
        expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, fator: '1,2', atividades: Array(11).fill(caminhada[0]) }, deps))).toEqual({ atividades: MSG_GASTO.ateDezAtividades });
        expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, fator: '1,2', atividades: [{ ...caminhada[0], minutosDia: '4', diasSemana: '8' }] }, deps))).toEqual({
          'atividades.0.minutosDia': MSG_GASTO.minutosFaixa,
          'atividades.0.diasSemana': MSG_GASTO.diasFaixa,
        });
        const r = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, fator: '1,2', atividades: caminhada }, deps);
        const c = await linha(T, r.id);
        // (3,5 − 1) × 60 × 0,5 × 5/7 = 53,571429 kcal/dia; GET = 1295,25 × 1,2 + 53,571429
        expect(c.atividades).toEqual([{ id: 'caminhada_moderada', met: 3.5, minutosDia: 30, diasSemana: 5 }]);
        expect(c.get).toBeCloseTo(1295.25 * 1.2 + 53.571429, 5);
      });
    });
  });

  it('injúria (RN-361): motivo validado e o fator na faixa do motivo', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, injuria: { motivo: 'sepse', fator: '1,5' } }, deps))).toEqual({ injuria: MSG_GASTO.motivoIndisponivel });
    expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, injuria: { motivo: 'x', fator: '1,5' } }, deps))).toEqual({ injuria: 'Motivo indisponível.' });
    await comItem(FATORES_INJURIA, 'sepse', { validada: true }, async () => {
      expect(await erros(salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, injuria: { motivo: 'sepse', fator: '1,9' } }, deps))).toEqual({ injuria: MSG_GASTO.injuriaFaixa('Sepse', '1,40', '1,80') });
      const r = await salvarCalculo(T.ctx, T.tenant, p.id, { ...MIFFLIN, injuria: { motivo: 'sepse', fator: '1,5' } }, deps);
      const c = await linha(T, r.id);
      expect(c).toMatchObject({ fatorInjuria: 1.5, injuriaMotivo: 'sepse' });
      expect(c.get).toBeCloseTo(1295.25 * 1.55 * 1.5, 6);
    });
  });
});

describe('Plano 21 (T10): medidasRecentes 2 e ultimaComComposicao', () => {
  it('medidasRecentes traz id, data, marcas, fase e idade gestacional, método e %G da mais recente', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await avaliar(T, p.id, { ...DOBRAS, data: '2026-08-01', percGordura: 22 });
    const g = await avaliar(T, p.id, { data: '2026-09-20', pesoKg: 64.2, pesoEstimado: true, metodoComposicao: 'bioimpedancia', fase: 'gestante', idadeGestacionalDias: 120, pesoPreGestacionalKg: 58, percGordura: 31, bioimpedancia: { perc_gordura: 31, equipamento: 'InBody 270' } });
    expect(await medidasRecentes(T.ctx, p.id, app.db)).toEqual({
      id: g,
      data: '2026-09-20',
      pesoKg: 64.2,
      alturaCm: 165,
      pesoEstimado: true,
      alturaEstimada: false,
      fase: 'gestante',
      idadeGestacionalDias: 120,
      metodo: 'bioimpedancia',
      percGordura: 31,
    });
  });

  it('ultimaComComposicao pula a mais recente sem %G; nada sem composição; outro tenant não vê', async () => {
    const T = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    expect(await ultimaComComposicao(T.ctx, p.id, app.db)).toBeNull();
    const comG = await avaliar(T, p.id, { ...DOBRAS, data: '2026-09-01', pesoKg: 80, percGordura: 25 });
    await avaliar(T, p.id, { data: '2026-09-15' });
    expect(await ultimaComComposicao(T.ctx, p.id, app.db)).toEqual({ id: comG, data: '2026-09-01', metodo: 'dobras', rotulo: expect.stringMatching(/Jackson/), mlgKg: 60 });
    expect(await ultimaComComposicao(B.ctx, p.id, app.db)).toBeNull();
  });
});
