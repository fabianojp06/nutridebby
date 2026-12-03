import { afterAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { geracaoNoBanco } from '../../../test/ia';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { envioDireto, MOTIVO, NOME_MARCADOR, PERGUNTAS, REMEDIO, RESPOSTAS_OK, SINTOMAS, SNAPSHOT } from '../../../test/questionarios';
import { anamneses, anamnesisTemplates, auditLog, patients, questionarioEnvios } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import {
  AnamneseError,
  aprovarModeloAnamnese,
  arquivarModelo,
  atualizarAnamnese,
  buscarAnamnese,
  buscarModelo,
  buscarModeloUsavel,
  copiarDoQuestionario,
  listarAnamneses,
  perguntasDaAnamnese,
  listarModelos,
  listarModelosUsaveis,
  perguntasDoQuestionario,
  preencherAnamnese,
  preencherAnamneseDoQuestionario,
  salvarModelo,
} from './anamnese';
import { NOME_MODELO_PADRAO } from './anamnese-padrao';
import { PacienteBloqueadoError, PacienteNaoEncontradoError } from './base';
import { MSG_QUESTIONARIO, NOME_QUESTIONARIO_PADRAO } from '@/modules/questionarios/constantes';
import { responderQuestionario } from '@/modules/questionarios/paciente';
import { arquivarQuestionario, listarQuestionarios, salvarQuestionario } from '@/modules/questionarios/modelos';

const app = makeDb(inject('appDatabaseUrl'));
const now = new Date('2026-10-01T15:00:00Z');
afterAll(() => app.pool.end());

/** O código SQLSTATE do erro (o drizzle embrulha o do driver em `cause`). */
const codigoDoErro = (e: unknown): string | undefined => {
  for (let x = e as { code?: string; cause?: unknown } | undefined, i = 0; x && i < 5; x = x.cause as typeof x, i++) if (x.code) return x.code;
  return undefined;
};

const erros = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof AnamneseError) return e.erros;
    throw e;
  }
  throw new Error('esperava AnamneseError');
};

describe('modelos de anamnese (US-012)', () => {
  it('"Modelo padrão": a conta nova já tem "Anamnese geral" com as seções da spec — uma vez só, mesmo com chamadas simultâneas', async () => {
    const T = await novoTenant(app.db);
    const listas = await Promise.all([listarModelos(T.ctx, app.db), listarModelos(T.ctx, app.db), listarModelos(T.ctx, app.db)]);
    for (const l of listas) expect(l.map((m) => m.nome)).toEqual([NOME_MODELO_PADRAO]);
    const [resumo] = listas[0];
    const modelo = await buscarModelo(T.ctx, resumo.id, app.db);
    expect(modelo?.schema.perguntas.map((p) => p.rotulo)).toEqual([
      // texto exato da spec (US-012 "Modelo padrão"; CLAUDE.md regra 4), só com a inicial maiúscula
      'Queixa principal', 'Histórico clínico', 'Medicamentos', 'Alergias/intolerâncias', 'Hábitos intestinais',
      'Sono', 'Atividade física', 'Consumo de água', 'Álcool/tabaco', 'Preferências e aversões',
    ]);
  });

  it('cria, edita e arquiva; o padrão arquivado não volta; modelo inválido devolve os erros', async () => {
    const T = await novoTenant(app.db);
    const [padrao] = await listarModelos(T.ctx, app.db);
    const id = await salvarModelo(T.ctx, null, { nome: 'Retorno', perguntas: [{ tipo: 'texto_curto', rotulo: 'Como foi a semana?', obrigatoria: false }] }, app.db);
    await salvarModelo(T.ctx, id, { nome: 'Retorno mensal', perguntas: [{ tipo: 'texto_curto', rotulo: 'Como foi o mês?', obrigatoria: true }] }, app.db);
    expect((await buscarModelo(T.ctx, id, app.db))?.nome).toBe('Retorno mensal');
    await arquivarModelo(T.ctx, padrao.id, app.db);
    expect((await listarModelos(T.ctx, app.db)).map((m) => m.nome)).toEqual(['Retorno mensal']);
    expect(await erros(salvarModelo(T.ctx, null, { nome: '', perguntas: [] }, app.db))).toEqual({ nome: 'Informe o nome do modelo', perguntas: 'Inclua pelo menos uma pergunta' });
  });
});

describe('preencher anamnese', () => {
  async function comModelo(perguntas: unknown[]) {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const modeloId = await salvarModelo(T.ctx, null, { nome: 'Consulta', perguntas }, app.db);
    const modelo = (await buscarModelo(T.ctx, modeloId, app.db))!;
    return { T, p, modeloId, perguntas: modelo.schema.perguntas };
  }

  it('"Obrigatória não preenchida": "Responda: Alergias" e nada é salvo', async () => {
    const { T, p, modeloId, perguntas } = await comModelo([{ tipo: 'texto_curto', rotulo: 'Alergias', obrigatoria: true }]);
    expect(await erros(preencherAnamnese(T.ctx, T.tenant, p.id, modeloId, {}, { db: app.db, now }))).toEqual({ [perguntas[0].id]: 'Responda: Alergias' });
    expect(await withTenant(T.ctx, (tx) => tx.select().from(anamneses).where(eq(anamneses.patientId, p.id)), app.db)).toEqual([]);
  });

  it('editar e esvaziar uma obrigatória: "Responda: Alergias" e a resposta gravada continua a mesma', async () => {
    const { T, p, modeloId, perguntas } = await comModelo([{ tipo: 'texto_curto', rotulo: 'Alergias', obrigatoria: true }]);
    const id = await preencherAnamnese(T.ctx, T.tenant, p.id, modeloId, { [perguntas[0].id]: 'Lactose' }, { db: app.db, now });
    expect(await erros(atualizarAnamnese(T.ctx, p.id, id, { [perguntas[0].id]: '  ' }, app.db))).toEqual({ [perguntas[0].id]: 'Responda: Alergias' });
    expect((await buscarAnamnese(T.ctx, p.id, id, app.db))?.respostas).toEqual({ [perguntas[0].id]: 'Lactose' });
  });

  it('"Snapshot do modelo": alterar ou excluir pergunta depois não muda a anamnese já preenchida', async () => {
    const { T, p, modeloId, perguntas } = await comModelo([
      { tipo: 'texto_curto', rotulo: 'Alergias', obrigatoria: false },
      { tipo: 'numero', rotulo: 'Água', obrigatoria: false, unidade: 'litros por dia' },
    ]);
    const id = await preencherAnamnese(T.ctx, T.tenant, p.id, modeloId, { [perguntas[0].id]: 'Lactose', [perguntas[1].id]: '2,5' }, { db: app.db, now });
    await salvarModelo(T.ctx, modeloId, { nome: 'Consulta v2', perguntas: [{ ...perguntas[0], rotulo: 'Alergias alimentares' }] }, app.db);
    await arquivarModelo(T.ctx, modeloId, app.db);
    const a = await buscarAnamnese(T.ctx, p.id, id, app.db);
    expect(a?.templateSnapshot).toEqual({ nome: 'Consulta', perguntas });
    expect(a?.respostas).toEqual({ [perguntas[0].id]: 'Lactose', [perguntas[1].id]: 2.5 });
    expect(a?.data).toBe('2026-10-01');
    // editar valida contra o snapshot, não contra o modelo atual
    await atualizarAnamnese(T.ctx, p.id, id, { [perguntas[0].id]: 'Glúten', [perguntas[1].id]: '3' }, app.db);
    expect((await buscarAnamnese(T.ctx, p.id, id, app.db))?.respostas).toEqual({ [perguntas[0].id]: 'Glúten', [perguntas[1].id]: 3 });
  });

  it('auditoria: preencher = "criar" e abrir = "ler", com a nutricionista, no histórico do paciente', async () => {
    const { T, p, modeloId } = await comModelo([{ tipo: 'texto_curto', rotulo: 'Queixa', obrigatoria: false }]);
    const id = await preencherAnamnese(T.ctx, T.tenant, p.id, modeloId, {}, { db: app.db, now });
    await buscarAnamnese(T.ctx, p.id, id, app.db);
    const log = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.entidade, 'anamnese'))), app.db);
    expect(log.map((l) => l.acao).sort()).toEqual(['criar', 'ler']);
    expect((await listarAnamneses(T.ctx, p.id, app.db)).map((a) => a.nomeModelo)).toEqual(['Consulta']);
  });

  it('salvar uma edição não soma "Visualizou" falso: as perguntas do formulário vêm sem auditoria de leitura', async () => {
    const { T, p, modeloId } = await comModelo([{ tipo: 'texto_curto', rotulo: 'Queixa', obrigatoria: false }]);
    const id = await preencherAnamnese(T.ctx, T.tenant, p.id, modeloId, {}, { db: app.db, now });
    const perguntas = await perguntasDaAnamnese(T.ctx, p.id, id, app.db);
    expect(perguntas?.map((q) => q.rotulo)).toEqual(['Queixa']);
    expect(await perguntasDaAnamnese(T.ctx, p.id, '00000000-0000-4000-8000-000000000000', app.db)).toBeNull();
    const leituras = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.acao, 'ler'))), app.db);
    expect(leituras).toEqual([]);
  });

  it('paciente ou modelo de outro tenant: recusado', async () => {
    const A = await comModelo([{ tipo: 'texto_curto', rotulo: 'Q', obrigatoria: false }]);
    const B = await novoTenant(app.db);
    const pB = await novoPaciente(app.db, B.ctx);
    await expect(preencherAnamnese(A.T.ctx, A.T.tenant, pB.id, A.modeloId, {}, { db: app.db, now })).rejects.toBeInstanceOf(PacienteNaoEncontradoError);
    expect(await erros(preencherAnamnese(B.ctx, B.tenant, pB.id, A.modeloId, {}, { db: app.db, now }))).toEqual({ geral: 'Modelo de anamnese não encontrado.' });
    expect(await buscarAnamnese(B.ctx, pB.id, 'abc', app.db)).toBeNull();
  });
});

describe('modelos de anamnese sugeridos pela IA (US-123, RN-125)', () => {
  async function modeloSugerido(T: TenantDeTeste) {
    const g = await geracaoNoBanco(app.db, T.ctx, { status: 'pronta', itensDescartados: 2 });
    const [m] = await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) =>
        tx
          .insert(anamnesisTemplates)
          .values({ tenantId: T.tenantId, nome: 'Diabetes: Anamnese sugerida', schema: { perguntas: [{ id: randomUUID(), tipo: 'texto_curto', rotulo: 'Glicemia', obrigatoria: false }] }, iaGeracaoId: g })
          .returning({ id: anamnesisTemplates.id }),
      app.db,
    );
    return m.id;
  }

  it('não aprovado: listado com a marca, fora das escolhas, buscarModeloUsavel nulo e preencherAnamnese recusa', async () => {
    const T = await novoTenant(app.db);
    const id = await modeloSugerido(T);
    const p = await novoPaciente(app.db, T.ctx);
    expect((await listarModelos(T.ctx, app.db)).find((m) => m.id === id)).toMatchObject({ sugestaoIa: true, aprovadoEm: null });
    expect((await listarModelosUsaveis(T.ctx, app.db)).map((m) => m.id)).not.toContain(id);
    expect(await buscarModeloUsavel(T.ctx, id, app.db)).toBeNull();
    expect(await buscarModelo(T.ctx, id, app.db)).not.toBeNull(); // a página de edição do modelo continua abrindo
    expect(await erros(preencherAnamnese(T.ctx, T.tenant, p.id, id, {}, { db: app.db, now }))).toEqual({ geral: 'Aprove o modelo antes de usá-lo com pacientes.' });
    expect(await withTenant(T.ctx, (tx) => tx.select().from(anamneses).where(eq(anamneses.patientId, p.id)), app.db)).toEqual([]);
  });

  it('aprovar grava quem e quando (idempotente); depois é usável e preenche; o "Anamnese geral" segue padrão e usável', async () => {
    const T = await novoTenant(app.db);
    const id = await modeloSugerido(T);
    await aprovarModeloAnamnese(T.ctx, id, { db: app.db, agora: new Date('2026-10-10T13:00:00Z') });
    const ler = async () => (await withTenant(T.ctx, (tx) => tx.select().from(anamnesisTemplates).where(eq(anamnesisTemplates.id, id)), app.db))[0];
    expect(await ler()).toMatchObject({ aprovadoPor: T.nutriId, aprovadoEm: new Date('2026-10-10T13:00:00Z') });
    await aprovarModeloAnamnese(T.ctx, id, { db: app.db });
    expect(await ler()).toMatchObject({ aprovadoPor: T.nutriId, aprovadoEm: new Date('2026-10-10T13:00:00Z') });
    expect((await listarModelos(T.ctx, app.db)).find((m) => m.id === id)).toMatchObject({ sugestaoIa: false, aprovadoEm: '2026-10-10T13:00:00.000Z' });
    const usaveis = await listarModelosUsaveis(T.ctx, app.db);
    expect(usaveis.map((m) => m.id)).toContain(id);
    expect(usaveis.find((m) => m.padrao)).toMatchObject({ nome: NOME_MODELO_PADRAO, sugestaoIa: false, aprovadoEm: null });
    expect(await buscarModeloUsavel(T.ctx, id, app.db)).toMatchObject({ id });
    const p = await novoPaciente(app.db, T.ctx);
    expect(await preencherAnamnese(T.ctx, T.tenant, p.id, id, {}, { db: app.db, now })).toEqual(expect.any(String));
  });

  it('aprovar: modelo à mão, arquivado, de outro tenant, id inválido ou sessão sem usuária → não encontrado', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const sugerido = await modeloSugerido(A);
    const aMao = await salvarModelo(A.ctx, null, { nome: 'À mão', perguntas: [{ tipo: 'texto_curto', rotulo: 'Q', obrigatoria: false }] }, app.db);
    const arquivado = await modeloSugerido(A);
    await arquivarModelo(A.ctx, arquivado, app.db);
    const naoEncontrado = { geral: 'Modelo de anamnese não encontrado.' };
    for (const id of ['abc', aMao, arquivado]) expect(await erros(aprovarModeloAnamnese(A.ctx, id, { db: app.db }))).toEqual(naoEncontrado);
    expect(await erros(aprovarModeloAnamnese(B.ctx, sugerido, { db: app.db }))).toEqual(naoEncontrado);
    expect(await erros(aprovarModeloAnamnese({ tenantId: A.tenantId, role: 'nutri' }, sugerido, { db: app.db }))).toEqual(naoEncontrado);
    expect(await buscarModeloUsavel(A.ctx, sugerido, app.db)).toBeNull();
    expect(await buscarModeloUsavel(A.ctx, aMao, app.db)).toMatchObject({ id: aMao });
    expect(await buscarModeloUsavel(A.ctx, 'abc', app.db)).toBeNull();
  });
});

describe('Plano 27 (RN-520, R-525): modelo de questionário fora da anamnese', () => {
  it('o questionário (padrão e criado) não aparece em listarModelos/listarModelosUsaveis; buscarModelo e buscarModeloUsavel devolvem null; preencherAnamnese recusa', async () => {
    const T = await novoTenant(app.db);
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    expect(padrao).toMatchObject({ nome: NOME_QUESTIONARIO_PADRAO, padrao: true });
    const q = await salvarQuestionario(T.ctx, null, { nome: 'Retorno — como foi o mês', perguntas: [{ tipo: 'texto_curto', rotulo: 'Como foi?', obrigatoria: false }] }, app.db);
    for (const lista of [await listarModelos(T.ctx, app.db), await listarModelosUsaveis(T.ctx, app.db)]) {
      expect(lista.map((m) => m.nome)).toEqual([NOME_MODELO_PADRAO]);
      expect(lista.filter((m) => m.padrao)).toHaveLength(1);
    }
    const p = await novoPaciente(app.db, T.ctx);
    for (const id of [padrao.id, q]) {
      expect(await buscarModelo(T.ctx, id, app.db)).toBeNull();
      expect(await buscarModeloUsavel(T.ctx, id, app.db)).toBeNull();
      expect(await erros(preencherAnamnese(T.ctx, T.tenant, p.id, id, {}, { db: app.db, now }))).toEqual({ geral: 'Modelo de anamnese não encontrado.' });
    }
    expect(await withTenant(T.ctx, (tx) => tx.select().from(anamneses).where(eq(anamneses.patientId, p.id)), app.db)).toEqual([]);
  });

  it('salvarModelo e arquivarModelo da anamnese não alcançam o questionário (nem o editam, nem o arquivam)', async () => {
    const T = await novoTenant(app.db);
    const q = await salvarQuestionario(T.ctx, null, { nome: 'Pré', perguntas: [{ tipo: 'texto_curto', rotulo: 'Q', obrigatoria: false }] }, app.db);
    expect(await erros(salvarModelo(T.ctx, q, { nome: 'Virou anamnese?', perguntas: [{ tipo: 'texto_curto', rotulo: 'Q', obrigatoria: false }] }, app.db))).toEqual({ geral: 'Modelo de anamnese não encontrado.' });
    await arquivarModelo(T.ctx, q, app.db);
    const [m] = await withTenant(T.ctx, (tx) => tx.select().from(anamnesisTemplates).where(eq(anamnesisTemplates.id, q)), app.db);
    expect(m).toMatchObject({ nome: 'Pré', finalidade: 'questionario', arquivadoEm: null });
    // o modelo de anamnese novo nasce `anamnese`; o texto de abertura é recusado nele (RN-521)
    const a = await salvarModelo(T.ctx, null, { nome: 'Retorno', perguntas: [{ tipo: 'texto_curto', rotulo: 'Q', obrigatoria: false }] }, app.db);
    expect((await buscarModelo(T.ctx, a, app.db))?.finalidade).toBe('anamnese');
    expect(await erros(salvarModelo(T.ctx, null, { nome: 'Retorno', perguntas: [{ tipo: 'texto_curto', rotulo: 'Q', obrigatoria: false }], introducao: 'Olá' }, app.db))).toEqual({
      introducao: 'O texto de abertura é só do questionário.',
    });
  });

  it('garantirModeloPadrao continua criando o "Anamnese geral" com o padrão de questionário já presente (um padrão por finalidade)', async () => {
    const T = await novoTenant(app.db);
    await listarQuestionarios(T.ctx, app.db);
    expect((await listarModelos(T.ctx, app.db)).map((m) => [m.nome, m.padrao])).toEqual([[NOME_MODELO_PADRAO, true]]);
    const padroes = await withTenant(T.ctx, (tx) => tx.select({ finalidade: anamnesisTemplates.finalidade }).from(anamnesisTemplates).where(eq(anamnesisTemplates.padrao, true)), app.db);
    expect(padroes.map((x) => x.finalidade).sort()).toEqual(['anamnese', 'questionario']);
    // e arquivar o questionário padrão não mexe no padrão da anamnese
    const [qp] = await listarQuestionarios(T.ctx, app.db);
    await arquivarQuestionario(T.ctx, qp.id, app.db);
    expect((await listarModelos(T.ctx, app.db)).map((m) => m.nome)).toEqual([NOME_MODELO_PADRAO]);
  });

  it('aprovar (US-123) não alcança o questionário', async () => {
    const T = await novoTenant(app.db);
    const [qp] = await listarQuestionarios(T.ctx, app.db);
    expect(await erros(aprovarModeloAnamnese(T.ctx, qp.id, { db: app.db }))).toEqual({ geral: 'Modelo de anamnese não encontrado.' });
  });
});

describe('Plano 27 (US-525, RN-531): copiar o questionário respondido para uma anamnese', () => {
  /** Consultório com um paciente e um envio respondido pelo app (snapshot de test/questionarios.ts). */
  async function respondido() {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const envioId = await envioDireto(app.db, T, p.id);
    expect(await responderQuestionario(ctxPaciente(T.tenantId, p.id), envioId, RESPOSTAS_OK, { db: app.db })).toEqual({ ok: true });
    return { T, p, envioId };
  }
  const leiturasDoQuestionario = (T: TenantDeTeste, patientId: string) =>
    withTenant(T.ctx, (tx) => tx.select({ entidadeId: auditLog.entidadeId, ator: auditLog.actorUserId }).from(auditLog).where(and(eq(auditLog.patientId, patientId), eq(auditLog.entidade, 'questionario'), eq(auditLog.acao, 'ler'))), app.db);
  const anamnesesDo = (T: TenantDeTeste, patientId: string) => withTenant(T.ctx, (tx) => tx.select().from(anamneses).where(eq(anamneses.patientId, patientId)), app.db);
  const envioNoBanco = async (T: TenantDeTeste, id: string) => (await withTenant(T.ctx, (tx) => tx.select().from(questionarioEnvios).where(eq(questionarioEnvios.id, id)), app.db))[0];
  /** O formulário de cópia como a nutricionista corrigiu: o motivo completado, o resto como o paciente mandou. */
  const corrigido = { [MOTIVO]: 'Emagrecer com saúde (confirmado na consulta)', [REMEDIO]: 'nao', [SINTOMAS]: ['Azia', 'Cansaço'] };

  it('copiar abre o formulário com as perguntas do snapshot e as respostas do paciente (como campos), com um auditRead do envio', async () => {
    const { T, p, envioId } = await respondido();
    const c = await copiarDoQuestionario(T.ctx, p.id, envioId, app.db);
    expect(c).toMatchObject({ estado: 'aberto', envioId, nome: NOME_MARCADOR, perguntas: PERGUNTAS, inicial: { [MOTIVO]: 'Emagrecer com saúde', [REMEDIO]: 'nao', [SINTOMAS]: ['Azia'] } });
    expect(c?.estado === 'aberto' && c.respondidoEm).toBeInstanceOf(Date);
    expect(await leiturasDoQuestionario(T, p.id)).toEqual([{ entidadeId: envioId, ator: T.nutriId }]);
    // as perguntas para ler o formulário ao salvar vêm sem "Visualizou" (como perguntasDaAnamnese)
    expect(await perguntasDoQuestionario(T.ctx, p.id, envioId, app.db)).toEqual(PERGUNTAS);
    expect(await leiturasDoQuestionario(T, p.id)).toHaveLength(1);
  });

  it('salvar grava a anamnese (sem modelo, snapshot do envio com " (questionário)") e o vínculo na mesma transação; as respostas do questionário não mudam', async () => {
    const { T, p, envioId } = await respondido();
    const antes = await envioNoBanco(T, envioId);
    const id = await preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, envioId, corrigido, { db: app.db, now });
    const [a] = await anamnesesDo(T, p.id);
    expect(a).toMatchObject({ id, templateId: null, data: '2026-10-01', respostas: { [MOTIVO]: corrigido[MOTIVO], [REMEDIO]: false, [SINTOMAS]: ['Azia', 'Cansaço'] } });
    expect(a.templateSnapshot).toEqual({ nome: `${NOME_MARCADOR} (questionário)`, introducao: SNAPSHOT.introducao, perguntas: PERGUNTAS });
    const depois = await envioNoBanco(T, envioId);
    expect(depois.anamneseId).toBe(id);
    expect(depois.respostas).toEqual(antes.respostas);
    expect(depois.respondidoEm).toEqual(antes.respondidoEm);
    // a escrita fica na trilha: o "criar" da anamnese e o "alterar" do envio, com a nutricionista
    const log = await withTenant(T.ctx, (tx) => tx.select({ entidade: auditLog.entidade, acao: auditLog.acao, ator: auditLog.actorUserId }).from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.actorUserId, T.nutriId))), app.db);
    expect(log).toEqual(expect.arrayContaining([{ entidade: 'anamnese', acao: 'criar', ator: T.nutriId }, { entidade: 'questionario', acao: 'alterar', ator: T.nutriId }]));
    // depois de copiado, a abertura mostra "Copiado para a anamnese de …" (sem devolver as respostas: sem auditRead)
    const leituras = (await leiturasDoQuestionario(T, p.id)).length;
    expect(await copiarDoQuestionario(T.ctx, p.id, envioId, app.db)).toEqual({ estado: 'copiado', anamneseId: id, anamneseData: '2026-10-01' });
    expect(await leiturasDoQuestionario(T, p.id)).toHaveLength(leituras);
  });

  it('segunda cópia: recusada com "Copiado para a anamnese de {data}"; nenhuma anamnese a mais', async () => {
    const { T, p, envioId } = await respondido();
    await preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, envioId, corrigido, { db: app.db, now });
    expect(await erros(preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, envioId, corrigido, { db: app.db, now }))).toEqual({ geral: 'Copiado para a anamnese de 01/10/2026' });
    expect(await anamnesesDo(T, p.id)).toHaveLength(1);
  });

  it('duplo envio do formulário (duas conexões em paralelo): uma anamnese, com o vínculo e a nota SIC; nenhuma órfã', async () => {
    const { T, p, envioId } = await respondido();
    const r = await Promise.allSettled([
      preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, envioId, corrigido, { db: app.db, now }),
      preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, envioId, corrigido, { db: app.db, now }),
    ]);
    const ok = r.filter((x) => x.status === 'fulfilled');
    const recusas = r.filter((x): x is PromiseRejectedResult => x.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(recusas.map((x) => (x.reason as AnamneseError).erros)).toEqual([{ geral: 'Copiado para a anamnese de 01/10/2026' }]);
    const lista = await anamnesesDo(T, p.id);
    expect(lista.map((a) => a.id)).toEqual([(ok[0] as PromiseFulfilledResult<string>).value]);
    expect((await envioNoBanco(T, envioId)).anamneseId).toBe(lista[0].id);
    expect((await buscarAnamnese(T.ctx, p.id, lista[0].id, app.db))?.origemQuestionario).not.toBeNull();
  });

  it('o gatilho é a última defesa: o vínculo de um envio já copiado recusa com 42501 e desfaz a anamnese da mesma transação', async () => {
    const { T, p, envioId } = await respondido();
    await preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, envioId, corrigido, { db: app.db, now });
    // o UPDATE sem o filtro `anamnese_id IS NULL` (RN-531): com o filtro, pegaria 0 linhas e deixaria a anamnese órfã
    await expect(
      withTenant(
        T.ctx,
        async (tx) => {
          const [a] = await tx.insert(anamneses).values({ tenantId: T.tenantId, patientId: p.id, templateSnapshot: { nome: 'x', perguntas: PERGUNTAS }, respostas: {}, data: '2026-10-01' }).returning({ id: anamneses.id });
          await tx.update(questionarioEnvios).set({ anamneseId: a.id }).where(eq(questionarioEnvios.id, envioId));
        },
        app.db,
      ),
    ).rejects.toSatisfy((e) => codigoDoErro(e) === '42501');
    expect(await anamnesesDo(T, p.id)).toHaveLength(1);
  });

  it('copiar de um envio que não foi respondido (aguardando, cancelado), de outro paciente ou com id inválido: recusado, sem trilha', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const aguardando = await envioDireto(app.db, T, p.id);
    const doOutro = await envioDireto(app.db, T, outro.id);
    expect(await responderQuestionario(ctxPaciente(T.tenantId, outro.id), doOutro, RESPOSTAS_OK, { db: app.db })).toEqual({ ok: true });
    for (const id of [aguardando, doOutro, 'abc']) {
      expect(await copiarDoQuestionario(T.ctx, p.id, id, app.db), id).toBeNull();
      expect(await perguntasDoQuestionario(T.ctx, p.id, id, app.db), id).toBeNull();
      expect(await erros(preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, id, corrigido, { db: app.db, now })), id).toEqual({ geral: MSG_QUESTIONARIO.naoEncontrado });
    }
    expect(await leiturasDoQuestionario(T, p.id)).toEqual([]);
    expect(await anamnesesDo(T, p.id)).toEqual([]);
    expect((await envioNoBanco(T, aguardando)).anamneseId).toBeNull();
  });

  it('obrigatória em branco: os erros por pergunta e nada salvo (nem a anamnese, nem o vínculo)', async () => {
    const { T, p, envioId } = await respondido();
    expect(await erros(preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, envioId, { ...corrigido, [MOTIVO]: ' ' }, { db: app.db, now }))).toEqual({ [MOTIVO]: 'Responda: Qual é o principal motivo da consulta?' });
    expect(await anamnesesDo(T, p.id)).toEqual([]);
    expect((await envioNoBanco(T, envioId)).anamneseId).toBeNull();
  });

  it('paciente bloqueado: só consulta (PacienteBloqueadoError); sessão que não é da nutricionista: recusada antes da transação', async () => {
    const { T, p, envioId } = await respondido();
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: now, anonimizarApos: '2046-10-01' }).where(eq(patients.id, p.id)), app.db);
    await expect(preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, envioId, corrigido, { db: app.db, now })).rejects.toBeInstanceOf(PacienteBloqueadoError);
    const paciente = ctxPaciente(T.tenantId, p.id);
    await expect(copiarDoQuestionario(paciente, p.id, envioId, app.db)).rejects.toThrow('anamnese: só a sessão nutri');
    await expect(preencherAnamneseDoQuestionario(paciente, T.tenant, p.id, envioId, corrigido, { db: app.db, now })).rejects.toThrow('anamnese: só a sessão nutri');
  });

  it('a leitura (lista e abertura) traz a origem pelo vínculo — também depois de editar a anamnese; a anamnese comum vem sem', async () => {
    const { T, p, envioId } = await respondido();
    const id = await preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, envioId, corrigido, { db: app.db, now });
    const { respondidoEm } = await envioNoBanco(T, envioId);
    const modeloId = await salvarModelo(T.ctx, null, { nome: 'Consulta', perguntas: [{ tipo: 'texto_curto', rotulo: 'Queixa', obrigatoria: false }] }, app.db);
    const comum = await preencherAnamnese(T.ctx, T.tenant, p.id, modeloId, {}, { db: app.db, now });
    await atualizarAnamnese(T.ctx, p.id, id, { ...corrigido, [MOTIVO]: 'Outro texto' }, app.db);
    expect((await buscarAnamnese(T.ctx, p.id, id, app.db))?.origemQuestionario).toEqual({ respondidoEm });
    expect((await buscarAnamnese(T.ctx, p.id, comum, app.db))?.origemQuestionario).toBeNull();
    const lista = await listarAnamneses(T.ctx, p.id, app.db);
    expect(Object.fromEntries(lista.map((a) => [a.id, a.origemQuestionario]))).toEqual({ [id]: { respondidoEm }, [comum]: null });
  });
});
