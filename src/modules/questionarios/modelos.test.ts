import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoTenant } from '../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../test/planos';
import { RecursoForaDoPlano } from '@/modules/planos/recursos';
import { anamnesisTemplates } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { listarModelos, salvarModelo } from '@/modules/pacientes/anamnese';
import { NOME_MODELO_PADRAO } from '@/modules/pacientes/anamnese-padrao';
import { MSG_QUESTIONARIO, NOME_QUESTIONARIO_PADRAO } from './constantes';
import {
  arquivarQuestionario,
  buscarQuestionario,
  configurarEnvioAutomatico,
  envioAutomaticoAtual,
  listarQuestionarios,
  QuestionarioError,
  salvarQuestionario,
} from './modelos';
import { INTRODUCAO_PADRAO } from './questionario-padrao';

/** Plano 27, Tarefa 2 (US-520, US-522, RN-520 a RN-522, RN-532): os modelos de questionário e o envio automático. */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

const erros = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof QuestionarioError) return e.erros;
    throw e;
  }
  throw new Error('esperava QuestionarioError');
};
const PERGUNTA = [{ tipo: 'texto_curto', rotulo: 'Como foi o mês?', obrigatoria: true }];
const novo = (ctx: TenantContext, nome: string) => salvarQuestionario(ctx, null, { nome, perguntas: PERGUNTA }, app.db);
const linha = async (ctx: TenantContext, id: string) => (await withTenant(ctx, (tx) => tx.select().from(anamnesisTemplates).where(eq(anamnesisTemplates.id, id)), app.db))[0];

describe('questionário padrão (RN-522, spec §6.3)', () => {
  it('a primeira leitura cria o "Questionário pré-consulta" com a abertura e as 12 perguntas da spec — uma vez só, mesmo com leituras simultâneas', async () => {
    const T = await novoTenant(app.db);
    const listas = await Promise.all([listarQuestionarios(T.ctx, app.db), listarQuestionarios(T.ctx, app.db), listarQuestionarios(T.ctx, app.db)]);
    for (const l of listas) expect(l.map((m) => [m.nome, m.padrao, m.perguntas])).toEqual([[NOME_QUESTIONARIO_PADRAO, true, 12]]);
    const m = (await buscarQuestionario(T.ctx, listas[0][0].id, app.db))!;
    expect(m.finalidade).toBe('questionario');
    expect(m.schema.introducao).toBe('Estas perguntas ajudam a aproveitar melhor o tempo da consulta. Responda com calma; se não souber alguma, deixe em branco.');
    expect(m.schema.introducao).toBe(INTRODUCAO_PADRAO);
    expect(m.schema.perguntas.map((p) => [p.rotulo, p.tipo, p.obrigatoria, p.unidade ?? null])).toEqual([
      ['Qual é o principal motivo da consulta?', 'texto_longo', true, null],
      ['Você tem algum problema de saúde diagnosticado? Qual?', 'texto_longo', false, null],
      ['Usa algum medicamento, vitamina ou suplemento? Quais?', 'texto_longo', false, null],
      ['Tem alergia ou intolerância a algum alimento?', 'texto_curto', false, null],
      ['Quantas refeições você faz por dia, em média?', 'numero', false, null],
      ['Quantos copos de água bebe por dia, em média?', 'numero', false, 'copos'],
      ['Pratica atividade física?', 'sim_nao', false, null],
      ['Se pratica, qual e quantas vezes por semana?', 'texto_curto', false, null],
      ['Com que frequência seu intestino funciona?', 'escolha_unica', false, null],
      ['Quantas horas dorme por noite, em média?', 'numero', false, 'horas'],
      ['Há alimentos que você não come ou não gosta? Quais?', 'texto_longo', false, null],
      ['Quer contar mais alguma coisa à sua nutricionista?', 'texto_longo', false, null],
    ]);
    expect(m.schema.perguntas[8].opcoes).toEqual(['Todos os dias', 'A cada 2 ou 3 dias', 'Menos de 3 vezes por semana', 'Não sei']);
    expect(new Set(m.schema.perguntas.map((p) => p.id)).size).toBe(12);
  });

  it('arquivado, não volta (o consultório já teve questionário); o primeiro modelo criado sem passar pela lista também traz o padrão', async () => {
    const T = await novoTenant(app.db);
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    await arquivarQuestionario(T.ctx, padrao.id, app.db);
    expect(await listarQuestionarios(T.ctx, app.db)).toEqual([]);
    expect(await listarQuestionarios(T.ctx, app.db)).toEqual([]);
    await novo(T.ctx, 'Retorno');
    expect((await listarQuestionarios(T.ctx, app.db)).map((m) => m.nome)).toEqual(['Retorno']);
    const U = await novoTenant(app.db);
    const id = await novo(U.ctx, 'Retorno');
    expect((await listarQuestionarios(U.ctx, app.db)).map((m) => [m.nome, m.padrao])).toEqual([[NOME_QUESTIONARIO_PADRAO, true], ['Retorno', false]]);
    await arquivarQuestionario(U.ctx, id, app.db);
    const [padraoU] = await listarQuestionarios(U.ctx, app.db);
    await arquivarQuestionario(U.ctx, padraoU.id, app.db);
    expect(await listarQuestionarios(U.ctx, app.db)).toEqual([]);
  });

  it('o modelo de anamnese (o padrão, um feito à mão e o sugerido pela IA) não aparece nos questionários, e o editor não o abre', async () => {
    const T = await novoTenant(app.db);
    const [anamnese] = await listarModelos(T.ctx, app.db);
    expect(anamnese.nome).toBe(NOME_MODELO_PADRAO);
    const aMao = await salvarModelo(T.ctx, null, { nome: 'Retorno de anamnese', perguntas: PERGUNTA }, app.db);
    const lista = await listarQuestionarios(T.ctx, app.db);
    expect(lista.map((m) => m.nome)).toEqual([NOME_QUESTIONARIO_PADRAO]);
    for (const id of [anamnese.id, aMao, 'abc']) expect(await buscarQuestionario(T.ctx, id, app.db), id).toBeNull();
    // de outro consultório também não
    const B = await novoTenant(app.db);
    expect(await buscarQuestionario(B.ctx, lista[0].id, app.db)).toBeNull();
  });
});

describe('salvar e arquivar (US-520, RN-521)', () => {
  it('cria com a abertura, edita e tira a abertura; nome e abertura inválidos devolvem as mensagens da spec', async () => {
    const T = await novoTenant(app.db);
    const id = await salvarQuestionario(T.ctx, null, { nome: 'Retorno — como foi o mês', perguntas: PERGUNTA, introducao: ' Olá!\r\nResponda com calma. ' }, app.db);
    expect(await linha(T.ctx, id)).toMatchObject({ nome: 'Retorno — como foi o mês', finalidade: 'questionario', padrao: false, envioAuto: null, schema: { introducao: 'Olá!\nResponda com calma.' } });
    await salvarQuestionario(T.ctx, id, { nome: 'Retorno mensal', perguntas: PERGUNTA, introducao: '' }, app.db);
    const m = (await buscarQuestionario(T.ctx, id, app.db))!;
    expect(m.nome).toBe('Retorno mensal');
    expect(m.schema).not.toHaveProperty('introducao');
    expect(await erros(salvarQuestionario(T.ctx, null, { nome: ' ', perguntas: PERGUNTA, introducao: 'x'.repeat(601) }, app.db))).toEqual({
      nome: MSG_QUESTIONARIO.nome,
      introducao: 'Use no máximo 600 caracteres',
    });
    expect(MSG_QUESTIONARIO.nome).toBe('Informe o nome do questionário');
  });

  it('editar um modelo de anamnese, arquivado, de outro consultório ou com id inválido → "Questionário não encontrado."', async () => {
    const T = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const [anamnese] = await listarModelos(T.ctx, app.db);
    const arquivado = await novo(T.ctx, 'Velho');
    await arquivarQuestionario(T.ctx, arquivado, app.db);
    const deB = await novo(B.ctx, 'De B');
    for (const id of [anamnese.id, arquivado, deB, 'abc'])
      expect(await erros(salvarQuestionario(T.ctx, id, { nome: 'X', perguntas: PERGUNTA }, app.db)), id).toEqual({ geral: 'Questionário não encontrado.' });
    expect((await linha(T.ctx, anamnese.id)).nome).toBe(NOME_MODELO_PADRAO);
    expect((await linha(B.ctx, deB)).nome).toBe('De B');
    // arquivar não alcança a anamnese
    await arquivarQuestionario(T.ctx, anamnese.id, app.db);
    expect((await linha(T.ctx, anamnese.id)).arquivadoEm).toBeNull();
  });

  it('só a sessão nutri: outro papel recebe o erro antes de abrir a transação', async () => {
    const T = await novoTenant(app.db);
    const worker: TenantContext = { tenantId: T.tenantId, role: 'worker' };
    const paciente: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: T.nutriId, actorUserId: T.nutriId };
    for (const ctx of [worker, paciente]) {
      await expect(listarQuestionarios(ctx, app.db)).rejects.toThrow('questionarios: só a sessão nutri');
      await expect(salvarQuestionario(ctx, null, { nome: 'X', perguntas: PERGUNTA }, app.db)).rejects.toThrow('questionarios: só a sessão nutri');
      await expect(configurarEnvioAutomatico(ctx, { ligado: false }, { db: app.db })).rejects.toThrow('questionarios: só a sessão nutri');
      await expect(envioAutomaticoAtual(ctx, app.db)).rejects.toThrow('questionarios: só a sessão nutri');
    }
  });
});

describe('envio automático (US-522, RN-532)', () => {
  it('liga, troca de modelo (o anterior desliga na mesma transação) e desliga', async () => {
    const T = await novoTenant(app.db);
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    const outro = await novo(T.ctx, 'Retorno');
    expect(await envioAutomaticoAtual(T.ctx, app.db)).toBeNull();
    await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando: 'primeira', dias: 2 }, { db: app.db });
    expect(await envioAutomaticoAtual(T.ctx, app.db)).toEqual({ modeloId: padrao.id, nome: NOME_QUESTIONARIO_PADRAO, quando: 'primeira', dias: 2 });
    expect(MSG_QUESTIONARIO.automatico.estado({ quando: 'primeira', dias: 2 })).toBe('Envio automático ligado: 2 dias antes da primeira consulta.');
    await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: outro, quando: 'todas', dias: 7 }, { db: app.db });
    expect(await envioAutomaticoAtual(T.ctx, app.db)).toEqual({ modeloId: outro, nome: 'Retorno', quando: 'todas', dias: 7 });
    expect(await linha(T.ctx, padrao.id)).toMatchObject({ envioAuto: null, envioAutoDias: null });
    // o mesmo modelo, com outra regra: continua um só
    await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: outro, quando: 'primeira', dias: 1 }, { db: app.db });
    expect(await envioAutomaticoAtual(T.ctx, app.db)).toMatchObject({ modeloId: outro, quando: 'primeira', dias: 1 });
    // desligado: os outros campos não importam
    await configurarEnvioAutomatico(T.ctx, { ligado: false, quando: 'x' as never, dias: 99 }, { db: app.db });
    expect(await envioAutomaticoAtual(T.ctx, app.db)).toBeNull();
    expect(await linha(T.ctx, outro)).toMatchObject({ envioAuto: null, envioAutoDias: null, arquivadoEm: null });
  });

  it('recusa modelo arquivado, de anamnese, de outro consultório ou inexistente ("Questionário não encontrado."), sem mexer no que estava ligado', async () => {
    const T = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando: 'todas', dias: 3 }, { db: app.db });
    const [anamnese] = await listarModelos(T.ctx, app.db);
    const arquivado = await novo(T.ctx, 'Velho');
    await arquivarQuestionario(T.ctx, arquivado, app.db);
    const deB = await novo(B.ctx, 'De B');
    for (const modeloId of [arquivado, anamnese.id, deB, '00000000-0000-4000-8000-000000000000'])
      expect(await erros(configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId, quando: 'primeira', dias: 2 }, { db: app.db })), modeloId).toEqual({ modeloId: 'Questionário não encontrado.' });
    expect(await envioAutomaticoAtual(T.ctx, app.db)).toMatchObject({ modeloId: padrao.id, quando: 'todas', dias: 3 });
    expect(await linha(T.ctx, anamnese.id)).toMatchObject({ envioAuto: null });
    expect(await linha(B.ctx, deB)).toMatchObject({ envioAuto: null });
  });

  it('valida os campos antes de gravar (nenhum CHECK chega ao Postgres): questionário, quando e 1 a 7 dias', async () => {
    const T = await novoTenant(app.db);
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    const A = MSG_QUESTIONARIO.automatico;
    expect(await erros(configurarEnvioAutomatico(T.ctx, { ligado: true }, { db: app.db }))).toEqual({ modeloId: A.escolhaQuestionario, quando: A.escolhaOpcao, dias: A.escolhaDias });
    expect([A.escolhaQuestionario, A.escolhaOpcao, A.escolhaDias]).toEqual(['Escolha o questionário', 'Escolha uma opção', 'Escolha de 1 a 7 dias']);
    for (const dias of [0, 8, 1.5, -1, Number.NaN])
      expect(await erros(configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando: 'primeira', dias }, { db: app.db })), String(dias)).toEqual({ dias: A.escolhaDias });
    expect(await erros(configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando: 'sempre' as never, dias: 2 }, { db: app.db }))).toEqual({ quando: A.escolhaOpcao });
    expect(await erros(configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: 'abc', quando: 'primeira', dias: 2 }, { db: app.db }))).toEqual({ modeloId: 'Questionário não encontrado.' });
    for (const dias of [1, 7]) {
      await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando: 'primeira', dias }, { db: app.db });
      expect((await envioAutomaticoAtual(T.ctx, app.db))?.dias).toBe(dias);
    }
  });

  it('duas configurações ao mesmo tempo em modelos diferentes: as duas gravam, sem 23505, e fica um só automático', async () => {
    const T = await novoTenant(app.db);
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    const outro = await novo(T.ctx, 'Retorno');
    for (let i = 0; i < 3; i++) {
      await Promise.all([
        configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando: 'primeira', dias: 2 }, { db: app.db }),
        configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: outro, quando: 'todas', dias: 3 }, { db: app.db }),
      ]);
      const ligados = await withTenant(T.ctx, (tx) => tx.select({ id: anamnesisTemplates.id }).from(anamnesisTemplates).where(eq(anamnesisTemplates.envioAuto, 'primeira')), app.db);
      const todas = await withTenant(T.ctx, (tx) => tx.select({ id: anamnesisTemplates.id }).from(anamnesisTemplates).where(eq(anamnesisTemplates.envioAuto, 'todas')), app.db);
      expect(ligados.length + todas.length).toBe(1);
    }
  });

  it('arquivar o modelo do automático desliga e arquiva no mesmo UPDATE (nunca 23514); a lista e o automático ficam vazios dele', async () => {
    const T = await novoTenant(app.db);
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando: 'primeira', dias: 2 }, { db: app.db });
    await arquivarQuestionario(T.ctx, padrao.id, app.db);
    expect(await linha(T.ctx, padrao.id)).toMatchObject({ envioAuto: null, envioAutoDias: null, arquivadoEm: expect.any(Date) });
    expect(await envioAutomaticoAtual(T.ctx, app.db)).toBeNull();
    expect(await listarQuestionarios(T.ctx, app.db)).toEqual([]);
    // arquivar de novo não muda a data (só o ativo é arquivado)
    const antes = (await linha(T.ctx, padrao.id)).arquivadoEm;
    await arquivarQuestionario(T.ctx, padrao.id, app.db);
    expect((await linha(T.ctx, padrao.id)).arquivadoEm).toEqual(antes);
  });
});

describe('guarda de fonte (RN-520): toda leitura de anamnesis_templates filtra a finalidade', () => {
  // o job da 14B só grava modelo de anamnese (a coluna nasce `anamnese` pelo default; CHECK `anamnesis_templates_questionario_sem_ia`)
  const FORA = new Set(['src/modules/ia/modelos-job.ts', 'src/db/rls-guard.ts']);
  const arquivos = readdirSync(path.resolve('src'), { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && /\.tsx?$/.test(d.name) && !/\.test\.tsx?$/.test(d.name))
    .map((d) => path.relative(process.cwd(), path.join(d.parentPath, d.name)).split(path.sep).join('/'))
    .filter((f) => !f.startsWith('src/db/schema/') && !FORA.has(f));

  it('cada select/update/insert em anamnesisTemplates leva a finalidade no mesmo comando; nenhum SQL cru com anamnesis_templates', () => {
    const usam = arquivos.filter((f) => /anamnesisTemplates|\b(from|update|into|join)\s+anamnesis_templates\b/i.test(readFileSync(f, 'utf8')));
    expect(usam.sort()).toEqual(['src/modules/busca/busca.ts', 'src/modules/formularios/formulario-pdf-job.ts', 'src/modules/formularios/formularios.ts', 'src/modules/ia/modelos-sugeridos.ts', 'src/modules/pacientes/anamnese.ts', 'src/modules/questionarios/modelos.ts']); // Plano 28 (T2): a busca lê só a finalidade 'anamnese'; Plano 29 (PR 2): os formulários em branco só da anamnese; a tela dos modelos da IA (24/12/2026) só conta os de anamnese
    const semFiltro: string[] = [];
    for (const f of usam) {
      const fonte = readFileSync(f, 'utf8');
      expect(fonte, f).not.toMatch(/\b(from|update|into|join)\s+anamnesis_templates\b/i);
      for (const m of fonte.matchAll(/\.(from|update|insert)\(anamnesisTemplates\)/g)) {
        const comando = fonte.slice(m.index, fonte.indexOf(';', m.index));
        if (!/finalidade|DA_ANAMNESE|DO_QUESTIONARIO/.test(comando)) semFiltro.push(`${f}: ${comando.slice(0, 80)}`);
      }
    }
    expect(semFiltro).toEqual([]);
  });
});

describe('plano do consultório (Planos e Cobrança, E1-03)', () => {
  const owner = makeDb(inject('ownerDatabaseUrl'));
  afterAll(async () => {
    await owner.pool.end();
  });

  it('ativa/essencial não liga o envio automático e continua podendo desligar', async () => {
    const T = await novoTenant(app.db);
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando: 'todas', dias: 2 }, { db: app.db });
    await definirAssinaturaDeTeste(owner.db, T.tenantId, 'ativa', 'essencial');
    await expect(configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando: 'primeira', dias: 3 }, { db: app.db })).rejects.toBeInstanceOf(RecursoForaDoPlano);
    expect((await envioAutomaticoAtual(T.ctx, app.db))?.quando).toBe('todas');
    await configurarEnvioAutomatico(T.ctx, { ligado: false }, { db: app.db });
    expect(await envioAutomaticoAtual(T.ctx, app.db)).toBeNull();
  });

  it('ativa/consultorio e isenta ligam', async () => {
    for (const [estado, plano] of [['ativa', 'consultorio'], ['isenta', null]] as const) {
      const T = await novoTenant(app.db);
      await definirAssinaturaDeTeste(owner.db, T.tenantId, estado, plano);
      const [padrao] = await listarQuestionarios(T.ctx, app.db);
      await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando: 'todas', dias: 2 }, { db: app.db });
      expect((await envioAutomaticoAtual(T.ctx, app.db))?.modeloId).toBe(padrao.id);
    }
  });
});
