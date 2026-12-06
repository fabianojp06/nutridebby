import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { avaliacaoCheia, PERC_GORDURA_BIA, PROIBIDOS_DA_CHEIA } from '../../../test/avaliacao-cheia';
import { makeDb } from '../../../test/db';
import { comItem } from '../../../test/formulas';
import { caminhoAte, fontesDe, grafoDeImports } from '../../../test/grafo-de-imports';
import { cadastroCompletoNoBanco, pacienteAutorizado, PROIBIDOS_DO_CADASTRO, prontuarioCompleto } from '../../../test/ia';
import { mensagemNoBanco } from '../../../test/ia-nutri';
import { app as appConversa, depsApp, fecharHarnessDaConversa, pronto } from '../../../test/ia-nutri-conversa';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { planoEmRascunho } from '../../../test/plano';
import { closeDb } from '@/db/client';
import {
  anamneses,
  anthropometry,
  consultationNotes,
  consultations,
  diaryEntries,
  energyCalcs,
  exams,
  mealItems,
  mealPlans,
  meals,
  patients,
  storedFiles,
} from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { idTaco } from '@/modules/alimentos/taco';
import { CIRCUNFERENCIAS_DA_IA } from '@/modules/pacientes/antropometria-constantes';
import { hojeNoFuso, idadeEm } from '@/modules/pacientes/datas';
import { FORMULAS } from '@/modules/pacientes/formulas-gasto';
import { ligarLista } from '@/modules/plano-alimentar/ligados';
import { salvarLista } from '@/modules/plano-alimentar/listas';
import { publicarPlano } from '@/modules/plano-alimentar/publicacao';
import { CATEGORIAS, CATEGORIAS_DA_IA_NUTRI, CATEGORIAS_POR_USO, FRASE_DA_CATEGORIA, FRASE_DA_CATEGORIA_IA_NUTRI } from './campos-enviados';
import { montarContexto } from './nutri-paciente/contexto';
import { perguntar } from './nutri-paciente/conversa';
import { montarPedidoDoRascunho, validarMetas } from './rascunho-dados';
import { montarPedidoDoResumo } from './resumo-dados';

const app = makeDb(inject('appDatabaseUrl'));
// a publicação do plano (Plano 19, abaixo) enfileira o PDF: o boss e o banco padrão fecham também
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});
afterAll(fecharHarnessDaConversa);
/** Plano 18 (RN-282): o nome social do paciente do cenário — só para a máscara; nunca sai. */
const NOME_SOCIAL = 'Rosalinda Prado';
const agora = new Date();
const fuso = 'America/Sao_Paulo';

async function cenario() {
  const T = await novoTenant(app.db);
  const p = await pacienteAutorizado(app.db, T.ctx, { nome: 'Marcadora Silvestre', email: 'marcadora@teste.dev', telefoneE164: '+5511999990000', dataNascimento: '1980-05-17', sexo: 'F' });
  await prontuarioCompleto(app.db, T.ctx, p.id);
  // Plano 18 (RN-282): o cadastro complementar com TODOS os campos preenchidos e um texto livre que cita o nome social
  await cadastroCompletoNoBanco(app.db, T.ctx, p.id, NOME_SOCIAL);
  const w = { tenantId: T.tenantId, role: 'worker' as const };
  await withTenant(
    w,
    (tx) => tx.update(consultations).set({ orientacoesPaciente: 'Rosalinda deve beber mais água (3).' }).where(and(eq(consultations.patientId, p.id), eq(consultations.data, '2026-09-01'))),
    app.db,
  );
  const [pp] = await withTenant(w, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), app.db);
  return { T, p: pp, w };
}
/**
 * O que NUNCA pode sair (§5.4, A-D8, A-D17, D8 (c)): campos do cadastro, ids, data de nascimento, faixa de referência,
 * títulos, comentário, caminhos de arquivo (laudo, foto e original do diário: levam o tenant e um uuid) e a cópia da
 * refeição do plano no diário.
 */
const proibidos = (p: { id: string; tenantId: string; nome: string; email: string; telefoneE164: string | null }) => [
  p.id,
  p.tenantId,
  'Marcadora',
  'Silvestre',
  p.email,
  '999990000',
  '1980-05-17',
  'MARCADOR-REFERENCIA',
  'MARCADOR-TITULO-EXAME',
  'MARCADOR-COMENTARIO',
  'MARCADOR-TITULO-PLANO',
  'MARCADOR-LAUDO',
  'MARCADOR-FOTO',
  'MARCADOR-REFEICAO-PLANO',
  '/exame/',
  '/diario_foto',
  // Plano 18 (RN-282): o cadastro complementar nunca vai à IA; o nome social só serve para a máscara
  'Rosalinda',
  ...PROIBIDOS_DO_CADASTRO,
];

/**
 * D8 (c): todo id do banco do prontuário do paciente — de cada tabela que a montagem lê (atendimentos, notas, medidas,
 * cálculos, exames, anamnese, diário, plano, refeições e itens), os alimentos do catálogo (`food_id`), as perguntas da
 * anamnese (chaves das respostas) e as linhas e os caminhos de `stored_files`. Nenhum pode aparecer no JSON.
 */
async function idsDoProntuario(w: TenantContext, patientId: string): Promise<string[]> {
  return withTenant(
    w,
    async (tx) => {
      const ids = (rs: { id: string }[]) => rs.map((r) => r.id);
      const ana = await tx.select().from(anamneses).where(eq(anamneses.patientId, patientId));
      const its = await tx.select().from(mealItems).where(eq(mealItems.patientId, patientId));
      const arqs = await tx.select().from(storedFiles).where(eq(storedFiles.patientId, patientId));
      const todos = [
        ...ids(await tx.select({ id: consultations.id }).from(consultations).where(eq(consultations.patientId, patientId))),
        ...ids(await tx.select({ id: consultationNotes.id }).from(consultationNotes).where(eq(consultationNotes.patientId, patientId))),
        ...ids(await tx.select({ id: anthropometry.id }).from(anthropometry).where(eq(anthropometry.patientId, patientId))),
        ...ids(await tx.select({ id: energyCalcs.id }).from(energyCalcs).where(eq(energyCalcs.patientId, patientId))),
        ...ids(await tx.select({ id: exams.id }).from(exams).where(eq(exams.patientId, patientId))),
        ...ids(await tx.select({ id: diaryEntries.id }).from(diaryEntries).where(eq(diaryEntries.patientId, patientId))),
        ...ids(await tx.select({ id: mealPlans.id }).from(mealPlans).where(eq(mealPlans.patientId, patientId))),
        ...ids(await tx.select({ id: meals.id }).from(meals).where(eq(meals.patientId, patientId))),
        ...ids(ana),
        ...ana.flatMap((a) => [...a.templateSnapshot.perguntas.map((q) => q.id), ...Object.keys(a.respostas)]),
        ...ids(its),
        ...its.map((i) => i.foodId),
        ...ids(arqs),
        ...arqs.map((a) => a.caminho),
      ];
      const unicos = [...new Set(todos)];
      // o cenário tem de ter cada fonte (senão a guarda passaria em vazio): 4 atendimentos, 4 notas, 6 medidas, 3 cálculos,
      // 2 exames, 3 registros do diário, 1 plano, 1 refeição, 1 anamnese, 2 perguntas, 1 item, 1 alimento, 3 arquivos e 3 caminhos
      expect(unicos).toHaveLength(35);
      return unicos;
    },
    app.db,
  );
}

describe('F2 (parecer 3.2 (ii)) / D8: o que sai bate com o texto da autorização', () => {
  it('resumo: só as categorias do uso, nada proibido, nenhum id do banco; notas só com a caixa', async () => {
    const { p, w } = await cenario();
    const sem = await withTenant(w, (tx) => montarPedidoDoResumo(tx, p, { notasPrivadas: false, agora, fuso }), app.db);
    const com = await withTenant(w, (tx) => montarPedidoDoResumo(tx, p, { notasPrivadas: true, agora, fuso }), app.db);
    const ids = await idsDoProntuario(w, p.id);
    for (const pedido of [sem, com]) {
      for (const k of Object.keys(pedido.dados)) expect(CATEGORIAS_POR_USO.resumo_historico).toContain(k);
      const json = JSON.stringify(pedido.dados);
      for (const x of proibidos(p)) expect(json, x).not.toContain(x);
      for (const id of ids) expect(json, id).not.toContain(id);
      // o registro do diário com foto e a resposta ao plano está no pedido (sem a foto nem a refeição copiada), e o exame com laudo também
      expect((pedido.dados.diario as { resposta: string | null }[]).map((d) => d.resposta)).toContain('outra_coisa');
      expect(pedido.dados.exames).toHaveLength(2);
      expect(json).toContain('[removido]');
      expect(json).toContain('[removido] deve beber mais água (3).'); // o nome social mascarado no texto livre (RN-282)
      expect(pedido.bytes).toBe(Buffer.byteLength(json, 'utf8'));
    }
    expect(sem.dados).not.toHaveProperty('notas');
    expect(JSON.stringify(sem.dados)).not.toContain('MARCADOR-NOTA');
    expect(com.dados.notas).toHaveLength(4);
    expect(JSON.stringify(com.dados.notas)).toContain('MARCADOR-NOTA 0: [removido] comenta ansiedade.');
    expect(sem.dados.idade).toBe(idadeEm('1980-05-17', hojeNoFuso(fuso, agora)));
    expect(sem.dados.sexo).toBe('F');
    expect(sem.carimbo).toMatch(/^[0-9a-f]{64}$/);
    expect(sem.carimbo).not.toBe(com.carimbo); // a escolha das notas entra no carimbo (D11)
    // o mesmo prontuário, montado de novo, dá o mesmo carimbo (RN-120 "Reaproveitar")
    const de_novo = await withTenant(w, (tx) => montarPedidoDoResumo(tx, p, { notasPrivadas: false, agora, fuso }), app.db);
    expect(de_novo.carimbo).toBe(sem.carimbo);
  });

  it('resumo: quantidades da RN-120 / D10 (10 medidas, 3 cálculos, 10 exames, 1 anamnese, 10 atendimentos, diário de 30 dias)', async () => {
    const { p, w } = await cenario();
    const r = await withTenant(w, (tx) => montarPedidoDoResumo(tx, p, { notasPrivadas: false, agora, fuso }), app.db);
    const d = r.dados as Record<string, unknown[]>;
    expect(d.medidas).toHaveLength(6);
    expect(d.gasto).toHaveLength(3);
    expect(d.exames).toHaveLength(2);
    expect(d.orientacoes).toHaveLength(4);
    expect(d.diario).toHaveLength(2); // o de 40 dias fica fora
    expect(r.fontes.map((f) => f.indice)).toEqual(r.fontes.map((_, i) => `#${i + 1}`));
    expect(r.fontes.find((f) => f.rotulo === 'antropometria de 01/04/2026')).toBeTruthy();
    expect(r.tabela.find((l) => l.rotulo === 'Peso')?.texto).toMatch(/^82,4 kg em 01\/04\/2026 → 78,9 kg em 01\/09\/2026 \(−3,5 kg\)$/);
    expect(r.tabela.find((l) => l.rotulo === 'Glicose')?.texto).toBe('110 mg/dL em 01/06/2026 → 98 mg/dL em 01/09/2026 (−12 mg/dL)');
    expect(r.vazio).toBe(false);
  });

  it('resumo: mudar um registro usado muda o carimbo; lançar o mesmo prontuário em outro paciente não mexe no deste (D11)', async () => {
    const { T, p, w } = await cenario();
    const antes = await withTenant(w, (tx) => montarPedidoDoResumo(tx, p, { notasPrivadas: false, agora, fuso }), app.db);
    const outro = await pacienteAutorizado(app.db, T.ctx);
    await prontuarioCompleto(app.db, T.ctx, outro.id);
    const igual = await withTenant(w, (tx) => montarPedidoDoResumo(tx, p, { notasPrivadas: false, agora, fuso }), app.db);
    expect(igual.carimbo).toBe(antes.carimbo);
    await withTenant(w, (tx) => tx.update(consultations).set({ orientacoesPaciente: 'Beber água.', updatedAt: new Date() }).where(eq(consultations.patientId, p.id)), app.db);
    const depois = await withTenant(w, (tx) => montarPedidoDoResumo(tx, p, { notasPrivadas: false, agora, fuso }), app.db);
    expect(depois.carimbo).not.toBe(antes.carimbo);
  });

  it('prontuário vazio → vazio (US-120 "Prontuário vazio")', async () => {
    const T = await novoTenant(app.db);
    const p = await pacienteAutorizado(app.db, T.ctx);
    const r = await withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => montarPedidoDoResumo(tx, p, { notasPrivadas: true, agora, fuso }), app.db);
    expect(r.vazio).toBe(true);
    expect(r.fontes).toEqual([]);
    expect(r.tabela).toEqual([]);
  });

  it('rascunho: só idade, sexo, metas e — com a caixa — a anamnese; restrições mascaradas', async () => {
    const { p, w } = await cenario();
    const v = validarMetas({ metaKcal: '1800', proteinaPct: '20', carboidratoPct: '50', lipidioPct: '30', refeicoes: [{ nome: 'Almoço', horario: '12:00' }], restricoes: 'Marcadora não come carne. Rosalinda Prado evita lactose.', considerarAnamnese: false });
    if (!v.ok) throw new Error('metas');
    const ids = await idsDoProntuario(w, p.id);
    const sem = await withTenant(w, (tx) => montarPedidoDoRascunho(tx, p, v.metas, { agora, fuso }), app.db);
    expect(Object.keys(sem.dados).sort()).toEqual(['idade', 'metas', 'sexo']);
    for (const x of proibidos(p)) expect(JSON.stringify(sem.dados), x).not.toContain(x);
    for (const id of ids) expect(JSON.stringify(sem.dados), id).not.toContain(id);
    const com = await withTenant(w, (tx) => montarPedidoDoRascunho(tx, p, { ...v.metas, considerarAnamnese: true }, { agora, fuso }), app.db);
    expect(Object.keys(com.dados).sort()).toEqual(['anamnese', 'idade', 'metas', 'sexo']);
    for (const k of Object.keys(com.dados)) expect(CATEGORIAS_POR_USO.rascunho_plano).toContain(k);
    for (const x of proibidos(p)) expect(JSON.stringify(com.dados), x).not.toContain(x);
    for (const id of ids) expect(JSON.stringify(com.dados), id).not.toContain(id);
    expect(JSON.stringify(com.dados)).toContain('[removido] não come carne. [removido] evita lactose.');
    expect(JSON.stringify(com.dados)).toContain('[removido] trabalha à noite.');
    expect(com.bytes).toBe(Buffer.byteLength(JSON.stringify(com.dados), 'utf8'));
  });
});

/**
 * Plano 19 (D26, RN-255): o plano publicado em texto livre com a lista de substituição ligada, pelos serviços de verdade; o
 * texto livre e a orientação da lista levam um marcador e o primeiro nome do paciente.
 */
async function planoLivreComLista(T: TenantDeTeste, patientId: string): Promise<void> {
  const plano = await planoEmRascunho(app.db, T, patientId, {
    modo: 'livre',
    refeicoes: [{ nome: 'Almoço', horario: '12:00', itens: [], descricaoLivre: 'MARCADOR-TEXTO-LIVRE: Marcadora come arroz e feijão.' }],
  });
  const { id: listaId } = await salvarLista(
    T.ctx,
    null,
    {
      nome: 'Trocas',
      orientacao: 'MARCADOR-ORIENTACAO-LISTA: Marcadora troca dentro do grupo.',
      grupos: [{ id: randomUUID(), nome: 'Carboidratos — 1 porção', itens: [{ id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: null }] }],
    },
    { db: app.db },
  );
  await ligarLista(T.ctx, { planId: plano.planId, patientId }, listaId, { db: app.db });
  const r = await publicarPlano(T.ctx, patientId, plano.planId, { db: app.db });
  if (r.avisos) await publicarPlano(T.ctx, patientId, plano.planId, { db: app.db }, { confirmarAvisos: r.avisos });
}

describe('Plano 19 (D26, RN-255): texto livre e lista de substituição', () => {
  it('o resumo da IA da nutricionista não manda o texto livre nem a lista (D26: refeição livre sem itens e sem o texto); a IA Nutri recebe os dois mascarados', async () => {
    const T = await novoTenant(app.db);
    const p = await pacienteAutorizado(app.db, T.ctx, { nome: 'Marcadora Silvestre', email: 'marcadora@teste.dev' });
    await planoLivreComLista(T, p.id);
    const w = { tenantId: T.tenantId, role: 'worker' as const };
    const [pp] = await withTenant(w, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), app.db);
    const pedido = await withTenant(w, (tx) => montarPedidoDoResumo(tx, pp, { notasPrivadas: true, agora, fuso }), app.db);
    const json = JSON.stringify(pedido.dados);
    for (const x of ['MARCADOR-TEXTO-LIVRE', 'MARCADOR-ORIENTACAO-LISTA', 'Carboidratos', 'Trocas', 'Marcadora']) expect(json, x).not.toContain(x);
    // nada novo sai (RN-109): a refeição com as mesmas chaves de antes, sem itens
    const plano = pedido.dados.plano as { refeicoes: Record<string, unknown>[] };
    expect(Object.keys(plano).sort()).toEqual(['indice', 'orientacoes', 'publicado_em', 'refeicoes']);
    expect(plano.refeicoes).toEqual([{ nome: 'Almoço', horario: '12:00', itens: [] }]);

    // IA Nutri: o texto livre e a orientação da lista entram, com o nome do paciente mascarado
    const mensagemId = await mensagemNoBanco(app.db, T.tenantId, p.id, { texto: 'o que tem no almoço?' });
    const c = (await montarContexto(app.db, { tenantId: T.tenantId, patientId: p.id, mensagemId }))!;
    expect(c.corpo).toContain('MARCADOR-TEXTO-LIVRE: [removido] come arroz e feijão.');
    expect(c.corpo).toContain('MARCADOR-ORIENTACAO-LISTA: [removido] troca dentro do grupo.');
    expect(c.corpo).not.toMatch(/Marcadora|Silvestre|marcadora@/);
  });
});

describe('Plano 15 (§7.3): o contrato do que sai na conversa da IA Nutri', () => {
  it('CATEGORIAS_DA_IA_NUTRI é exatamente plano, orientações e perguntas, todas em CATEGORIAS', () => {
    expect(CATEGORIAS_DA_IA_NUTRI).toEqual(['plano', 'orientacoes', 'perguntas']);
    for (const c of CATEGORIAS_DA_IA_NUTRI) expect(CATEGORIAS).toContain(c);
    expect(Object.keys(FRASE_DA_CATEGORIA_IA_NUTRI).sort()).toEqual([...CATEGORIAS_DA_IA_NUTRI].sort());
  });
  it('CATEGORIAS_POR_USO da 14B não muda: "perguntas" não está em nenhum uso da nutricionista (a autorização 1.1 não muda)', () => {
    expect(CATEGORIAS_POR_USO).toEqual({
      resumo_historico: ['idade', 'sexo', 'medidas', 'gasto', 'exames', 'anamnese', 'orientacoes', 'plano', 'diario', 'notas'],
      rascunho_plano: ['idade', 'sexo', 'anamnese', 'metas'],
    });
    expect(Object.values(CATEGORIAS_POR_USO).flat()).not.toContain('perguntas');
    expect(FRASE_DA_CATEGORIA.perguntas).toBe(FRASE_DA_CATEGORIA_IA_NUTRI.perguntas);
  });
});

describe('Plano 21 (RN-346, AF-D5, C-339, CS-332): a avaliação "cheia" no resumo — lista fechada, nada novo', () => {
  it('circunferencias_cm só com CIRCUNFERENCIAS_DA_IA; gordura_pct só de dobras; peso, altura e IMC nulos quando estimados; IMC nulo na gestante; nenhuma chave nova', async () => {
    const T = await novoTenant(app.db);
    const p = await pacienteAutorizado(app.db, T.ctx, { dataNascimento: '1980-05-17', sexo: 'F' });
    const base = { tenantId: T.tenantId, patientId: p.id };
    await withTenant(
      T.ctx,
      (tx) =>
        tx.insert(anthropometry).values([
          { ...base, data: '2026-06-01', pesoKg: 80.4, alturaCm: 170, protocolo: 'jp3', percGordura: 30.5, circunferencias: { braco: 31, cintura: 90, pescoco: 34 } },
          avaliacaoCheia({ ...base, data: '2026-07-01', pesoKg: 77.77, alturaCm: 170 }),
          { ...base, data: '2026-08-01', pesoKg: 79.3, alturaCm: 170, metodoComposicao: 'nenhum', fase: 'gestante', idadeGestacionalDias: 180, pesoPreGestacionalKg: 58 },
          { ...base, data: '2026-09-01', pesoKg: 76, alturaCm: 168.5, alturaEstimada: true, metodoComposicao: 'dobras', fase: 'adulto', protocolo: 'jp3', percGordura: 28.1, dobrasMm: { triceps: 18 } },
          { ...base, data: '2026-09-02', pesoKg: 75.5, alturaCm: 170, metodoComposicao: 'weltman', fase: 'adulto', percGordura: 33.3, weltmanCm: { abdome_1: 96, abdome_2: 98 } },
        ]),
      app.db,
    );
    const w = { tenantId: T.tenantId, role: 'worker' as const };
    const [pp] = await withTenant(w, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), app.db);
    const r = await withTenant(w, (tx) => montarPedidoDoResumo(tx, pp, { notasPrivadas: true, agora, fuso }), app.db);
    type Medida = { indice: string; data: string; peso_kg: number | null; altura_cm: number | null; imc: number | null; gordura_pct: number | null; circunferencias_cm: Record<string, number> };
    const medidas = r.dados.medidas as Medida[];
    expect(medidas.map((m) => m.data)).toEqual(['2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-09-02']);
    for (const m of medidas) {
      expect(Object.keys(m).sort(), m.data).toEqual(['altura_cm', 'circunferencias_cm', 'data', 'gordura_pct', 'imc', 'indice', 'peso_kg']);
      for (const k of Object.keys(m.circunferencias_cm)) expect(CIRCUNFERENCIAS_DA_IA, `${m.data}: ${k}`).toContain(k);
    }
    const [legada, cheia, gestante, dobras, weltman] = medidas;
    expect(legada).toMatchObject({ peso_kg: 80.4, altura_cm: 170, imc: 27.82, gordura_pct: 30.5, circunferencias_cm: { braco: 31, cintura: 90 } });
    expect(legada.circunferencias_cm).not.toHaveProperty('pescoco');
    // a cheia: gestante, bioimpedância, peso estimado → peso, altura e IMC nulos (RN-340), mesmo com a altura medida
    expect(cheia).toMatchObject({ peso_kg: null, altura_cm: null, imc: null, gordura_pct: null });
    expect(Object.keys(cheia.circunferencias_cm).sort()).toEqual([...CIRCUNFERENCIAS_DA_IA].sort());
    expect(gestante).toMatchObject({ peso_kg: 79.3, altura_cm: 170, imc: null, gordura_pct: null, circunferencias_cm: {} });
    // peso ou altura estimados: peso, altura e IMC nulos (RN-340, minimização), mesmo com o peso medido
    expect(dobras).toMatchObject({ peso_kg: null, altura_cm: null, imc: null, gordura_pct: 28.1 });
    expect(weltman).toMatchObject({ peso_kg: 75.5, altura_cm: 170, imc: 26.12, gordura_pct: null });
    const json = JSON.stringify(r.dados);
    for (const x of PROIBIDOS_DA_CHEIA) expect(json, x).not.toContain(x);
    // 170 não entra na varredura: é a altura medida das outras avaliações (a da cheia é conferida no objeto acima)
    for (const n of [PERC_GORDURA_BIA, 33.3, 77.77, 26.91, 27.44, 168.5, 76]) expect(json, String(n)).not.toMatch(new RegExp(`:${n}[,}]`));
    expect(Object.keys(r.dados).sort()).toEqual(['idade', 'medidas', 'sexo']);
  });
});

describe('Plano 18 (RN-282): o contexto da IA Nutri com o cadastro complementar preenchido', () => {
  it('nada do cadastro sai; o nome social citado na pergunta e nas orientações sai mascarado', async () => {
    const { T, p, ctxP } = await pronto();
    await cadastroCompletoNoBanco(appConversa.db, T.ctx, p.id, 'Joana Prado');
    await withTenant(
      T.ctx,
      (tx) => tx.update(consultations).set({ orientacoesPaciente: 'Joana, caminhe 30 minutos por dia.' }).where(and(eq(consultations.patientId, p.id), eq(consultations.data, '2026-08-01'))),
      appConversa.db,
    );
    const { mensagemId } = await perguntar(ctxP, 'sou a Joana Prado, posso trocar a banana?', depsApp);
    const c = (await montarContexto(appConversa.db, { tenantId: T.tenantId, patientId: p.id, mensagemId: mensagemId! }))!;
    for (const saida of [JSON.stringify(c.dados), c.corpo]) {
      for (const x of ['Joana', ...PROIBIDOS_DO_CADASTRO]) expect(saida, x).not.toContain(x);
    }
    expect(c.corpo).toContain('sou a [removido], posso trocar a banana?');
    expect(c.dados.orientacoes).toContainEqual({ indice: '#A2', data: '2026-08-01', texto: '[removido], caminhe 30 minutos por dia.' });
  });
});

describe('Plano 27 (RN-552, QP-D24): nada do questionário, do recordatório nem das metas vai à IA', () => {
  /** Os módulos e as tabelas do Plano 27 (os módulos do recordatório e das metas entram nas Tarefas 7 a 9). */
  const MODULO = /(^|\/)(questionarios|recordatorio|metas)(\/|$)/;
  const TABELAS = /questionario_envios|questionarioEnvios|recordatorio_itens|recordatorioItens|\brecordatorios\b|metas_(modelos|paciente|registros)|metas(Modelos|Paciente|Registros)\b/;
  /**
   * Leitura das tabelas novas fora de src/modules/ia (no grafo): a tabela do Drizzle ou o SQL cru que a usa — o nome solto
   * num comentário (os rótulos de `plataforma/audit.ts`) não é leitura.
   */
  const LEITURA = /\b(questionarioEnvios|recordatorioItens|metasModelos|metasPaciente|metasRegistros)\b|\b(from|join|update|into)\s+"?(questionario_envios|recordatorios|recordatorio_itens|metas_modelos|metas_paciente|metas_registros)\b/i;
  /** Só texto (constantes e limites, sem banco): a IA alcança `questionarios/constantes.ts` por `anamnese-tipos.ts` (RN-521). */
  const SO_TEXTO = new Set(['src/modules/questionarios/constantes.ts', 'src/modules/recordatorio/constantes.ts', 'src/modules/metas/constantes.ts']);
  const fontes = readdirSync('src/modules/ia', { recursive: true, encoding: 'utf8' })
    .map((f) => path.join('src/modules/ia', f))
    .filter((f) => /\.(tsx?|jsx?|mjs|cjs|sql)$/.test(f) && !f.endsWith('campos-enviados.test.ts'));

  it('nenhum arquivo de src/modules/ia/** (testes incluídos) importa os módulos do Plano 27 nem cita as tabelas novas', () => {
    expect(fontes.length).toBeGreaterThan(10);
    const importam = fontes.filter((f) => [...readFileSync(f, 'utf8').matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/g)].some((m) => MODULO.test(m[1])));
    expect(importam).toEqual([]);
    expect(fontes.filter((f) => TABELAS.test(readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('pelo grafo (também por caminho indireto): a IA só alcança as constantes de texto, e nenhum arquivo alcançado lê as tabelas novas', () => {
    const g = grafoDeImports(fontesDe('src/modules/ia'));
    expect(g.arquivos.has('src/db/tenant.ts')).toBe(true); // o grafo anda de verdade
    const modulos = [...g.arquivos.keys()].filter((a) => /^src\/modules\/(questionarios|recordatorio|metas)\//.test(a) && !SO_TEXTO.has(a));
    expect(modulos.map((a) => caminhoAte(g, a).join(' → '))).toEqual([]);
    const leem = [...g.arquivos.keys()].filter((a) => !a.startsWith('src/db/schema/') && !SO_TEXTO.has(a) && LEITURA.test(readFileSync(a, 'utf8')));
    expect(leem.map((a) => caminhoAte(g, a).join(' → '))).toEqual([]);
  });

  it('as regras pegam o que deveriam', () => {
    expect(MODULO.test('@/modules/questionarios/envios')).toBe(true);
    expect(MODULO.test('../metas/registro')).toBe(true);
    // T7b: as metas da equipe (equipe.ts) e a seção do Início (ficha/secoes/metas.ts) leem metas_paciente e metas_registros
    expect(MODULO.test('@/modules/metas/equipe')).toBe(true);
    expect(LEITURA.test('tx.select(COLUNAS).from(metasPaciente)')).toBe(true);
    expect(LEITURA.test('.from(metasRegistros)')).toBe(true);
    expect(LEITURA.test('// a meta (metas_paciente) é dado de saúde')).toBe(false);
    expect(MODULO.test('./questionarios-de-outra-coisa')).toBe(false);
    expect(TABELAS.test('select * from questionario_envios')).toBe(true);
    expect(TABELAS.test('tx.select().from(metasRegistros)')).toBe(true);
    expect(LEITURA.test('tx.select().from(questionarioEnvios)')).toBe(true);
    expect(LEITURA.test('sql`select 1 from questionario_envios where …`')).toBe(true);
    expect(LEITURA.test('// o envio (gatilho de questionario_envios) e a resposta')).toBe(false);
  });
});

describe('Plano 21 (RN-346, RN-340, AF-D70): o gasto no resumo — as chaves de hoje, sem TMB no EER e sem kcal de cálculo com medida estimada', () => {
  it('EER → tmb_kcal e fator_atividade nulos; peso ou altura estimados → tmb_kcal e get_kcal nulos; nenhuma chave nova', async () => {
    const T = await novoTenant(app.db);
    const p = await pacienteAutorizado(app.db, T.ctx, { dataNascimento: '1980-05-17', sexo: 'F' });
    const base = { tenantId: T.tenantId, patientId: p.id, pesoKg: 70, alturaCm: 165, idade: 46, sexo: 'F' };
    await withTenant(
      T.ctx,
      (tx) =>
        tx.insert(energyCalcs).values([
          { ...base, formula: 'mifflin', fatorAtividade: 1.5, tmb: 1401.25, get: 2101.875, createdAt: new Date('2026-09-01T15:00:00Z') },
          {
            ...base,
            formula: 'eer_2005',
            fatorAtividade: null,
            tmb: null,
            get: 2233.4,
            nivelAtividade: 'ativo',
            createdAt: new Date('2026-09-02T15:00:00Z'),
          },
          {
            ...base,
            formula: 'mifflin',
            fatorAtividade: 1.4,
            tmb: 1388.75,
            get: 1944.25,
            pesoEstimado: true,
            fatorInjuria: 1.2,
            injuriaMotivo: 'sepse',
            pesoDesejadoKg: 65,
            prazoDias: 90,
            energiaObjetivo: 1516.472222,
            atividades: [{ id: 'caminhada_moderada', met: 3.5, minutosDia: 30, diasSemana: 5 }],
            createdAt: new Date('2026-09-03T15:00:00Z'),
          },
        ]),
      app.db,
    );
    const w = { tenantId: T.tenantId, role: 'worker' as const };
    const [pp] = await withTenant(w, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), app.db);
    const r = await withTenant(w, (tx) => montarPedidoDoResumo(tx, pp, { notasPrivadas: true, agora, fuso }), app.db);
    const gasto = r.dados.gasto as Record<string, unknown>[];
    expect(gasto).toHaveLength(3);
    for (const g of gasto) expect(Object.keys(g).sort()).toEqual(['data', 'fator_atividade', 'formula', 'get_kcal', 'indice', 'tmb_kcal']);
    const [mifflin, eer, estimado] = gasto;
    expect(mifflin).toMatchObject({ formula: 'mifflin', fator_atividade: 1.5, tmb_kcal: 1401, get_kcal: 2102 });
    expect(eer).toMatchObject({ formula: 'eer_2005', fator_atividade: null, tmb_kcal: null, get_kcal: 2233 });
    // RN-340: a TMB e o GET deixariam a IA inferir o peso estimado
    expect(estimado).toMatchObject({ formula: 'mifflin', fator_atividade: null, tmb_kcal: null, get_kcal: null });
    const json = JSON.stringify(r.dados);
    for (const x of ['ativo', 'sepse', 'caminhada', '1516', '1944', '1389', '65', 'nivel', 'mlg', 'objetivo', 'injuria', 'atividades']) expect(json, x).not.toContain(x);
  });
});

describe('Plano 21 (revisão da T10, T10-N1): a conta do gasto não entrega a MLG, a injúria nem as atividades à IA', () => {
  it('Katch-McArdle com MLG de bioimpedância → tmb_kcal e get_kcal nulos; Mifflin com injúria ou com atividades → tmb_kcal e fator_atividade nulos, get_kcal presente', async () => {
    const T = await novoTenant(app.db);
    const p = await pacienteAutorizado(app.db, T.ctx, { dataNascimento: '1980-05-17', sexo: 'F' });
    const base = { tenantId: T.tenantId, patientId: p.id, pesoKg: 70, alturaCm: 165, idade: 46, sexo: 'F' };
    await comItem(FORMULAS, 'katch_mcardle', { validada: true }, async () => {
      await withTenant(
        T.ctx,
        (tx) =>
          tx.insert(energyCalcs).values([
            {
              ...base,
              formula: 'katch_mcardle',
              fatorAtividade: 1.5,
              tmb: 1449.4,
              get: 2174.1,
              mlgKg: 50,
              mlgMetodo: 'bioimpedancia',
              mlgAnthropometryId: randomUUID(),
              createdAt: new Date('2026-09-01T15:00:00Z'),
            },
            { ...base, formula: 'mifflin', fatorAtividade: 1.5, tmb: 1401.25, get: 2312.0625, fatorInjuria: 1.1, injuriaMotivo: 'sepse', createdAt: new Date('2026-09-02T15:00:00Z') },
            {
              ...base,
              formula: 'mifflin',
              fatorAtividade: 1.3,
              tmb: 1401.25,
              get: 1884.1,
              atividades: [{ id: 'caminhada_moderada', met: 3.5, minutosDia: 30, diasSemana: 5 }],
              createdAt: new Date('2026-09-03T15:00:00Z'),
            },
          ]),
        app.db,
      );
      const w = { tenantId: T.tenantId, role: 'worker' as const };
      const [pp] = await withTenant(w, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), app.db);
      const r = await withTenant(w, (tx) => montarPedidoDoResumo(tx, pp, { notasPrivadas: true, agora, fuso }), app.db);
      const [katch, injuria, atividades] = r.dados.gasto as Record<string, unknown>[];
      for (const g of [katch, injuria, atividades]) expect(Object.keys(g).sort()).toEqual(['data', 'fator_atividade', 'formula', 'get_kcal', 'indice', 'tmb_kcal']);
      // TMB = 370 + 21,6 × MLG: a TMB ou o GET (com o fator) entregariam a MLG e, com o peso de `medidas`, o %G
      expect(katch).toMatchObject({ formula: 'katch_mcardle', fator_atividade: 1.5, tmb_kcal: null, get_kcal: null });
      // GET = TMB × fator × injúria + atividades: só o GET vai
      expect(injuria).toMatchObject({ formula: 'mifflin', fator_atividade: null, tmb_kcal: null, get_kcal: 2312 });
      expect(atividades).toMatchObject({ formula: 'mifflin', fator_atividade: null, tmb_kcal: null, get_kcal: 1884 });
      const json = JSON.stringify(r.dados);
      for (const n of ['1449', '2174', '1401', '1.1', '1.3']) expect(json, n).not.toContain(n);
    });
  });
});
