import { afterAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { anthropometry, auditLog } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { AntropometriaError, entradaDoFormulario, excluirAntropometria, listarAntropometrias, MSG_ANTROPO, registrarAntropometria } from './antropometria';
import { calcularGordura, dobrasNormalizadas } from './formulas';
import { MSG_CADASTRO_INCOMPLETO, PacienteBloqueadoError, PacienteNaoEncontradoError } from './base';
import { MSG_ATENDIMENTO, registrarAtendimento } from './atendimentos';
import { comItem } from '../../../test/formulas';
import { calcularComposicao, PROTOCOLOS, WELTMAN } from './formulas-composicao';

const app = makeDb(inject('appDatabaseUrl'));
const now = new Date('2026-10-01T15:00:00Z');
const deps = { db: app.db, now };
afterAll(() => app.pool.end());

const entrada = (v: Record<string, string>) => entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '175', protocolo: 'nenhum', ...v });
const erros = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof AntropometriaError) return e.erros;
    throw e;
  }
  throw new Error('esperava AntropometriaError');
};

describe('registrarAntropometria (US-013)', () => {
  it('"IMC automático": 70 kg e 175 cm → 22,86 (coluna gerada no banco); circunferências com 1 casa; auditoria "criar"', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ circ_cintura: '80,25', circ_quadril: '98' }), deps);
    expect(r.aviso).toBeNull();
    const [a] = await listarAntropometrias(T.ctx, p.id, app.db);
    expect(a).toMatchObject({ id: r.id, pesoKg: 70, alturaCm: 175, imc: 22.86, protocolo: 'nenhum', percGordura: null, circunferencias: { cintura: 80.3, quadril: 98 } });
    const log = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(eq(auditLog.entidadeId, r.id)), app.db);
    expect(log[0]).toMatchObject({ acao: 'criar', entidade: 'antropometria', patientId: p.id, actorUserId: T.nutriId });
  });

  it('JP 3 dobras: homem 30 anos (15, 20, 15) → D 1,06432 e %G 15,08; mulher 35 anos (20, 20, 20) → %G 24,44', async () => {
    const T = await novoTenant(app.db);
    const homem = await novoPaciente(app.db, T.ctx, { sexo: 'M', dataNascimento: '1996-01-15' }); // 30 anos em 01/09/2026
    const r = await registrarAntropometria(T.ctx, T.tenant, homem.id, entrada({ protocolo: 'jp3', dobra_peitoral: '15', dobra_abdominal: '20', dobra_coxa: '15' }), deps);
    const [a] = await listarAntropometrias(T.ctx, homem.id, app.db);
    expect(a).toMatchObject({ id: r.id, densidade: 1.06432, percGordura: 15.08, dobrasMm: { peitoral: 15, abdominal: 20, coxa: 15 } });
    const mulher = await novoPaciente(app.db, T.ctx); // F, 1991-03-10 → 35 anos em 01/09/2026
    await registrarAntropometria(T.ctx, T.tenant, mulher.id, entrada({ protocolo: 'jp3', dobra_triceps: '20', dobra_suprailiaca: '20', dobra_coxa: '20' }), deps);
    expect((await listarAntropometrias(T.ctx, mulher.id, app.db))[0].percGordura).toBe(24.44);
  });

  it('"Dobra faltando": JP 7 sem a axilar média salva o resto, sem %G, com o aviso da spec', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const seis = { dobra_peitoral: '10', dobra_triceps: '12', dobra_subescapular: '14', dobra_abdominal: '20', dobra_suprailiaca: '15', dobra_coxa: '18' };
    const r = await registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ protocolo: 'jp7', ...seis, circ_braco_relaxado_d: '30' }), deps);
    expect(r.aviso).toBe('Preencha as 7 dobras para calcular o % de gordura');
    const [a] = await listarAntropometrias(T.ctx, p.id, app.db);
    expect(a).toMatchObject({ protocolo: 'jp7', percGordura: null, densidade: null, circunferencias: { braco_relaxado_d: 30 } });
    expect(Object.keys(a.dobrasMm)).toHaveLength(6);
  });

  it('"Valor fora da faixa" e números digitados do jeito brasileiro (Review Focus 2)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    for (const pesoKg of ['0', '500', '', '7O', '70,5 kg']) {
      expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ pesoKg }), deps)), pesoKg).toEqual({ pesoKg: 'Peso deve estar entre 1 e 400 kg' });
    }
    // Plano 21: `coxa` é legado (só leitura) e a dobra só é validada no método dobras (os dados dos outros métodos são descartados)
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ protocolo: 'jp3', alturaCm: '20', circ_coxa_d: '2', dobra_coxa: '150' }), deps))).toEqual({
      alturaCm: MSG_ANTROPO.altura,
      circ_coxa_d: MSG_ANTROPO.circunferencia,
      dobra_coxa: MSG_ANTROPO.dobra,
    });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ data: '2026-10-02' }), deps))).toEqual({ data: MSG_ANTROPO.futuro });
    expect(await listarAntropometrias(T.ctx, p.id, app.db)).toEqual([]); // nada foi salvo
    await registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ pesoKg: ' 70,5 ', alturaCm: '175.0' }), deps);
    expect((await listarAntropometrias(T.ctx, p.id, app.db))[0]).toMatchObject({ pesoKg: 70.5, alturaCm: 175 });
  });

  it('cadastro sem nascimento/sexo (agendamento público) salva as medidas e avisa para completar o cadastro', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { origem: 'agendamento_publico', dataNascimento: null, sexo: null });
    const r = await registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ protocolo: 'jp3', dobra_triceps: '20', dobra_suprailiaca: '20', dobra_coxa: '20' }), deps);
    expect(r.aviso).toBe(MSG_CADASTRO_INCOMPLETO);
  });

  it('paciente de outro tenant: "não encontrado" no serviço e FK composta no banco (Review Focus 4); bloqueado é só leitura', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const deB = await novoPaciente(app.db, B.ctx);
    await expect(registrarAntropometria(A.ctx, A.tenant, deB.id, entrada({}), deps)).rejects.toBeInstanceOf(PacienteNaoEncontradoError);
    const direto = withTenant(A.ctx, (tx) => tx.execute(sql`insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm) values (${A.tenantId}, ${deB.id}, '2026-09-01', 70, 175)`), app.db);
    await expect(direto).rejects.toSatisfy((e: unknown) => ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string })).code === '23503');
    const bloqueado = await novoPaciente(app.db, A.ctx, { status: 'bloqueado' });
    await expect(registrarAntropometria(A.ctx, A.tenant, bloqueado.id, entrada({}), deps)).rejects.toBeInstanceOf(PacienteBloqueadoError);
  });

  it('lista da mais recente para a mais antiga (auditada) e exclui só do próprio paciente', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx);
    const antiga = await registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ data: '2026-06-01' }), deps);
    const nova = await registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ data: '2026-09-01', pesoKg: '68' }), deps);
    expect((await listarAntropometrias(T.ctx, p.id, app.db)).map((a) => a.id)).toEqual([nova.id, antiga.id]);
    const leitura = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(eq(auditLog.acao, 'ler')), app.db);
    expect(leitura.some((l) => l.entidade === 'antropometria' && l.patientId === p.id)).toBe(true);
    expect(await excluirAntropometria(T.ctx, outro.id, antiga.id, { db: app.db })).toBe(false);
    expect(await excluirAntropometria(T.ctx, p.id, antiga.id, { db: app.db })).toBe(true);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.patientId, p.id)), app.db)).toHaveLength(1);
  });
});

describe('correções da rodada 1', () => {
  it('%G é calculado com as dobras arredondadas a 1 casa (o mesmo que a prévia) e difere do cálculo com o valor cru', async () => {
    const T = await novoTenant(app.db);
    const homem = await novoPaciente(app.db, T.ctx, { sexo: 'M', dataNascimento: '1996-01-15' });
    const cru = { peitoral: 15.25, abdominal: 20.25, coxa: 15.25 };
    const r = await registrarAntropometria(T.ctx, T.tenant, homem.id, entrada({ protocolo: 'jp3', dobra_peitoral: '15,25', dobra_abdominal: '20,25', dobra_coxa: '15,25' }), deps);
    const [a] = await listarAntropometrias(T.ctx, homem.id, app.db);
    const arred = calcularGordura('jp3', 'M', 30, dobrasNormalizadas(cru));
    const bruto = calcularGordura('jp3', 'M', 30, cru);
    if (!arred.ok || !bruto.ok) throw new Error('esperava ok');
    expect(arred.percGordura).not.toBe(bruto.percGordura);
    expect(a).toMatchObject({ id: r.id, percGordura: arred.percGordura, dobrasMm: { peitoral: 15.3, abdominal: 20.3, coxa: 15.3 } });
  });

  it('data da avaliação anterior ao nascimento: erro no campo data e nada salvo (T7-R1)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { sexo: 'M', dataNascimento: '1996-01-15' });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ data: '1996-01-14' }), deps))).toEqual({ data: 'A data não pode ser anterior à data de nascimento' });
    expect(await listarAntropometrias(T.ctx, p.id, app.db)).toEqual([]);
    await registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ data: '1996-01-15' }), deps); // no dia do nascimento vale
  });

  it('calcularGordura rejeita idade não finita', () => {
    for (const idade of [Number.NaN, Number.POSITIVE_INFINITY]) expect(() => calcularGordura('jp3', 'M', idade, {})).toThrow(RangeError);
  });

  it('dobrasNormalizadas: fora de 1–100 mm vira ausente', () => {
    expect(dobrasNormalizadas({ coxa: 0.9, triceps: 100.5, peitoral: 1, abdominal: Number.NaN })).toEqual({ peitoral: 1 });
  });
});

it('avaliação feita num atendimento fica ligada a ele; atendimento de outro paciente é recusado', async () => {
  const T = await novoTenant(app.db);
  const p = await novoPaciente(app.db, T.ctx);
  const outro = await novoPaciente(app.db, T.ctx);
  const { id: at } = await registrarAtendimento(T.ctx, T.tenant, p.id, { data: '2026-09-01', notasPrivadas: '', orientacoes: '' }, deps);
  const r = await registrarAntropometria(T.ctx, T.tenant, p.id, { ...entrada({}), consultationId: at }, deps);
  expect((await listarAntropometrias(T.ctx, p.id, app.db)).find((a) => a.id === r.id)?.consultationId).toBe(at);
  expect(await erros(registrarAntropometria(T.ctx, T.tenant, outro.id, { ...entrada({}), consultationId: at }, deps))).toEqual({ geral: MSG_ATENDIMENTO.naoEncontrado });
});

/** Plano 21 (T4): o formulário novo — método, fase, campos novos (RN-331 a RN-344). */
describe('registrarAntropometria (Plano 21)', () => {
  const nova = (v: Record<string, string>) => entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '165', fase: 'adulto', metodo: 'nenhum', ...v });
  const SETE = { dobra_peitoral: '10', dobra_axilar_media: '12', dobra_triceps: '15', dobra_subescapular: '14', dobra_abdominal: '20', dobra_suprailiaca: '16', dobra_coxa: '22' };
  const BIA = { bia_perc_gordura: '30,5', bia_equipamento: 'InBody 270', bia_jejum: 'sim', bia_massa_gorda_kg: '21,35', bia_massa_magra_kg: '48,65', bia_gordura_visceral_nivel: '7' };
  const WELT = { weltman_abdome_1: '88', weltman_abdome_2: '92,4' };
  const linha = async (T: Awaited<ReturnType<typeof novoTenant>>, id: string) =>
    (await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.id, id)), app.db))[0];

  it('dobras com JP 7 grava só o método escolhido: as dobras, o protocolo, a densidade e o %G; bioimpedância e Weltman digitados são descartados', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx); // F, 35 anos em 01/09/2026
    const r = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ metodo: 'dobras', protocolo: 'jp7', ...SETE, ...BIA, ...WELT }), deps);
    const esperado = calcularComposicao({ metodo: 'dobras', protocolo: 'jp7', sexo: 'F', idade: 35, pesoKg: 70, alturaCm: 165, dobras: { peitoral: 10, axilar_media: 12, triceps: 15, subescapular: 14, abdominal: 20, suprailiaca: 16, coxa: 22 } });
    if (!esperado.ok) throw new Error('esperava ok');
    expect(r).toMatchObject({ aviso: null, avisos: [] });
    expect(await linha(T, r.id)).toMatchObject({
      metodoComposicao: 'dobras',
      fase: 'adulto',
      protocolo: 'jp7',
      densidade: esperado.densidade,
      percGordura: esperado.percGordura,
      bioimpedancia: {},
      weltmanCm: {},
      versaoFormulas: 1,
      pesoEstimado: false,
      alturaEstimada: false,
      observacao: null,
    });
  });

  it('bioimpedância: %G e equipamento obrigatórios; grava o %G na coluna e os valores do equipamento; dobras e Weltman descartados (troca de método)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, nova({ metodo: 'bioimpedancia', ...BIA, bia_perc_gordura: '', bia_equipamento: ' ' }), deps))).toEqual({
      bia_perc_gordura: MSG_ANTROPO.percentualFaixa,
      bia_equipamento: 'Informe o equipamento.',
    });
    const r = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ metodo: 'bioimpedancia', protocolo: 'jp7', ...SETE, ...BIA, ...WELT }), deps);
    expect(await linha(T, r.id)).toMatchObject({
      metodoComposicao: 'bioimpedancia',
      protocolo: 'nenhum',
      dobrasMm: {},
      densidade: null,
      weltmanCm: {},
      percGordura: 30.5,
      bioimpedancia: { perc_gordura: 30.5, equipamento: 'InBody 270', jejum: true, massa_gorda_kg: 21.35, massa_magra_kg: 48.65, gordura_visceral_nivel: 7 },
      versaoFormulas: 1,
    });
  });

  it('Weltman: os dois abdomes obrigatórios e o %G pela média; sem validação → "Protocolo indisponível."', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await comItem([WELTMAN], 'weltman', { validada: false }, async () => {
      expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, nova({ metodo: 'weltman', ...WELT }), deps))).toEqual({ metodo: 'Protocolo indisponível.' });
    });
    await comItem([WELTMAN], 'weltman', { validada: true, versao: 3 }, async () => {
      expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, nova({ metodo: 'weltman', weltman_abdome_1: '88' }), deps))).toEqual({ weltman_abdome_2: MSG_ANTROPO.weltmanFaixa });
      const r = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ metodo: 'weltman', ...WELT, ...SETE, ...BIA }), deps);
      const esperado = calcularComposicao({ metodo: 'weltman', sexo: 'F', pesoKg: 70, alturaCm: 165, abdome1Cm: 88, abdome2Cm: 92.4 });
      if (!esperado.ok) throw new Error('esperava ok');
      expect(await linha(T, r.id)).toMatchObject({ metodoComposicao: 'weltman', weltmanCm: { abdome_1: 88, abdome_2: 92.4 }, percGordura: esperado.percGordura, densidade: null, dobrasMm: {}, bioimpedancia: {}, protocolo: 'nenhum', versaoFormulas: 3 });
      // IMC 25,7 (< 30): aviso de população, sem bloquear
      expect(r.avisos).toContain('Fora da população em que a fórmula foi criada (adultos com obesidade).');
    });
  });

  it('nenhum: a composição fica vazia e versao_formulas = 1', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ ...SETE, ...BIA, ...WELT }), deps);
    expect(await linha(T, r.id)).toMatchObject({ metodoComposicao: 'nenhum', protocolo: 'nenhum', dobrasMm: {}, densidade: null, percGordura: null, bioimpedancia: {}, weltmanCm: {}, versaoFormulas: 1 });
  });

  it('Faulkner (validada pelo comItem) grava o %G com densidade nula; petroski4 sem validação → "Protocolo indisponível."', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const quatro = { dobra_triceps: '15', dobra_subescapular: '14', dobra_abdominal: '20', dobra_suprailiaca: '16' };
    await comItem(PROTOCOLOS, 'faulkner4', { validada: true }, async () => {
      const r = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ metodo: 'dobras', protocolo: 'faulkner4', ...quatro }), deps);
      expect(await linha(T, r.id)).toMatchObject({ protocolo: 'faulkner4', densidade: null, percGordura: 15.73 }); // 0,153 × 65 + 5,783 = 15,728
    });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, nova({ metodo: 'dobras', protocolo: 'petroski4', ...SETE }), deps))).toEqual({ protocolo: 'Protocolo indisponível.' });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, nova({ metodo: 'dobras', protocolo: 'xyz', ...SETE }), deps))).toEqual({ protocolo: 'Protocolo indisponível.' });
  });

  it('formato antigo (protocolo sem método nem fase): jp3 grava "dobras" e a fase padrão pela idade', async () => {
    const T = await novoTenant(app.db);
    const adulta = await novoPaciente(app.db, T.ctx);
    const idoso = await novoPaciente(app.db, T.ctx, { sexo: 'M', dataNascimento: '1962-03-01' }); // 64 anos em 01/09/2026
    const tres = { dobra_triceps: '20', dobra_suprailiaca: '20', dobra_coxa: '20', dobra_peitoral: '20', dobra_abdominal: '20' };
    const a = await registrarAntropometria(T.ctx, T.tenant, adulta.id, entrada({ protocolo: 'jp3', ...tres }), deps);
    const b = await registrarAntropometria(T.ctx, T.tenant, idoso.id, entrada({ protocolo: 'jp3', ...tres }), deps);
    const c = await registrarAntropometria(T.ctx, T.tenant, idoso.id, entrada({}), deps);
    expect(await linha(T, a.id)).toMatchObject({ metodoComposicao: 'dobras', fase: 'adulto', protocolo: 'jp3', percGordura: 24.44 });
    expect(await linha(T, b.id)).toMatchObject({ metodoComposicao: 'dobras', fase: 'idoso', protocolo: 'jp3' });
    expect(b.avisos).toContain('Fora da população em que a fórmula foi criada (18 a 61 anos).');
    expect(await linha(T, c.id)).toMatchObject({ metodoComposicao: 'nenhum', fase: 'idoso', protocolo: 'nenhum' });
  });

  it('gestante: só com sexo F, só nenhum ou bioimpedância, idade gestacional e peso antes da gestação obrigatórios', async () => {
    const T = await novoTenant(app.db);
    const ana = await novoPaciente(app.db, T.ctx);
    const homem = await novoPaciente(app.db, T.ctx, { sexo: 'M' });
    const semSexo = await novoPaciente(app.db, T.ctx, { origem: 'agendamento_publico', sexo: null, dataNascimento: null });
    const gest = { fase: 'gestante', igSemanas: '20', igDias: '3', pesoPreGestacionalKg: '58' };
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, homem.id, nova(gest), deps))).toEqual({ fase: MSG_ANTROPO.formulario });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, semSexo.id, nova(gest), deps))).toEqual({ fase: 'Para escolher Gestante, preencha o sexo no cadastro do paciente.' });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, ana.id, nova({ ...gest, metodo: 'dobras', protocolo: 'jp7', ...SETE }), deps))).toEqual({ metodo: MSG_ANTROPO.gestanteSemDobras });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, ana.id, nova({ ...gest, metodo: 'weltman', ...WELT }), deps))).toEqual({ metodo: MSG_ANTROPO.gestanteSemDobras });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, ana.id, nova({ fase: 'gestante' }), deps))).toEqual({
      igSemanas: 'Informe a idade gestacional.',
      pesoPreGestacionalKg: 'Informe o peso antes da gestação.',
    });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, ana.id, nova({ ...gest, igSemanas: '43', igDias: '0' }), deps))).toEqual({ igSemanas: MSG_ANTROPO.idadeGestacionalFaixa });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, ana.id, nova({ ...gest, igSemanas: '0', igDias: '6' }), deps))).toEqual({ igSemanas: MSG_ANTROPO.idadeGestacionalFaixa });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, ana.id, nova({ ...gest, pesoPreGestacionalKg: '29' }), deps))).toEqual({ pesoPreGestacionalKg: MSG_ANTROPO.pesoPreGestacionalFaixa });
    const r = await registrarAntropometria(T.ctx, T.tenant, ana.id, nova({ ...gest, metodo: 'bioimpedancia', ...BIA }), deps);
    expect(await linha(T, r.id)).toMatchObject({ fase: 'gestante', idadeGestacionalDias: 143, pesoPreGestacionalKg: 58, metodoComposicao: 'bioimpedancia' });
    // fora da gestação, os campos da gestação não são gravados
    const s = await registrarAntropometria(T.ctx, T.tenant, ana.id, nova({ igSemanas: '20', igDias: '3', pesoPreGestacionalKg: '58' }), deps);
    expect(await linha(T, s.id)).toMatchObject({ fase: 'adulto', idadeGestacionalDias: null, pesoPreGestacionalKg: null });
  });

  it('diâmetros, altura do joelho, circunferências com 1 casa e ids fora da lista recusados', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, nova({ diam_punho: '2,5', diam_radio: '6', alturaJoelhoCm: '71' }), deps))).toEqual({
      diam_punho: 'Diâmetro deve estar entre 3 e 20 cm',
      diam_radio: MSG_ANTROPO.formulario,
      alturaJoelhoCm: MSG_ANTROPO.alturaJoelhoFaixa,
    });
    // RN-331: os ids legados são só de leitura; um id desconhecido também é recusado
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, nova({ circ_braco: '30', circ_joelho: '40' }), deps))).toEqual({
      circ_braco: MSG_ANTROPO.formulario,
      circ_joelho: MSG_ANTROPO.formulario,
    });
    const r = await registrarAntropometria(
      T.ctx,
      T.tenant,
      p.id,
      nova({ circ_cintura: '82,35', circ_braco_relaxado_d: '31', circ_braco_relaxado_e: '', circ_braco: '', diam_punho: '5,64', diam_femur: '9,4', alturaJoelhoCm: '48,75' }),
      deps,
    );
    expect(await linha(T, r.id)).toMatchObject({ circunferencias: { cintura: 82.4, braco_relaxado_d: 31 }, diametrosCm: { punho: 5.6, femur: 9.4 }, alturaJoelhoCm: 48.8 });
    expect(Object.keys((await linha(T, r.id)).circunferencias).sort()).toEqual(['braco_relaxado_d', 'cintura']);
  });

  it('faixas da bioimpedância: massa acima do peso, nível de 1 a 59 (inteiro), percentual, idade metabólica, equipamento sem quebra de linha', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const bia = (v: Record<string, string>) => nova({ metodo: 'bioimpedancia', ...BIA, ...v });
    expect(
      await erros(
        registrarAntropometria(T.ctx, T.tenant, p.id, bia({ bia_massa_gorda_kg: '70,5', bia_gordura_visceral_nivel: '60', bia_perc_agua: '101', bia_idade_metabolica: '9', bia_jejum: 'talvez', bia_cor: 'azul' }), deps),
      ),
    ).toEqual({
      bia_massa_gorda_kg: 'A massa não pode passar do peso da avaliação.',
      bia_gordura_visceral_nivel: 'Nível deve estar entre 1 e 59',
      bia_perc_agua: MSG_ANTROPO.percentualFaixa,
      bia_idade_metabolica: MSG_ANTROPO.idadeMetabolicaFaixa,
      bia_jejum: MSG_ANTROPO.formulario,
      bia_cor: MSG_ANTROPO.formulario,
    });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, bia({ bia_gordura_visceral_nivel: '7,5' }), deps))).toEqual({ bia_gordura_visceral_nivel: MSG_ANTROPO.nivelFaixa });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, bia({ bia_equipamento: 'InBody\n270' }), deps))).toEqual({ bia_equipamento: MSG_ANTROPO.formulario });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, bia({ bia_equipamento: 'X' }), deps))).toEqual({ bia_equipamento: 'Informe o equipamento.' });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, bia({ bia_equipamento: 'x'.repeat(61) }), deps))).toEqual({ bia_equipamento: 'Informe o equipamento.' });
  });

  it('soma das massas fora do peso por mais de 1 kg: aviso em `avisos`, sem bloquear', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ pesoKg: '80', metodo: 'bioimpedancia', ...BIA, bia_massa_gorda_kg: '25', bia_massa_magra_kg: '52' }), deps);
    expect(r.avisos).toEqual(['A soma da massa gorda e da massa magra (77,0 kg) difere do peso (80,0 kg) em mais de 1 kg. Confira os valores.']);
    expect(await linha(T, r.id)).toMatchObject({ bioimpedancia: { massa_gorda_kg: 25, massa_magra_kg: 52 } });
    const exato = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ pesoKg: '80', metodo: 'bioimpedancia', ...BIA, bia_massa_gorda_kg: '25,1', bia_massa_magra_kg: '53,9' }), deps);
    expect(exato.avisos).toEqual([]); // 79,0: diferença de 1 kg exato não avisa
  });

  it('observação: até 2.000 caracteres, sem NUL, com as quebras de linha; vazia = nula', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, nova({ observacao: 'a'.repeat(2001) }), deps))).toEqual({ observacao: 'A observação tem no máximo 2.000 caracteres.' });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, nova({ observacao: 'antes\0depois' }), deps))).toEqual({ observacao: MSG_ANTROPO.formulario });
    const r = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ observacao: '  Paciente em jejum.\nMediu de manhã.  ' }), deps);
    expect((await linha(T, r.id)).observacao).toBe('Paciente em jejum.\nMediu de manhã.');
    const emojis = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ observacao: '😀'.repeat(2000) }), deps); // 2.000 caracteres (4.000 em UTF-16)
    expect([...((await linha(T, emojis.id)).observacao ?? '')]).toHaveLength(2000);
    const vazia = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ observacao: '   ' }), deps);
    expect((await linha(T, vazia.id)).observacao).toBeNull();
  });

  it('marcas de estimado só "true"/"false"; método e fase fora da lista recusados', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await registrarAntropometria(T.ctx, T.tenant, p.id, nova({ pesoEstimado: 'true', alturaEstimada: 'false' }), deps);
    expect(await linha(T, r.id)).toMatchObject({ pesoEstimado: true, alturaEstimada: false });
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, p.id, nova({ pesoEstimado: 'sim', alturaEstimada: '1', metodo: 'raio-x', fase: 'crianca' }), deps))).toEqual({
      pesoEstimado: MSG_ANTROPO.formulario,
      alturaEstimada: MSG_ANTROPO.formulario,
      metodo: MSG_ANTROPO.formulario,
      fase: MSG_ANTROPO.formulario,
    });
  });

  it('paciente bloqueado: a mensagem de carregarPacienteParaEscrita; atendimento de outro paciente: "não encontrado" de hoje', async () => {
    const T = await novoTenant(app.db);
    const bloqueado = await novoPaciente(app.db, T.ctx, { status: 'bloqueado' });
    await expect(registrarAntropometria(T.ctx, T.tenant, bloqueado.id, nova({}), deps)).rejects.toBeInstanceOf(PacienteBloqueadoError);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx);
    const at = await registrarAtendimento(T.ctx, T.tenant, p.id, { data: '2026-09-01', notasPrivadas: '', orientacoes: '' }, deps);
    expect(await erros(registrarAntropometria(T.ctx, T.tenant, outro.id, nova({ consultationId: at.id }), deps))).toEqual({ geral: MSG_ATENDIMENTO.naoEncontrado });
  });
});

describe('excluirAntropometria com fotos e anexos (Plano 21, RN-350)', () => {
  it('2 fotos e 1 anexo: os 3 arquivos saem antes, a avaliação sai na transação do último; nenhum stored_files nem arquivo em disco sobra; as versões saem pela cascata', async () => {
    const { mkdtempSync, rmSync, existsSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const { default: sharp } = await import('sharp');
    const { anthropometryFiles, anthropometryVersoes, storedFiles } = await import('@/db/schema');
    const { resolverCaminho } = await import('@/modules/plataforma/armazenamento');
    const { incluirArquivoDaAvaliacao } = await import('./avaliacao-arquivos');
    const { editarAntropometria } = await import('./antropometria');
    const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-excluir-avaliacao-'));
    try {
      const T = await novoTenant(app.db);
      const p = await novoPaciente(app.db, T.ctx);
      const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, entrada({}), deps);
      const fica = await registrarAntropometria(T.ctx, T.tenant, p.id, entrada({ data: '2026-08-01' }), deps);
      const [l] = await withTenant(T.ctx, (tx) => tx.select({ updatedAt: anthropometry.updatedAt }).from(anthropometry).where(eq(anthropometry.id, id)), app.db);
      await editarAntropometria(T.ctx, T.tenant, p.id, id, { ...entrada({ pesoKg: '71' }), justificativa: 'Correção do peso', updatedAt: l.updatedAt.toISOString() }, deps);
      const jpeg = await sharp({ create: { width: 120, height: 90, channels: 3, background: '#aabbcc' } }).jpeg().toBuffer();
      const d = { db: app.db, dataDir };
      await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'foto', posicao: 'frente', concordou: 'on', conteudo: jpeg }, d);
      await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'foto', posicao: 'costas', concordou: 'on', conteudo: jpeg }, d);
      await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'anexo', conteudo: Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300)]) }, d);
      await incluirArquivoDaAvaliacao(T.ctx, p.id, fica.id, { tipo: 'foto', posicao: 'frente', concordou: 'on', conteudo: jpeg }, d);
      const caminhos = (await withTenant(T.ctx, (tx) => tx.select().from(anthropometryFiles).where(eq(anthropometryFiles.anthropometryId, id)), app.db)).map((f) => f.arquivoPath);
      expect(caminhos).toHaveLength(3);
      expect(await withTenant(T.ctx, (tx) => tx.select().from(anthropometryVersoes).where(eq(anthropometryVersoes.anthropometryId, id)), app.db)).toHaveLength(1);

      // bloqueado: recusa com a mensagem de carregarPacienteParaEscrita, nada sai
      const { patients } = await import('@/db/schema');
      await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, p.id)), app.db);
      await expect(excluirAntropometria(T.ctx, p.id, id, d)).rejects.toBeInstanceOf(PacienteBloqueadoError);
      for (const c of caminhos) expect(existsSync(resolverCaminho(dataDir, c))).toBe(true);
      await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'ativo', anonimizarApos: null }).where(eq(patients.id, p.id)), app.db);

      expect(await excluirAntropometria(T.ctx, p.id, id, d)).toBe(true);
      expect(await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.id, id)), app.db)).toEqual([]);
      expect(await withTenant(T.ctx, (tx) => tx.select().from(anthropometryFiles).where(eq(anthropometryFiles.anthropometryId, id)), app.db)).toEqual([]);
      expect(await withTenant(T.ctx, (tx) => tx.select().from(anthropometryVersoes).where(eq(anthropometryVersoes.anthropometryId, id)), app.db)).toEqual([]);
      const restantes = await withTenant(T.ctx, (tx) => tx.select({ c: storedFiles.caminho }).from(storedFiles).where(eq(storedFiles.patientId, p.id)), app.db);
      expect(restantes.map((r) => r.c).filter((c) => caminhos.includes(c))).toEqual([]);
      for (const c of caminhos) expect(existsSync(resolverCaminho(dataDir, c))).toBe(false);
      // a outra avaliação e a foto dela ficam
      expect(restantes).toHaveLength(1);
      expect(await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.id, fica.id)), app.db)).toHaveLength(1);
      expect(await excluirAntropometria(T.ctx, p.id, id, d)).toBe(false);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
