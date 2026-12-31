import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import sharp from 'sharp';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { novoConteudo } from '../../../test/conteudos';
import { makeDb } from '../../../test/db';
import { paginasDoPdf, textoDoPdf, textosPorPagina } from '../../../test/pdf';
import { varreduraSo } from '../../../test/varredura';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { closeDb } from '@/db/client';
import { contents, notifications, patients, storedFiles, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { duplicarComoMeu } from '@/modules/alimentos/alimentos';
import { FONTES, MSG_FONTES, seloDaFonte } from '@/modules/alimentos/fontes';
import { MSG_NUTRIENTES } from '@/modules/alimentos/nutrientes';
import { logger } from '@/lib/logger';
import { idTaco } from '@/modules/alimentos/taco';
import { carregarPacienteParaEscrita, PacienteBloqueadoError } from '@/modules/pacientes/base';
import { anexosDoPaciente, anonimizarVencidos } from '@/modules/pacientes/lgpd';
import { COTA_BYTES, resolverCaminho, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { gTexto, totalDoDia } from './calculo';
import { carregarPlano } from './carregar';
import { PdfEmPreparoError, PlanoNaoEncontradoError } from './erros';
import { renderizarPlano } from './plano-pdf';
import { expirarPdfsPendentes, gerarPdfDoPlano, PDF_REFAZER_POR_RODADA, refazerPdfsDePlano } from './plano-pdf-job';
import { salvarComoModelo } from './modelos';
import { caminhoDoPdf } from '@/modules/portal/plano';
import { editarPublicado, pedirNovoPdf, publicarPlano } from './publicacao';
import { ligarConteudo, ligarLista } from './ligados';
import { salvarLista } from './listas';
import { criarRascunho, criarRascunhoTx, salvarRascunho } from './rascunho';
import type { CorpoSalvamento, ItemPlano, ListaLigada, PlanoCompleto } from './tipos';

// Rodada 2 da T13: a varredura da anonimização (listarTenantsParaVarredura) só passa pelos tenants deste arquivo — os
// arquivos de teste rodam em paralelo no mesmo banco, cada um com o seu dataDir (implementação real por baixo)
vi.mock('@/modules/plataforma/tenant-status', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/tenant-status')>();
  return { ...real, listarTenantsParaVarredura: vi.fn(real.listarTenantsParaVarredura) };
});

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});
const dataDir = process.env.DATA_DIR!;
const now = new Date('2026-10-01T15:00:00Z');
/** Anonimização (job retencao-lgpd) só destes tenants. */
const anonimizarSo = (...ts: TenantDeTeste[]) => {
  varreduraSo(...ts);
  return anonimizarVencidos(app.db, now, { dataDir });
};
/**
 * Varredura dos pendentes (job expirar-pdf-plano) só deste tenant. SUS-103: sem isso a varredura abre uma transação por
 * tenant do banco de teste inteiro, e na suíte completa (milhares de tenants dos outros arquivos) cada chamada levava
 * ~14 s com 3000 tenants (três chamadas no teste do pendente esquecido, duas no seguinte): passava dos 30 s. Mesmo molde
 * do anonimizarSo (varreduraSo, SUS-105).
 */
const expirarSo = (T: TenantDeTeste, quando: Date) => {
  varreduraSo(T);
  return expirarPdfsPendentes(app.db, quando);
};
const deps = { db: app.db, now };
const job = (T: TenantDeTeste, planId: string, extra: Partial<Parameters<typeof gerarPdfDoPlano>[1]> = {}) =>
  gerarPdfDoPlano({ tenantId: T.tenantId, planId }, { db: app.db, dataDir, now, ultimaTentativa: false, ...extra });

function conteudo(mostrarCalorias: boolean): CorpoSalvamento {
  const pao = randomUUID();
  return {
    revisao: 0, envio: randomUUID(), titulo: 'Plano de Ana', metaKcal: '2000', mostrarCalorias, orientacoes: 'Beber 2 litros de água por dia.',
    refeicoes: [
      { id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: 'Prato colorido', itens: [
        { id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: { nome: 'colher de sopa cheia', plural: 'colheres de sopa cheias', gramas: 25, qtd: 4 }, substituiItemId: null },
      ] },
      { id: randomUUID(), nome: 'Café da manhã', horario: '07:30', observacao: '', itens: [
        { id: pao, foodId: idTaco(53), quantidadeG: '50', medida: null, substituiItemId: null },
        { id: randomUUID(), foodId: idTaco(551), quantidadeG: '40', medida: null, substituiItemId: pao },
      ] },
    ],
  };
}

async function planoPublicado(T: TenantDeTeste, mostrarCalorias = false) {
  await app.db.update(tenants).set({ crn: 'CRN-3 12345' }).where(eq(tenants.id, T.tenantId));
  const p = await novoPaciente(app.db, T.ctx);
  const { id } = await criarRascunho(T.ctx, p.id, deps);
  await salvarRascunho(T.ctx, id, conteudo(mostrarCalorias), deps);
  await publicarPlano(T.ctx, p.id, id, deps);
  return { p, id };
}

describe('PDF do plano (US-026)', () => {
  it('"Geração na publicação": o worker grava o PDF e o pdf_path; rodar de novo não gera outro', async () => {
    const T = await novoTenant(app.db);
    const { p, id } = await planoPublicado(T);
    expect(await job(T, id)).toBe('pronto');
    const pl = await carregarPlano(T.ctx, id, app.db);
    expect(pl).toMatchObject({ pdfStatus: 'pronto' });
    expect(pl!.pdfPath).toMatch(new RegExp(`^${T.tenantId}/plano_pdf/[0-9a-f-]{36}\\.pdf$`));
    expect(existsSync(resolverCaminho(dataDir, pl!.pdfPath!))).toBe(true);
    expect(await job(T, id)).toBe('ignorado');
    const anexos = await withTenant(T.ctx, (tx) => anexosDoPaciente(tx, p.id), app.db);
    expect(anexos).toContain(pl!.pdfPath); // anonimização (US-018) apaga o PDF do plano
  });

  it('"Conteúdo do PDF": nutricionista, CRN, paciente, data, refeições por horário, medida e gramas, substituição, orientações e fonte; sem calorias por padrão', async () => {
    const T = await novoTenant(app.db);
    const { id } = await planoPublicado(T);
    let pdf: Buffer | null = null;
    await job(T, id, { renderizar: async (d) => (pdf = await renderizarPlano(d)) });
    const texto = textoDoPdf(pdf!);
    for (const t of [
      'Debby Silva', 'CRN-3 12345', 'Paciente: Ana Souza', 'Data: 01/10/2026', 'Plano de Ana',
      'Café da manhã · 07:30', 'Almoço · 12:00', 'Pão, trigo, francês', '50 g',
      'Arroz, tipo 1, cozido', '4 colheres de sopa cheias (100 g)', 'ou Tapioca, com manteiga', 'Prato colorido',
      'Beber 2 litros de água por dia.', 'TACO 4', 'NEPA/UNICAMP', 'Todos os dias', '2 refeições por dia',
    ]) expect(texto, t).toContain(t);
    expect(texto.indexOf('Café da manhã')).toBeLessThan(texto.indexOf('Almoço')); // por horário
    expect(texto).not.toContain('kcal');
    expect(texto).not.toContain('Proteína'); // totais nutricionais só com "Mostrar calorias ao paciente"
    expect(texto).not.toContain('Elaborado com apoio de IA'); // RN-117: sem `ia_origem_em` (plano feito à mão), sem selo
  });

  it('selo (RN-117, A-D13): o plano publicado a partir do rascunho da IA leva "Elaborado com apoio de IA e revisado pela nutricionista" logo depois do título', async () => {
    const T = await novoTenant(app.db);
    await app.db.update(tenants).set({ crn: 'CRN-3 12345' }).where(eq(tenants.id, T.tenantId));
    const p = await novoPaciente(app.db, T.ctx);
    const id = await withTenant(T.ctx, async (tx) => {
      await carregarPacienteParaEscrita(tx, p.id);
      return criarRascunhoTx(tx, T.tenantId, p.id, { iaOrigemEm: now });
    }, app.db);
    await salvarRascunho(T.ctx, id, conteudo(false), deps);
    await publicarPlano(T.ctx, p.id, id, deps);
    let pdf: Buffer | null = null;
    expect(await job(T, id, { renderizar: async (d) => (pdf = await renderizarPlano(d)) })).toBe('pronto');
    const texto = textoDoPdf(pdf!);
    expect(texto).toContain('Elaborado com apoio de IA e revisado pela nutricionista');
    expect(texto.indexOf('Plano de Ana')).toBeLessThan(texto.indexOf('Elaborado com apoio de IA'));
    expect(texto.indexOf('Elaborado com apoio de IA')).toBeLessThan(texto.indexOf('Paciente: Ana Souza'));
  });

  it('"Mostrar calorias ao paciente" marcado: totais por refeição e do dia', async () => {
    const T = await novoTenant(app.db);
    const { id } = await planoPublicado(T, true);
    let pdf: Buffer | null = null;
    await job(T, id, { renderizar: async (d) => (pdf = await renderizarPlano(d)) });
    const texto = textoDoPdf(pdf!);
    expect(texto).toContain('Total do dia: 278 kcal'); // arroz 128 + pão 150 (substituição fora)
    expect(texto).toContain('139 kcal');
    expect(texto).toContain('(-11 kcal)'); // tapioca 139 × pão 150: o "−" (U+2212) do cálculo sai como "-", WinAnsi não tem o glifo
    // US-026: com a opção marcada, os totais do dia incluem os macros (g, 1 casa, vírgula), só dos principais
    const pl = (await carregarPlano(T.ctx, id, app.db))!;
    const t = totalDoDia(pl.refeicoes.map((r) => ({ itens: r.itens })));
    expect(texto).toContain(`Proteína: ${gTexto(t.proteinaG)} g · Carboidrato: ${gTexto(t.carboidratoG)} g · Lipídio: ${gTexto(t.lipidioG)} g · Fibra: ${gTexto(t.fibraG)} g`);
    expect(texto).toMatch(/Proteína: \d+,\d g/);
  });

  it('sem kcal na TACO (substituição ou principal): o item mostra "—" e nenhuma diferença de kcal', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await criarRascunho(T.ctx, p.id, deps);
    const [leite, pao, leite2, pao2] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const item = (i: string, foodId: string, g: string, sub: string | null) => ({ id: i, foodId, quantidadeG: g, medida: null, substituiItemId: sub });
    await salvarRascunho(T.ctx, id, {
      revisao: 0, envio: randomUUID(), titulo: 'Sem kcal', metaKcal: '', mostrarCalorias: true, orientacoes: '',
      refeicoes: [
        { id: randomUUID(), nome: 'Lanche A', horario: '10:00', observacao: '', itens: [item(pao, idTaco(53), '50', null), item(leite, idTaco(458), '200', pao)] }, // substituição sem kcal
        { id: randomUUID(), nome: 'Lanche B', horario: '16:00', observacao: '', itens: [item(leite2, idTaco(458), '200', null), item(pao2, idTaco(53), '50', leite2)] }, // principal sem kcal
      ],
    }, deps);
    await publicarPlano(T.ctx, p.id, id, deps);
    let pdf: Buffer | null = null;
    expect(await job(T, id, { renderizar: async (d) => (pdf = await renderizarPlano(d)) })).toBe('pronto');
    const texto = textoDoPdf(pdf!);
    expect(texto).toContain('ou Leite, de vaca, integral');
    expect(texto).toContain('ou Pão, trigo, francês');
    expect(texto).toContain('150 kcal'); // o pão continua com a própria kcal
    expect(texto).not.toMatch(/\([+-]\d+ kcal\)/); // nenhuma diferença (seria "-150" ou "+150": o item sem valor conta 0)
  });

  it('refeição maior que a página continua na página seguinte: nenhum item ou observação fica de fora', async () => {
    const itens = Array.from({ length: 60 }, (_, k) => ({
      id: randomUUID(), foodId: idTaco(1 + k), nome: `Alimento número ${k + 1}`, fonte: 'taco' as const, origem: 'TACO' as const,
      porCem: { kcal: 100, proteinaG: 1, carboidratoG: 1, lipidioG: 1, fibraG: 1 }, micros: {}, medidas: [],
      quantidadeG: 100, medida: null, medidaCaseiraTxt: null, substituiItemId: null,
    }));
    const plano: PlanoCompleto = {
      id: randomUUID(), patientId: randomUUID(), isTemplate: false, titulo: 'Plano grande', metaKcal: null, energyCalcId: null, status: 'publicado',
      versao: 1, revisao: 1, publicadoEm: now.toISOString(), mostrarCalorias: false, orientacoes: '', modo: 'calculado', macrosPrescritos: null, pdfStatus: 'pendente', pdfPath: null,
      referenciaId: null, referenciaCongelada: null, nutrientesExibidos: [], mostrarMicrosPdf: false,
      refeicoes: [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: 'Observação no fim do almoço', diasSemana: [0, 1, 2, 3, 4, 5, 6], descricaoLivre: null, itens }],
      listas: [],
      conteudos: [],
      origemIa: null,
      iaOrigemEm: null,
    };
    const avisos = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const pdf = await renderizarPlano({ plano, nutricionista: { nome: 'Debby Silva', crn: null }, paciente: 'Ana Souza', data: '01/10/2026', cor: '#047857', logo: null });
      expect(paginasDoPdf(pdf)).toBeGreaterThanOrEqual(2);
      const texto = textoDoPdf(pdf);
      expect(texto).toContain('Alimento número 60');
      expect(texto).toContain('Observação no fim do almoço');
      expect(avisos).not.toHaveBeenCalled(); // o react-pdf avisa quando um bloco sem quebra passa da página (e corta)
    } finally {
      avisos.mockRestore();
    }
  });

  it('6 refeições e 40 itens: PDF em até 5 s de processamento', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await criarRascunho(T.ctx, p.id, deps);
    const refeicoes = Array.from({ length: 6 }, (_, r) => ({
      id: randomUUID(), nome: `Refeição ${r + 1}`, horario: `${String(7 + 2 * r).padStart(2, '0')}:00`, observacao: 'Observação da refeição',
      itens: Array.from({ length: r < 4 ? 7 : 6 }, (_, i) => ({ id: randomUUID(), foodId: idTaco(1 + ((r * 7 + i) % 597)), quantidadeG: '100', medida: null, substituiItemId: null })),
    }));
    await salvarRascunho(T.ctx, id, { revisao: 0, envio: randomUUID(), titulo: 'Grande', metaKcal: '', mostrarCalorias: true, orientacoes: '', refeicoes }, deps);
    await publicarPlano(T.ctx, p.id, id, deps);
    const t0 = performance.now();
    expect(await job(T, id)).toBe('pronto');
    expect(performance.now() - t0).toBeLessThan(5000);
  });

  it('falhas: tenant suspenso e cota esgotada marcam "falhou"; erro na última tentativa marca "falhou"; antes disso a fila tenta de novo', async () => {
    const T1 = await novoTenant(app.db);
    const a = await planoPublicado(T1);
    await app.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, T1.tenantId));
    expect(await job(T1, a.id)).toBe('ignorado');
    expect((await owner.pool.query(`select pdf_status from meal_plans where id = $1`, [a.id])).rows[0].pdf_status).toBe('falhou');

    const T2 = await novoTenant(app.db);
    const b = await planoPublicado(T2);
    await app.db.update(tenants).set({ armazenamentoBytes: COTA_BYTES }).where(eq(tenants.id, T2.tenantId));
    expect(await job(T2, b.id)).toBe('falhou');

    const T3 = await novoTenant(app.db);
    const c = await planoPublicado(T3);
    const quebra = async () => {
      throw new Error('falha no render');
    };
    await expect(job(T3, c.id, { renderizar: quebra })).rejects.toThrow('falha no render');
    expect((await carregarPlano(T3.ctx, c.id, app.db))?.pdfStatus).toBe('pendente');
    expect(await job(T3, c.id, { renderizar: quebra, ultimaTentativa: true })).toBe('falhou');
    // "Gerar o PDF de novo": volta a pendente e enfileira
    await pedirNovoPdf(T3.ctx, c.p.id, c.id, deps);
    expect((await carregarPlano(T3.ctx, c.id, app.db))?.pdfStatus).toBe('pendente');
    const n = await owner.pool.query(`select count(*)::int as n from pgboss.job where name = 'plano-pdf-2' and data->>'planId' = $1`, [c.id]);
    expect(n.rows[0].n).toBe(2); // o da publicação + o do pedido novo
  });

  it('anonimização (US-018): apaga o PDF do plano do disco e do registro; o PDF que chega depois da anonimização não é gravado', async () => {
    const T = await novoTenant(app.db);
    const { p, id } = await planoPublicado(T);
    expect(await job(T, id)).toBe('pronto');
    const caminho = (await carregarPlano(T.ctx, id, app.db))!.pdfPath!;
    const bloquear = (t: TenantDeTeste, patientId: string) =>
      withTenant(t.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-30' }).where(eq(patients.id, patientId)), app.db);
    await bloquear(T, p.id);
    // rodada 2 da T13: um tenant que não é desta varredura (outro arquivo de teste, rodando ao mesmo tempo, com outro dataDir)
    const alheio = await novoTenant(app.db);
    const deOutroArquivo = await novoPaciente(app.db, alheio.ctx);
    await bloquear(alheio, deOutroArquivo.id);
    await anonimizarSo(T);
    const [visto] = await withTenant(alheio.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, deOutroArquivo.id)), app.db);
    expect(visto.anonimizadoEm, 'a varredura do teste só passa pelos próprios tenants').toBeNull();
    expect(existsSync(resolverCaminho(dataDir, caminho))).toBe(false);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.caminho, caminho)), app.db)).toEqual([]);
    expect((await carregarPlano(T.ctx, id, app.db))?.pdfPath).toBeNull();

    // plano publicado cujo job só roda depois de o paciente já ter sido anonimizado
    const T2 = await novoTenant(app.db);
    const b = await planoPublicado(T2);
    await bloquear(T2, b.p.id);
    await anonimizarSo(T2);
    expect(await job(T2, b.id)).toBe('ignorado');
    expect((await owner.pool.query(`select pdf_status, pdf_path from meal_plans where id = $1`, [b.id])).rows[0]).toEqual({ pdf_status: 'falhou', pdf_path: null });
    expect(await withTenant(T2.ctx, (tx) => tx.select().from(storedFiles), app.db)).toEqual([]);
  });

  it('anonimização: o PDF substituído (que o plano não aponta mais) também sai do disco e do registro; o de outro paciente fica', async () => {
    const T = await novoTenant(app.db);
    const a = await planoPublicado(T);
    const b = await planoPublicado(T);
    expect(await job(T, a.id)).toBe('pronto');
    expect(await job(T, b.id)).toBe('pronto');
    const caminhoDe = async (id: string) => (await carregarPlano(T.ctx, id, app.db))!.pdfPath!;
    const [antigo, deOutro] = [await caminhoDe(a.id), await caminhoDe(b.id)];
    const novo = await salvarArquivo(T.ctx, { tipo: 'plano_pdf', conteudo: Buffer.from('%PDF-1.4 novo'), permitidos: ['pdf'], patientId: a.p.id }, { db: app.db, dataDir });
    await owner.pool.query(`update meal_plans set pdf_path = $2 where id = $1`, [a.id, novo.caminho]);
    const anexos = await withTenant(T.ctx, (tx) => anexosDoPaciente(tx, a.p.id), app.db);
    expect(anexos.sort()).toEqual([antigo, novo.caminho].sort()); // cada caminho uma vez
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-30' }).where(eq(patients.id, a.p.id)), app.db);
    await anonimizarSo(T);
    const [visto] = await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, a.p.id)), app.db);
    expect(visto.anonimizadoEm).not.toBeNull();
    for (const c of [antigo, novo.caminho]) expect(existsSync(resolverCaminho(dataDir, c)), c).toBe(false);
    expect((await withTenant(T.ctx, (tx) => tx.select({ c: storedFiles.caminho }).from(storedFiles), app.db)).map((f) => f.c)).toEqual([deOutro]);
    expect(existsSync(resolverCaminho(dataDir, deOutro))).toBe(true);
  });

  it('marca (D14): logo PNG do tenant e cor primária entram no PDF', async () => {
    const T = await novoTenant(app.db);
    const { id } = await planoPublicado(T);
    const logo = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#047857' } }).png().toBuffer();
    const caminho = `${T.tenantId}/logo/${randomUUID()}.png`;
    mkdirSync(path.dirname(resolverCaminho(dataDir, caminho)), { recursive: true });
    writeFileSync(resolverCaminho(dataDir, caminho), logo);
    await app.db.update(tenants).set({ logoPath: caminho, corPrimaria: '#1d4ed8' }).where(eq(tenants.id, T.tenantId));
    let pdf: Buffer | null = null;
    let cor = '';
    expect(await job(T, id, { renderizar: async (d) => { cor = d.cor; expect(d.logo?.equals(logo)).toBe(true); return (pdf = await renderizarPlano(d)); } })).toBe('pronto');
    expect(cor).toBe('#1d4ed8');
    expect(pdf!.toString('latin1')).toContain('/Subtype /Image');
  });

  it('"Gerar o PDF de novo" só enfileira de "falhou": pendente → "O PDF já está sendo preparado."; pronto → nada a fazer; id inválido, rascunho ou outro tenant → não encontrado', async () => {
    const T = await novoTenant(app.db);
    const { p, id } = await planoPublicado(T);
    const estado = async () => (await owner.pool.query(`select pdf_status, pdf_path, updated_at from meal_plans where id = $1`, [id])).rows[0];
    await expect(pedirNovoPdf(T.ctx, p.id, id, deps)).rejects.toBeInstanceOf(PdfEmPreparoError); // pendente
    expect(new PdfEmPreparoError().message).toBe('O PDF já está sendo preparado.'); // o texto que a action mostra
    expect(await job(T, id)).toBe('pronto');
    const pronto = await estado();
    // pronto (outra aba já gerou, ou o worker terminou entre a tela e o clique): sem erro, a página mostra "Baixar PDF"
    await expect(pedirNovoPdf(T.ctx, p.id, id, deps)).resolves.toBeUndefined();
    expect(await estado()).toEqual(pronto); // nada muda: nem o arquivo nem o updated_at
    await expect(pedirNovoPdf(T.ctx, p.id, 'nao-e-um-id', deps)).rejects.toThrow(PlanoNaoEncontradoError);
    const { id: rascunho } = await criarRascunho(T.ctx, (await novoPaciente(app.db, T.ctx)).id, deps);
    await expect(pedirNovoPdf(T.ctx, p.id, rascunho, deps)).rejects.toThrow(PlanoNaoEncontradoError); // rascunho não tem PDF
    const outro = await novoTenant(app.db);
    await owner.pool.query(`update meal_plans set pdf_status = 'falhou' where id = $1`, [id]);
    await expect(pedirNovoPdf(outro.ctx, p.id, id, deps)).rejects.toThrow(PlanoNaoEncontradoError); // RLS: outro tenant
    expect((await owner.pool.query(`select pdf_status from meal_plans where id = $1`, [id])).rows[0].pdf_status).toBe('falhou');
    const n = await owner.pool.query(`select count(*)::int as n from pgboss.job where name = 'plano-pdf-2' and data->>'planId' = $1`, [id]);
    expect(n.rows[0].n).toBe(1); // só o da publicação
  });

  it('"Gerar o PDF de novo" de plano de outro paciente (o da URL é outro): "Plano não encontrado." e nada vai para a fila', async () => {
    const T = await novoTenant(app.db);
    const { id } = await planoPublicado(T);
    const bia = await novoPaciente(app.db, T.ctx);
    await owner.pool.query(`update meal_plans set pdf_status = 'falhou' where id = $1`, [id]);
    await expect(pedirNovoPdf(T.ctx, bia.id, id, deps)).rejects.toBeInstanceOf(PlanoNaoEncontradoError);
    await expect(pedirNovoPdf(T.ctx, 'nao-e-um-id', id, deps)).rejects.toBeInstanceOf(PlanoNaoEncontradoError);
    expect((await owner.pool.query(`select pdf_status from meal_plans where id = $1`, [id])).rows[0].pdf_status).toBe('falhou');
    const n = await owner.pool.query(`select count(*)::int as n from pgboss.job where name = 'plano-pdf-2' and data->>'planId' = $1`, [id]);
    expect(n.rows[0].n).toBe(1); // só o da publicação
  });

  it('"Gerar o PDF de novo" com a fila recusando o job: erro e o plano continua "falhou" (nada fica pendente sem job)', async () => {
    const T = await novoTenant(app.db);
    const { p, id } = await planoPublicado(T);
    await owner.pool.query(`update meal_plans set pdf_status = 'falhou' where id = $1`, [id]);
    const recusa = { send: async () => null } as unknown as PgBoss;
    await expect(pedirNovoPdf(T.ctx, p.id, id, { ...deps, boss: recusa })).rejects.toThrow('A fila recusou o PDF do plano');
    expect((await owner.pool.query(`select pdf_status from meal_plans where id = $1`, [id])).rows[0].pdf_status).toBe('falhou');
  });

  it('paciente bloqueado (pedido de exclusão, US-018): "Gerar o PDF de novo" é recusado e o job não grava PDF novo', async () => {
    const bloquear = (t: TenantDeTeste, patientId: string) =>
      withTenant(t.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado' }).where(eq(patients.id, patientId)), app.db);
    const jobs = async (planId: string) => (await owner.pool.query(`select count(*)::int as n from pgboss.job where name = 'plano-pdf-2' and data->>'planId' = $1`, [planId])).rows[0].n;
    const status = async (planId: string) => (await owner.pool.query(`select pdf_status, pdf_path from meal_plans where id = $1`, [planId])).rows[0];

    const T = await novoTenant(app.db);
    const a = await planoPublicado(T);
    await owner.pool.query(`update meal_plans set pdf_status = 'falhou' where id = $1`, [a.id]);
    await bloquear(T, a.p.id);
    await expect(pedirNovoPdf(T.ctx, a.p.id, a.id, deps)).rejects.toBeInstanceOf(PacienteBloqueadoError);
    expect(await status(a.id)).toEqual({ pdf_status: 'falhou', pdf_path: null });
    expect(await jobs(a.id)).toBe(1); // só o da publicação

    // publicado antes do bloqueio, com o job ainda na fila: não gera o PDF depois do pedido de exclusão
    const T2 = await novoTenant(app.db);
    const b = await planoPublicado(T2);
    await bloquear(T2, b.p.id);
    expect(await job(T2, b.id)).toBe('ignorado');
    expect(await status(b.id)).toEqual({ pdf_status: 'falhou', pdf_path: null });
    expect(await withTenant(T2.ctx, (tx) => tx.select().from(storedFiles), app.db)).toEqual([]);
  });

  it('pendente esquecido há mais de 1 h vira "falhou" (rede de segurança); recente, pronto e rascunho ficam; o painel pode pedir de novo', async () => {
    const T = await novoTenant(app.db);
    const esquecido = await planoPublicado(T);
    const recente = await planoPublicado(T);
    const pronto = await planoPublicado(T);
    expect(await job(T, pronto.id)).toBe('pronto');
    // datas fixas (o prazo de 1 h conta delas); a varredura, pelo expirarSo, passa só por este tenant
    const em = (id: string, quando: string) => owner.pool.query(`update meal_plans set pdf_pedido_em = $2, updated_at = $2 where id = $1`, [id, quando]);
    await em(esquecido.id, '2000-01-01T00:00:00Z');
    await em(recente.id, '2000-01-01T01:30:00Z');
    await em(pronto.id, '2000-01-01T00:00:00Z');
    const status = async (id: string) => (await owner.pool.query(`select pdf_status from meal_plans where id = $1`, [id])).rows[0].pdf_status;

    expect(await expirarSo(T, new Date('2000-01-01T00:30:00Z'))).toBe(0); // 30 min: ainda dentro do prazo
    expect(await status(esquecido.id)).toBe('pendente');
    expect(await expirarSo(T, new Date('2000-01-01T02:00:00Z'))).toBe(1);
    expect(await status(esquecido.id)).toBe('falhou');
    expect(await status(recente.id)).toBe('pendente'); // 30 min
    expect(await status(pronto.id)).toBe('pronto');
    expect(await expirarSo(T, new Date('2000-01-01T02:00:00Z'))).toBe(0); // idempotente

    // o botão "Gerar o PDF de novo" volta a funcionar e o job gera
    await pedirNovoPdf(T.ctx, esquecido.p.id, esquecido.id, deps);
    expect(await status(esquecido.id)).toBe('pendente');
    expect(await job(T, esquecido.id)).toBe('pronto');
  });

  it('a idade do pendente conta do pedido do PDF (pdf_pedido_em), não da última gravação no plano: arquivar a versão anterior não renova o prazo', async () => {
    // datas fixas (o prazo de 1 h conta delas); a varredura, pelo expirarSo, passa só por este tenant
    const as = (hhmm: string) => new Date(`1999-12-31T${hhmm}:00Z`);
    const linha = async (id: string) => (await owner.pool.query(`select status, pdf_status, pdf_pedido_em, updated_at from meal_plans where id = $1`, [id])).rows[0];
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id: v1 } = await criarRascunho(T.ctx, p.id, deps);
    await salvarRascunho(T.ctx, v1, conteudo(false), deps);
    await publicarPlano(T.ctx, p.id, v1, { ...deps, now: as('22:00') }); // o worker não chega a gerar o PDF da v1
    const { id: v2 } = await editarPublicado(T.ctx, p.id, v1, deps);
    await publicarPlano(T.ctx, p.id, v2, { ...deps, now: as('22:50') }); // arquiva a v1, o que grava o updated_at dela
    expect(await linha(v1)).toMatchObject({ status: 'arquivado', pdf_status: 'pendente', updated_at: as('22:50') });

    expect(await expirarSo(T, as('23:10'))).toBe(1); // v1: PDF pedido há 70 min, plano gravado há 20
    expect(await linha(v1)).toMatchObject({ pdf_status: 'falhou', pdf_pedido_em: as('22:00') });
    expect(await linha(v2)).toMatchObject({ pdf_status: 'pendente', pdf_pedido_em: as('22:50') }); // pedido há 20 min

    // "Gerar o PDF de novo" também marca o pedido; pendente sem a data (de antes da coluna) mede pelo updated_at
    await pedirNovoPdf(T.ctx, p.id, v1, { ...deps, now: as('23:20') });
    expect(await linha(v1)).toMatchObject({ pdf_status: 'pendente', pdf_pedido_em: as('23:20') });
    await owner.pool.query(`update meal_plans set pdf_pedido_em = null where id = $1`, [v2]); // updated_at da v2: 22:50
    expect(await expirarSo(T, as('23:55'))).toBe(1); // v2: 65 min pelo updated_at; v1: pedido há 35 min
    expect((await linha(v2)).pdf_status).toBe('falhou');
    expect((await linha(v1)).pdf_status).toBe('pendente');
    expect(await job(T, v1)).toBe('pronto');
  });

  it('um tenant com erro não para os outros: a varredura segue para o tenant seguinte e o log leva só o tenant e o erro', async () => {
    const T = await novoTenant(app.db);
    const esquecido = await planoPublicado(T);
    await owner.pool.query(`update meal_plans set pdf_pedido_em = $2, updated_at = $2 where id = $1`, [esquecido.id, '2000-01-01T00:00:00Z']);
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      varreduraSo({ id: 'nao-e-uuid', fuso: 'America/Sao_Paulo' }, T); // o tenant com erro vem antes
      expect(await expirarPdfsPendentes(app.db, new Date('2000-01-01T02:00:00Z'))).toBe(1);
      expect(erro).toHaveBeenCalledTimes(1);
      expect(erro).toHaveBeenCalledWith({ err: expect.any(String), tenantId: 'nao-e-uuid' }, 'falha ao expirar PDFs de plano pendentes');
    } finally {
      erro.mockRestore();
    }
    expect((await owner.pool.query(`select pdf_status from meal_plans where id = $1`, [esquecido.id])).rows[0].pdf_status).toBe('falhou');
  });
});

describe('PDF antigo refeito com o selo de IA (BB-17; fila refazer-plano-pdf)', () => {
  const linha = async (id: string) => (await owner.pool.query('select * from meal_plans where id = $1', [id])).rows[0];
  const arquivos = async (T: TenantDeTeste) => (await withTenant(T.ctx, (tx) => tx.select({ c: storedFiles.caminho }).from(storedFiles), app.db)).map((f) => f.c).sort();
  const rodada = (ts: TenantDeTeste[], extra: Partial<Parameters<typeof refazerPdfsDePlano>[1]> = {}) => {
    varreduraSo(...ts);
    return refazerPdfsDePlano(app.db, { dataDir, now, ...extra });
  };
  const naoRenderiza = async () => {
    throw new Error('não era para gerar');
  };
  /** O que a migration 0180 deixa: publicado com o PDF antigo (sem selo), depois marcado. */
  async function marcado(T: TenantDeTeste) {
    const { p, id } = await planoPublicado(T);
    expect(await job(T, id)).toBe('pronto');
    await owner.pool.query('update meal_plans set ia_origem_em = created_at, pdf_refazer = 3 where id = $1', [id]);
    return { p, id, antigo: (await linha(id)).pdf_path as string };
  }

  it('troca o PDF por um com o selo; o download serve o antigo até a troca; nada mais muda, nada é avisado; a rodada seguinte não refaz', async () => {
    const T = await novoTenant(app.db);
    const { p, id, antigo } = await marcado(T);
    const antes = await linha(id);
    const paciente = ctxPaciente(T.tenantId, p.id);
    const avisos = async () => ({
      notificacoes: (await withTenant(T.ctx, (tx) => tx.select().from(notifications), app.db)).length,
      jobs: (await owner.pool.query(`select count(*)::int as n from pgboss.job where data->>'tenantId' = $1`, [T.tenantId])).rows[0].n as number,
    });
    const avisosAntes = await avisos();
    let pdf: Buffer | null = null;
    let durante: unknown;
    expect(await rodada([T], { renderizar: async (d) => {
      durante = await caminhoDoPdf(paciente, app.db);
      return (pdf = await renderizarPlano(d));
    } })).toEqual({ refeitos: 1, falhas: 0 });
    expect(durante).toEqual({ estado: 'pronto', caminho: antigo });
    const depois = await linha(id);
    expect(depois.pdf_path).not.toBe(antigo);
    expect(await caminhoDoPdf(paciente, app.db)).toEqual({ estado: 'pronto', caminho: depois.pdf_path });
    expect(textoDoPdf(pdf!)).toContain('Elaborado com apoio de IA');
    expect({ ...depois, pdf_path: antigo, pdf_refazer: 3 }).toEqual(antes); // status, pedido, publicação, updated_at, revisao
    expect(depois.pdf_refazer).toBeNull();
    for (const c of [antigo, depois.pdf_path]) expect(existsSync(resolverCaminho(dataDir, c))).toBe(true); // o antigo não é apagado
    expect(await arquivos(T)).toEqual([antigo, depois.pdf_path].sort());
    expect(await avisos()).toEqual(avisosAntes);
    expect(await rodada([T], { renderizar: naoRenderiza })).toEqual({ refeitos: 0, falhas: 0 });
  });

  it('erro na geração: o antigo fica intacto e "pronto"; para na terceira tentativa, com o aviso; o log leva só plano, consultório e motivo', async () => {
    const T = await novoTenant(app.db);
    const { id, antigo } = await marcado(T);
    const aviso = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    try {
      for (const restam of [2, 1, 0]) {
        expect(await rodada([T], { renderizar: naoRenderiza })).toEqual({ refeitos: 0, falhas: 1 });
        expect(await linha(id)).toMatchObject({ pdf_refazer: restam, pdf_status: 'pronto', pdf_path: antigo });
      }
      const dados = { planId: id, tenantId: T.tenantId };
      expect(aviso.mock.calls.filter(([, m]) => m === 'PDF do plano não refeito: o anterior continua')).toEqual(Array(3).fill([{ ...dados, motivo: 'erro', codigo: 'Error' }, expect.any(String)]));
      expect(aviso.mock.calls.filter(([, m]) => String(m).includes('tentativas esgotadas'))).toEqual([[dados, expect.any(String)]]);
      expect(await rodada([T], { renderizar: naoRenderiza })).toEqual({ refeitos: 0, falhas: 0 });
    } finally {
      aviso.mockRestore();
    }
    expect(existsSync(resolverCaminho(dataDir, antigo))).toBe(true);
    expect(await arquivos(T)).toEqual([antigo]);
  });

  it('cota esgotada: gasta a tentativa, avisa e o antigo fica', async () => {
    const T = await novoTenant(app.db);
    const { id, antigo } = await marcado(T);
    await app.db.update(tenants).set({ armazenamentoBytes: COTA_BYTES }).where(eq(tenants.id, T.tenantId));
    const aviso = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    try {
      expect(await rodada([T])).toEqual({ refeitos: 0, falhas: 1 });
      expect(aviso).toHaveBeenCalledWith({ planId: id, tenantId: T.tenantId, motivo: 'cota', codigo: expect.any(String) }, 'PDF do plano não refeito: o anterior continua');
    } finally {
      aviso.mockRestore();
    }
    expect(await linha(id)).toMatchObject({ pdf_refazer: 2, pdf_status: 'pronto', pdf_path: antigo });
    expect(await arquivos(T)).toEqual([antigo]);
  });

  it('paciente bloqueado (antes da rodada ou durante a geração): não gera PDF novo e não há mais o que refazer', async () => {
    const bloquear = (T: TenantDeTeste, patientId: string) =>
      withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado' }).where(eq(patients.id, patientId)), app.db);
    const T = await novoTenant(app.db);
    const a = await marcado(T);
    await bloquear(T, a.p.id);
    expect(await rodada([T], { renderizar: naoRenderiza })).toEqual({ refeitos: 0, falhas: 0 });
    expect(await linha(a.id)).toMatchObject({ pdf_refazer: null, pdf_status: 'pronto', pdf_path: a.antigo });

    const b = await marcado(T);
    expect(await rodada([T], { renderizar: async (d) => {
      await bloquear(T, b.p.id);
      return renderizarPlano(d);
    } })).toEqual({ refeitos: 0, falhas: 0 });
    expect(await linha(b.id)).toMatchObject({ pdf_refazer: null, pdf_status: 'pronto', pdf_path: b.antigo });
    expect(await arquivos(T)).toEqual([a.antigo, b.antigo].sort());
  });

  it('consultório suspenso: pula sem gastar tentativa', async () => {
    const T = await novoTenant(app.db);
    const { id } = await marcado(T);
    await app.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, T.tenantId));
    expect(await rodada([T], { renderizar: naoRenderiza })).toEqual({ refeitos: 0, falhas: 0 });
    expect((await linha(id)).pdf_refazer).toBe(3);
  });

  it('plano arquivado por uma versão nova no meio: o antigo arquivado é refeito; a versão nova e as cópias não levam pdf_refazer', async () => {
    const T = await novoTenant(app.db);
    const { p, id, antigo } = await marcado(T);
    let v2 = '';
    let modelo = '';
    expect(await rodada([T], { renderizar: async (d) => {
      v2 = (await editarPublicado(T.ctx, p.id, id, deps)).id;
      await owner.pool.query('update meal_plans set pdf_refazer = 3 where id = $1', [v2]); // rascunho com sobra: publicar limpa
      modelo = (await salvarComoModelo(T.ctx, id, 'Cópia', deps)).id;
      await publicarPlano(T.ctx, p.id, v2, deps);
      return renderizarPlano(d);
    } })).toEqual({ refeitos: 1, falhas: 0 });
    expect(await linha(id)).toMatchObject({ status: 'arquivado', pdf_refazer: null, pdf_status: 'pronto' });
    expect((await linha(id)).pdf_path).not.toBe(antigo);
    expect((await linha(v2)).pdf_refazer).toBeNull();
    expect((await linha(modelo)).pdf_refazer).toBeNull();
  });

  it('o ponteiro mudou no meio: nada é trocado e o PDF gerado não sobra', async () => {
    const T = await novoTenant(app.db);
    const { p, id, antigo } = await marcado(T);
    const outro = await salvarArquivo(T.ctx, { tipo: 'plano_pdf', conteudo: Buffer.from('%PDF-1.4 outro'), permitidos: ['pdf'], patientId: p.id }, { db: app.db, dataDir });
    expect(await rodada([T], { renderizar: async (d) => {
      await owner.pool.query('update meal_plans set pdf_path = $2 where id = $1', [id, outro.caminho]);
      return renderizarPlano(d);
    } })).toEqual({ refeitos: 0, falhas: 0 });
    expect((await linha(id)).pdf_path).toBe(outro.caminho);
    expect(await arquivos(T)).toEqual([antigo, outro.caminho].sort());
  });

  it('pendente espera sem gastar tentativa; a geração normal (já com o selo) encerra o que havia a refazer', async () => {
    const T = await novoTenant(app.db);
    const { id } = await planoPublicado(T);
    await owner.pool.query('update meal_plans set ia_origem_em = created_at, pdf_refazer = 3 where id = $1', [id]);
    expect(await rodada([T], { renderizar: naoRenderiza })).toEqual({ refeitos: 0, falhas: 0 });
    expect((await linha(id)).pdf_refazer).toBe(3);
    expect(await job(T, id)).toBe('pronto');
    expect((await linha(id)).pdf_refazer).toBeNull();
  });

  it('pendente de paciente bloqueado antes da geração: vira "falhou" e não fica contado como "a refazer"', async () => {
    const T = await novoTenant(app.db);
    const { p, id } = await planoPublicado(T);
    await owner.pool.query('update meal_plans set ia_origem_em = created_at, pdf_refazer = 3 where id = $1', [id]);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado' }).where(eq(patients.id, p.id)), app.db);
    expect(await job(T, id)).toBe('ignorado');
    expect(await linha(id)).toMatchObject({ pdf_status: 'falhou', pdf_refazer: null });
  });

  it('duas rodadas ao mesmo tempo: uma só troca vence, o plano aponta para um PDF que existe e não sobra arquivo', async () => {
    const T = await novoTenant(app.db);
    const { id, antigo } = await marcado(T);
    const rs = await Promise.all([rodada([T]), rodada([T])]);
    expect(rs.reduce((n, x) => n + x.refeitos, 0)).toBe(1);
    const { pdf_path: novo, pdf_refazer } = await linha(id);
    expect(novo).not.toBe(antigo);
    expect(pdf_refazer).toBeNull();
    expect(await arquivos(T)).toEqual([antigo, novo].sort());
  });

  it('limite por rodada no total dos consultórios, publicados antes de arquivados; um consultório com erro não para os outros', async () => {
    expect(PDF_REFAZER_POR_RODADA).toBe(20);
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const arquivado = await marcado(A);
    await owner.pool.query(`update meal_plans set status = 'arquivado' where id = $1`, [arquivado.id]);
    const deA = await marcado(A);
    const deB = await marcado(B);
    const pendentes = async () => (await Promise.all([arquivado, deA, deB].map(async (x) => (await linha(x.id)).pdf_refazer)));
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      varreduraSo({ id: 'nao-e-uuid', fuso: 'America/Sao_Paulo' }, A, B);
      expect(await refazerPdfsDePlano(app.db, { dataDir, now, limite: 2 })).toEqual({ refeitos: 2, falhas: 0 });
      expect(erro).toHaveBeenCalledTimes(1);
    } finally {
      erro.mockRestore();
    }
    expect(await pendentes()).toEqual([3, null, null]);
    expect(await rodada([A, B], { limite: 2 })).toEqual({ refeitos: 1, falhas: 0 });
    expect(await pendentes()).toEqual([null, null, null]);
    // isolamento: cada consultório só com os seus arquivos
    for (const [T, n] of [[A, 4], [B, 2]] as const) {
      const c = await arquivos(T);
      expect(c).toHaveLength(n);
      expect(c.every((x) => x.startsWith(`${T.tenantId}/`))).toBe(true);
    }
  });
});

/** Item do plano publicado (a cópia congelada), para os testes do render sem banco: 100 g, macros 1 g por 100 g. */
const itemPdf = (nome: string, kcal: number | null, extra: Partial<ItemPlano> = {}): ItemPlano => ({
  id: randomUUID(), foodId: randomUUID(), nome, fonte: 'taco', origem: 'TACO',
  porCem: { kcal, proteinaG: 1, carboidratoG: 1, lipidioG: 1, fibraG: 1 }, micros: {}, medidas: [],
  quantidadeG: 100, medida: null, medidaCaseiraTxt: null, substituiItemId: null, ...extra,
});
const TODOS: PlanoCompleto['refeicoes'][number]['diasSemana'] = [0, 1, 2, 3, 4, 5, 6];
const planoPdf = (extra: Partial<PlanoCompleto> = {}): PlanoCompleto => ({
  id: randomUUID(), patientId: randomUUID(), isTemplate: false, titulo: 'Plano de Ana', metaKcal: null, energyCalcId: null, status: 'publicado',
  versao: 1, revisao: 1, publicadoEm: now.toISOString(), mostrarCalorias: false, orientacoes: '', modo: 'calculado', macrosPrescritos: null,
  pdfStatus: 'pendente', pdfPath: null, referenciaId: null, referenciaCongelada: null, nutrientesExibidos: [], mostrarMicrosPdf: false,
  refeicoes: [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: TODOS, descricaoLivre: null, itens: [itemPdf('Arroz, tipo 1, cozido', 128)] }],
  listas: [], conteudos: [], origemIa: null, iaOrigemEm: null, ...extra,
});
const listaPdf = (itens: ListaLigada['grupos'][number]['itens']): ListaLigada => ({
  id: randomUUID(), listaOrigemId: null, nome: 'Trocas do dia a dia', orientacao: 'Troque um item do grupo por outro do mesmo grupo.', copiadaEm: now.toISOString(),
  grupos: [{ nome: 'Carboidratos', itens }],
});
const itemDaListaPdf = (nome: string, extra: Partial<ListaLigada['grupos'][number]['itens'][number]> = {}): ListaLigada['grupos'][number]['itens'][number] => ({
  nome, quantidadeG: 50, medidaCaseiraTxt: null, fonte: 'taco', fonteVersao: FONTES.taco.versao, fonteOrigem: null,
  porCem: { kcal: 300, proteinaG: 1, carboidratoG: 1, lipidioG: 1, fibraG: 1 }, ...extra,
});
/** O texto do PDF com os glifos de 0x80 a 0x9f do WinAnsi ("—", "•") lidos como tais (`textoDoPdf` lê latin1). */
const textoWinAnsi = (pdf: Buffer) => new TextDecoder('windows-1252').decode(Buffer.from(textoDoPdf(pdf), 'latin1'));
const textoDe = async (plano: PlanoCompleto) =>
  textoWinAnsi(await renderizarPlano({ plano, nutricionista: { nome: 'Debby Silva', crn: null }, paciente: 'Ana Souza', data: '01/10/2026', cor: '#047857', logo: null }));
const PERFIL = { id: randomUUID(), nome: 'Mulher 19 a 50 anos', fonte: 'DRI/IOM 2006 — conferida pela nutricionista', valores: { ferro_mg: { meta: 18, maximo: 45 } } };

describe('PDF do plano no Plano 19 (P19-10b): dias, texto livre, nutrientes, ligados e fontes', () => {
  it('rodapé (RN-233) e número da página dentro da página A4 em todas as páginas (y entre 0 e 841,89; número na linha da última citação)', async () => {
    const A4 = 841.89;
    const itens = Array.from({ length: 70 }, (_, k) => itemPdf(`Alimento número ${k + 1}`, 100, { fonte: k % 2 ? 'usda' : 'taco', origem: seloDaFonte(k % 2 ? 'usda' : 'taco') }));
    const pdf = await renderizarPlano({
      plano: planoPdf({ refeicoes: [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: TODOS, descricaoLivre: null, itens }] }),
      nutricionista: { nome: 'Debby Silva', crn: null }, paciente: 'Ana Souza', data: '01/10/2026', cor: '#047857', logo: null,
    });
    const paginas = textosPorPagina(pdf);
    expect(paginas.length).toBe(paginasDoPdf(pdf));
    expect(paginas.length).toBeGreaterThanOrEqual(2);
    for (const [i, textos] of paginas.entries()) {
      const fontes = textos.find((t) => t.texto.startsWith('Fontes:'));
      const numero = textos.find((t) => t.texto === `${i + 1}/${paginas.length}`);
      expect(fontes, `"Fontes:" na página ${i + 1}`).toBeDefined();
      expect(numero, `número da página ${i + 1}`).toBeDefined();
      for (const t of [fontes!, numero!]) {
        expect(t.y, `${t.texto} na página ${i + 1}`).toBeGreaterThan(0);
        expect(t.y, `${t.texto} na página ${i + 1}`).toBeLessThan(A4);
      }
      // o rodapé é o último bloco de baixo: "Fontes:" acima do número, e o número na linha da última citação (≤ 1 pt)
      expect(fontes!.y).toBeGreaterThan(numero!.y);
      const ultimaDoRodape = Math.min(...textos.filter((t) => t !== numero && t.x < numero!.x && t.y < fontes!.y + 1).map((t) => t.y));
      expect(Math.abs(numero!.y - ultimaDoRodape), `número da página ${i + 1} na linha da última citação`).toBeLessThan(1);
    }
  });

  it('RN-247 (g): um bloco por perfil de dia, com o título por extenso, "{n} refeições por dia" e o total do dia — nunca a soma dos perfis', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await criarRascunho(T.ctx, p.id, deps);
    const it = (foodId: string, g: string) => ({ id: randomUUID(), foodId, quantidadeG: g, medida: null, substituiItemId: null });
    await salvarRascunho(T.ctx, id, {
      revisao: 0, envio: randomUUID(), titulo: 'Por dia', metaKcal: '', mostrarCalorias: true, orientacoes: '',
      refeicoes: [
        { id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: [1, 2, 3, 4, 5], itens: [it(idTaco(3), '100')] }, // arroz 128 kcal
        { id: randomUUID(), nome: 'Almoço de fim de semana', horario: '12:30', observacao: '', diasSemana: [6, 0], itens: [it(idTaco(3), '200')] }, // 256 kcal
        { id: randomUUID(), nome: 'Café da manhã', horario: '07:30', observacao: '', diasSemana: [0, 1, 2, 3, 4, 5, 6], itens: [it(idTaco(53), '50')] }, // pão 150 kcal
      ],
    }, deps);
    await publicarPlano(T.ctx, p.id, id, deps);
    let pdf: Buffer | null = null;
    expect(await job(T, id, { renderizar: async (d) => (pdf = await renderizarPlano(d)) })).toBe('pronto');
    const texto = textoWinAnsi(pdf!);
    const em = (t: string) => {
      expect(texto, t).toContain(t);
      return texto.indexOf(t);
    };
    // seg a sex: café + almoço (150 + 128); sáb e dom: café + almoço de fim de semana (150 + 256)
    const ordem = [em('Segunda a sexta'), em('Total do dia: 278 kcal'), em('Café da manhã · 07:30'), em('Almoço · 12:00'), em('Sábado e domingo'), em('Total do dia: 406 kcal'), em('Almoço de fim de semana · 12:30')];
    expect(ordem).toEqual([...ordem].sort((a, b) => a - b));
    expect(texto.match(/2 refeições por dia/g)).toHaveLength(2);
    expect(texto.match(/Café da manhã · 07:30/g)).toHaveLength(2); // a refeição dos 7 dias aparece nos dois perfis
    expect(texto).not.toContain('534 kcal'); // a soma de todas as refeições não é o total de dia nenhum
    expect(texto.indexOf('Sábado e domingo')).toBeLessThan(texto.lastIndexOf('Café da manhã · 07:30'));
  });

  it('RN-249 (PM-PA9): 50 refeições e 400 itens com observação, em dois perfis, viram um PDF de muitas páginas sem erro (o número da página não quebra o @react-pdf)', async () => {
    const refeicoes = Array.from({ length: 50 }, (_, r) => ({
      id: randomUUID(), nome: `Refeição ${r + 1}`, horario: `${String(5 + (r % 18)).padStart(2, '0')}:${String(r).padStart(2, '0')}`, observacao: 'Observação da refeição',
      diasSemana: r % 2 ? [1, 2, 3, 4, 5] : [6, 0], descricaoLivre: null,
      itens: Array.from({ length: 8 }, (_, i) => itemPdf(`Alimento ${r * 8 + i + 1}`, 100, { medidaCaseiraTxt: '2 colheres de sopa cheias' })),
    })) as PlanoCompleto['refeicoes'];
    const avisos = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const pdf = await renderizarPlano({ plano: planoPdf({ refeicoes, mostrarCalorias: true }), nutricionista: { nome: 'Debby Silva', crn: null }, paciente: 'Ana Souza', data: '01/10/2026', cor: '#047857', logo: null });
      expect(paginasDoPdf(pdf)).toBeGreaterThanOrEqual(10); // com o número da página por `bottom`, "unsupported number" a partir de ~10 páginas
      const texto = textoWinAnsi(pdf);
      expect(texto).toContain('Alimento 400');
      expect(texto).toContain('25 refeições por dia');
      expect(avisos).not.toHaveBeenCalled();
    } finally {
      avisos.mockRestore();
    }
  });

  it('um perfil só: "Todos os dias" e "1 refeição por dia"', async () => {
    const texto = await textoDe(planoPdf());
    expect(texto).toContain('Todos os dias');
    expect(texto).toContain('1 refeição por dia');
  });

  it('RN-233: rodapé "Fontes:" com as fontes usadas, uma por linha — item da USDA, "Meu alimento" duplicado da USDA (fonteOrigem) e item de lista — e o aviso da tradução', async () => {
    const usda = 'U.S. Department of Agriculture, Agricultural Research Service. FoodData Central';
    const pelaOrigem = await textoDe(planoPdf({
      refeicoes: [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: TODOS, descricaoLivre: null, itens: [
        itemPdf('Arroz, tipo 1, cozido', 128),
        itemPdf('Couve da casa', 36, { fonte: 'propria', origem: 'Meu alimento', fonteOrigem: 'usda' }),
      ] }],
    }));
    for (const t of ['Fontes:', FONTES.taco.citacao, usda, MSG_FONTES.traduzidoNoPdf]) expect(pelaOrigem, t).toContain(t);
    expect(pelaOrigem.indexOf('Fontes:')).toBeLessThan(pelaOrigem.indexOf(FONTES.taco.citacao));
    expect(pelaOrigem.indexOf(FONTES.taco.citacao)).toBeLessThan(pelaOrigem.indexOf(usda)); // ordem do catálogo

    const doItem = await textoDe(planoPdf({ refeicoes: [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: TODOS, descricaoLivre: null, itens: [itemPdf('Couve-de-bruxelas, cozida', 36, { fonte: 'usda', origem: 'USDA (EUA)' })] }] }));
    expect(doItem).toContain(usda);
    expect(doItem).toContain(MSG_FONTES.traduzidoNoPdf);
    expect(doItem).not.toContain(FONTES.taco.citacao); // só as fontes usadas

    const daLista = await textoDe(planoPdf({ listas: [listaPdf([itemDaListaPdf('Quinoa, cozida', { fonte: 'usda', fonteVersao: FONTES.usda.versao })])] }));
    for (const t of [FONTES.taco.citacao, usda, MSG_FONTES.traduzidoNoPdf]) expect(daLista, t).toContain(t);

    const soTaco = await textoDe(planoPdf());
    expect(soTaco).toContain('Fontes:');
    expect(soTaco).toContain(FONTES.taco.citacao);
    expect(soTaco).not.toContain('USDA');
    expect(soTaco).not.toContain(MSG_FONTES.traduzidoNoPdf);

    const soProprio = await textoDe(planoPdf({ refeicoes: [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: TODOS, descricaoLivre: null, itens: [itemPdf('Pão da casa', 250, { fonte: 'propria', origem: 'Meu alimento' })] }] }));
    expect(soProprio).not.toContain('Fontes:'); // "Meu alimento" sem tabela de origem não cita fonte
  });

  it('RN-233: o "Meu alimento" duplicado da TACO leva a fonte de origem no congelado e o rodapé cita a TACO', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id: meu } = await duplicarComoMeu(T.ctx, idTaco(3), deps);
    const { id } = await criarRascunho(T.ctx, p.id, deps);
    await salvarRascunho(T.ctx, id, {
      revisao: 0, envio: randomUUID(), titulo: 'Meu arroz', metaKcal: '', mostrarCalorias: false, orientacoes: '',
      refeicoes: [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', itens: [{ id: randomUUID(), foodId: meu, quantidadeG: '100', medida: null, substituiItemId: null }] }],
    }, deps);
    await publicarPlano(T.ctx, p.id, id, deps);
    expect((await carregarPlano(T.ctx, id, app.db))!.refeicoes[0].itens[0]).toMatchObject({ fonte: 'propria', fonteOrigem: 'taco' });
    let pdf: Buffer | null = null;
    expect(await job(T, id, { renderizar: async (d) => (pdf = await renderizarPlano(d)) })).toBe('pronto');
    const texto = textoWinAnsi(pdf!);
    expect(texto).toContain('Fontes:');
    expect(texto).toContain(FONTES.taco.citacao);
  });

  it('RN-239 (D12): nutrientes escolhidos e referência só com "Mostrar no PDF os nutrientes escolhidos" e "Mostrar calorias ao paciente"; formato antigo → "Micronutrientes não registrados nesta versão do plano."', async () => {
    const comFerro = (ferro: number | null) => [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: TODOS, descricaoLivre: null, itens: [itemPdf('Feijão, carioca, cozido', 76, { micros: ferro === null ? null : { ferro_mg: ferro } })] }];
    const base = { nutrientesExibidos: ['ferro_mg' as const], referenciaCongelada: PERFIL, refeicoes: comFerro(12.4) };

    const marcado = await textoDe(planoPdf({ ...base, mostrarCalorias: true, mostrarMicrosPdf: true }));
    expect(marcado).toContain('Nutrientes: Ferro 12,4 mg (meta 18 mg)');
    expect(marcado).toContain('Referência: Mulher 19 a 50 anos — DRI/IOM 2006 — conferida pela nutricionista');
    expect(marcado).not.toContain(MSG_NUTRIENTES.naoRegistrados);
    expect(marcado.indexOf('Referência:')).toBeLessThan(marcado.indexOf('Todos os dias')); // no topo, antes dos dias

    const acima = await textoDe(planoPdf({ ...base, refeicoes: comFerro(50), mostrarCalorias: true, mostrarMicrosPdf: true }));
    expect(acima).toContain('Ferro 50,0 mg (meta 18 mg; Acima do máximo (45 mg))');
    // a borda: 45,04 mg aparece "45,0 mg" e não passa do máximo de 45 mg (passouDoMaximo, o mesmo critério do editor)
    const naBorda = await textoDe(planoPdf({ ...base, refeicoes: comFerro(45.04), mostrarCalorias: true, mostrarMicrosPdf: true }));
    expect(naBorda).toContain('Ferro 45,0 mg (meta 18 mg)');
    expect(naBorda).not.toContain('Acima do máximo');

    const semPerfil = await textoDe(planoPdf({ ...base, referenciaCongelada: null, mostrarCalorias: true, mostrarMicrosPdf: true }));
    expect(semPerfil).toContain('Nutrientes: Ferro 12,4 mg');
    expect(semPerfil).not.toContain('meta 18');
    expect(semPerfil).not.toContain('Referência:');

    for (const [rotulo, extra] of [
      ['só a caixa do PDF', { mostrarCalorias: false, mostrarMicrosPdf: true }],
      ['só as calorias', { mostrarCalorias: true, mostrarMicrosPdf: false }],
      ['texto livre', { modo: 'livre' as const, mostrarCalorias: true, mostrarMicrosPdf: true, refeicoes: comFerro(12.4).map((r) => ({ ...r, itens: [], descricaoLivre: 'Feijão com arroz' })) }],
    ] as const) {
      const texto = await textoDe(planoPdf({ ...base, ...extra }));
      expect(texto, rotulo).not.toContain('Nutrientes:');
      expect(texto, rotulo).not.toContain('Referência:');
      expect(texto, rotulo).not.toContain('Ferro');
      expect(texto, rotulo).not.toContain(MSG_NUTRIENTES.naoRegistrados);
    }

    // publicado antes do Plano 19: a cópia não tem micros
    const antigo = await textoDe(planoPdf({ ...base, referenciaCongelada: null, refeicoes: comFerro(null), mostrarCalorias: true, mostrarMicrosPdf: true }));
    expect(antigo).toContain(MSG_NUTRIENTES.naoRegistrados);
    expect(antigo).not.toContain('Nutrientes:');
    expect(await textoDe(planoPdf({ ...base, referenciaCongelada: null, refeicoes: comFerro(null), mostrarCalorias: true }))).not.toContain(MSG_NUTRIENTES.naoRegistrados);
  });

  it('RN-243/RN-244: texto livre — o texto de cada refeição, a meta e a distribuição; nenhuma energia calculada (refeição, dia, lista), mesmo com "Mostrar calorias"', async () => {
    const texto = await textoDe(planoPdf({
      modo: 'livre', mostrarCalorias: true, metaKcal: 2000, macrosPrescritos: { proteina: 20, carboidrato: 50, lipidio: 30 },
      refeicoes: [
        { id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: 'Mastigue devagar', diasSemana: [1, 2, 3, 4, 5], descricaoLivre: 'Arroz, feijão e salada à vontade', itens: [] },
        { id: randomUUID(), nome: 'Jantar', horario: '19:00', observacao: '', diasSemana: TODOS, descricaoLivre: 'Sopa de legumes', itens: [] },
      ],
      listas: [listaPdf([itemDaListaPdf('Pão, trigo, francês')])],
    }));
    for (const t of ['Arroz, feijão e salada à vontade', 'Sopa de legumes', 'Mastigue devagar', 'Meta: 2000 kcal', 'Distribuição prescrita: Proteína 20% · Carboidrato 50% · Lipídio 30%', 'Segunda a sexta', '2 refeições por dia', 'Sábado e domingo', '1 refeição por dia', 'Pão, trigo, francês — 50 g'])
      expect(texto, t).toContain(t);
    expect(texto.replace('Meta: 2000 kcal', '')).not.toContain('kcal'); // a meta é a prescrição; nada calculado (RN-243)
    expect(texto).not.toContain('Total do dia');
    expect(texto).not.toContain('Proteína: '); // os totais de macros também não
  });

  it('RN-252/RN-253: "Lista de substituição" e os conteúdos ligados no fim — só os publicados; energia da lista só com "Mostrar calorias"', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await criarRascunho(T.ctx, p.id, deps);
    await salvarRascunho(T.ctx, id, conteudo(true), deps);
    const dono = { planId: id, patientId: p.id };
    const { id: listaId } = await salvarLista(T.ctx, null, {
      nome: 'Trocas do dia a dia', orientacao: 'Troque um item do grupo por outro do mesmo grupo.',
      grupos: [{ id: randomUUID(), nome: 'Carboidratos — 1 porção', itens: [{ id: randomUUID(), foodId: idTaco(551), quantidadeG: '40', medida: null }] }],
    }, deps);
    await ligarLista(T.ctx, dono, listaId, deps);
    const fica = await novoConteudo(app.db, T, { titulo: 'Como ler rótulos' });
    const sai = await novoConteudo(app.db, T, { titulo: 'Guia de lanches' });
    await ligarConteudo(T.ctx, dono, fica.id, deps);
    await ligarConteudo(T.ctx, dono, sai.id, deps);
    await publicarPlano(T.ctx, p.id, id, deps);
    // despublicado depois da publicação do plano: o worker enxerga a ligação, o PDF não o lista (como a exportação)
    await withTenant(T.ctx, (tx) => tx.update(contents).set({ status: 'rascunho', publicadoEm: null }).where(eq(contents.id, sai.id)), app.db);
    let pdf: Buffer | null = null;
    expect(await job(T, id, { renderizar: async (d) => (pdf = await renderizarPlano(d)) })).toBe('pronto');
    const texto = textoWinAnsi(pdf!);
    const em = (t: string) => {
      expect(texto, t).toContain(t);
      return texto.indexOf(t);
    };
    expect(texto.match(/— 40 g · 139 kcal/g)).toHaveLength(2); // a tapioca da substituição no café e a da lista
    const ordem = [em('Beber 2 litros de água por dia.'), em('Lista de substituição'), em('Trocas do dia a dia'), em('Troque um item do grupo por outro do mesmo grupo.'), em('Carboidratos — 1 porção'), texto.lastIndexOf('— 40 g · 139 kcal'), em('Receitas e materiais do seu plano'), em('Orientação: Como ler rótulos')];
    expect(ordem).toEqual([...ordem].sort((a, b) => a - b));
    expect(texto).not.toContain('Guia de lanches');

    // sem "Mostrar calorias": a lista sem energia; conteúdo excluído ou não publicado: nada da seção
    const semCalorias = await textoDe(planoPdf({
      listas: [listaPdf([itemDaListaPdf('Pão, trigo, francês')])],
      conteudos: [
        { id: randomUUID(), contentId: null, titulo: 'Receita apagada', tipo: null, situacao: 'excluido' },
        { id: randomUUID(), contentId: randomUUID(), titulo: 'Ainda em rascunho', tipo: 'receita', situacao: 'nao_publicado' },
      ],
    }));
    expect(semCalorias).toContain('Pão, trigo, francês — 50 g');
    expect(semCalorias).not.toContain('kcal');
    for (const t of ['Receitas e materiais do seu plano', 'Receita apagada', 'Ainda em rascunho']) expect(semCalorias, t).not.toContain(t);
  });
});
