import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { paginasDoPdf, textoDoPdf as textoCru } from '../../../test/pdf';
import { closeDb } from '@/db/client';
import { formulariosImpressao, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getBoss, stopBoss } from '@/jobs/boss';
import type { Pergunta } from '@/modules/pacientes/anamnese-tipos';
import { salvarModelo } from '@/modules/pacientes/anamnese';
import { resolverCaminho } from '@/modules/plataforma/armazenamento';
import { MSG_FORMULARIOS } from './constantes';
import { folhaDeAvaliacao } from './folha-avaliacao';
import { renderizarFormulario, type EntradaDoPdf } from './formulario-pdf';
import { gerarFormularioPdf } from './formulario-pdf-job';
import { pedirFormulario } from './formularios';

/** Plano 29 (RN-624, RN-625, RN-628, CS-604): o PDF do formulário em branco. */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});
const dataDir = process.env.DATA_DIR!;
const M = MSG_FORMULARIOS;

const marca = (o: Partial<EntradaDoPdf['marca']> = {}): EntradaDoPdf['marca'] => ({
  nome: 'Consultório Debby', nutricionista: 'Débora Silva', crn: 'CRN-3 12345', logo: null, cor: '#1d6b5a', ...o,
});
const p = (tipo: Pergunta['tipo'], rotulo: string, extra: Partial<Pergunta> = {}): Pergunta => ({ id: randomUUID(), tipo, rotulo, obrigatoria: false, ...extra });
const SETE: Pergunta[] = [
  p('texto_curto', 'Profissão'),
  p('texto_longo', 'Queixa principal', { obrigatoria: true }),
  p('numero', 'Horas de sono', { unidade: 'h' }),
  p('sim_nao', 'Fuma'),
  p('escolha_unica', 'Intestino', { opcoes: ['Preso', 'Normal', 'Solto'] }),
  p('multipla_escolha', 'Refeições do dia', { opcoes: ['Café da manhã', 'Almoço', 'Jantar'] }),
  p('data', 'Último exame'),
];
const anamnese = (perguntas: Pergunta[], m = marca()): EntradaDoPdf => ({ marca: m, titulo: 'Anamnese — Primeira consulta', conteudo: { tipo: 'perguntas', perguntas } });
const contar = (texto: string, trecho: string) => texto.split(trecho).length - 1;
/** O travessão sai em WinAnsi (0x97), que o latin1 de `textoDoPdf` lê como caractere de controle. */
const textoDoPdf = (pdf: Buffer) => textoCru(pdf).replace(/\x97/g, '—');
/** Os trechos de um texto com campos ("A · B", "Data: …  Horário: …"): o PDF pode partir a linha entre eles. */
const trechos = (t: string) => t.split(/ · | {2}/);

describe('renderizarFormulario: cabeçalho, identificação, assinatura e rodapé (RN-625)', () => {
  it('identificação em branco, "Nutricionista: {nome}", o CRN uma vez como está no Perfil, o bloco de assinatura e "Página 1 de N"', async () => {
    const pdf = await renderizarFormulario(anamnese(SETE));
    const texto = textoDoPdf(pdf);
    const n = paginasDoPdf(pdf);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(texto).toContain('Consultório Debby');
    expect(texto).toContain(M.cabecalho.nutricionista('Débora Silva'));
    expect(contar(texto, 'CRN-3 12345')).toBe(1);
    expect(texto).not.toContain('CRN CRN-3');
    expect(texto).not.toContain(M.cabecalho.semCrn);
    expect(texto).toContain('Anamnese — Primeira consulta');
    for (const r of [M.pdfNome.nome, M.pdfNome.nomeSocial, M.pdfNome.nascimento, ...trechos(M.pdfNome.data)]) expect(texto).toContain(r);
    for (const parte of trechos(M.assinatura)) expect(texto).toContain(parte); // o bloco quebra em linhas, uma por campo
    expect(texto).toContain(M.rodape(1, n));
    expect(contar(texto, 'Depois de preenchido, este formulário faz parte do prontuário e é sigiloso.')).toBe(n);
  });

  it('revisão de normas da T6: "Nome social (se houver):" logo depois de "Nome completo:", data e horário do atendimento (não a de geração) e o fim com "Horário"', async () => {
    const texto = textoDoPdf(await renderizarFormulario(anamnese(SETE)));
    expect(M.pdfNome.data).toBe('Data: ___/___/______  Horário: ___:___');
    expect(texto.indexOf(M.pdfNome.nomeSocial)).toBeGreaterThan(texto.indexOf(M.pdfNome.nome));
    expect(texto.indexOf(M.pdfNome.nomeSocial)).toBeLessThan(texto.indexOf(M.pdfNome.nascimento));
    expect(contar(texto, 'Horário: ___:___')).toBe(2); // a identificação e o bloco do fim
    expect(texto).not.toMatch(/\d{2}\/\d{2}\/\d{4}/); // nenhuma data preenchida (o mesmo PDF serve a muitas consultas)
    expect(M.intro).toContain('para preencher à mão na consulta');
  });

  it('"Paciente: ____" no topo de toda página (N ocorrências em N páginas)', async () => {
    const muitas = Array.from({ length: 60 }, (_, i) => p('texto_longo', `Pergunta ${i + 1}`));
    const pdf = await renderizarFormulario(anamnese(muitas));
    const n = paginasDoPdf(pdf);
    expect(n).toBeGreaterThan(1);
    expect(contar(textoDoPdf(pdf), M.cabecalho.paciente)).toBe(n);
  });

  it('sem o nome profissional: "Nutricionista: ________", nunca o nome do consultório', async () => {
    const texto = textoDoPdf(await renderizarFormulario(anamnese(SETE, marca({ nutricionista: null }))));
    expect(texto).toContain(M.cabecalho.semNome);
    expect(texto).not.toContain('Nutricionista: Consultório Debby');
  });

  it('sem CRN: "CRN: ________"', async () => {
    const texto = textoDoPdf(await renderizarFormulario(anamnese(SETE, marca({ crn: null }))));
    expect(texto).toContain(M.cabecalho.semCrn);
  });

  it('com logo (PNG) gera sem erro', async () => {
    const sharp = (await import('sharp')).default;
    const logo = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#1d6b5a' } }).png().toBuffer();
    const pdf = await renderizarFormulario(anamnese(SETE, marca({ logo })));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('renderizarFormulario: perguntas (RN-624)', () => {
  it('os sete tipos com o campo de cada um; obrigatória com " *" e a legenda', async () => {
    const texto = textoDoPdf(await renderizarFormulario(anamnese(SETE)));
    for (const q of SETE) expect(texto).toContain(q.rotulo);
    expect(texto).toContain('Queixa principal *');
    expect(texto).not.toContain('Profissão *');
    expect(texto).toContain(M.pdfNome.legenda);
    expect(texto).toContain('h'); // a unidade do número, ao lado da caixa
    expect(texto).toMatch(/Sim[\s\S]*Não/);
    for (const o of ['Preso', 'Normal', 'Solto', 'Café da manhã', 'Almoço', 'Jantar']) expect(texto).toContain(o);
    expect(contar(texto, M.pdfNome.umaOpcao)).toBe(1);
    expect(contar(texto, M.pdfNome.varias)).toBe(1);
    expect(texto).toContain('____/____/______');
    // as marcas de escolha são desenhadas (§7), nunca "( )" ou "[ ]" de texto
    expect(texto).not.toContain('( )');
    expect(texto).not.toContain('[ ]');
  });

  it('sem obrigatória: sem a legenda', async () => {
    const texto = textoDoPdf(await renderizarFormulario(anamnese([p('texto_curto', 'Profissão')])));
    expect(texto).not.toContain(M.pdfNome.legenda);
  });

  it('texto fora do WinAnsi não quebra o PDF', async () => {
    const texto = textoDoPdf(await renderizarFormulario(anamnese([p('texto_curto', 'Glicemia ≥ 100 😀')])));
    expect(texto).toContain('Glicemia >= 100 ?');
  });
});

describe('renderizarFormulario: folha de avaliação física (RN-628)', () => {
  it('seções, unidades, as colunas das dobras e "Observações"', async () => {
    const folha = folhaDeAvaliacao();
    const texto = textoDoPdf(await renderizarFormulario({ marca: marca(), titulo: M.linha.avaliacaoFisica, conteudo: { tipo: 'folha', folha } }));
    for (const s of folha.secoes) {
      expect(texto).toContain(s.titulo);
      for (const c of s.campos) expect(texto).toContain(c.rotulo);
    }
    for (const col of folha.colunasDasMedidas) expect(texto).toContain(col);
    expect(texto).toContain(M.pdfNome.observacoes);
    for (const parte of trechos(M.assinatura)) expect(texto).toContain(parte); // o bloco quebra em linhas, uma por campo
    for (const r of trechos(M.pdfNome.data)) expect(texto).toContain(r); // data e horário do atendimento (594, art. 5º, I)
  });
});

describe('gerarFormularioPdf: nenhum dado de paciente (CS-604)', () => {
  it('a entrada do renderizador tem só as chaves de EntradaDoPdf; o PDF não leva o paciente do consultório', async () => {
    const T = await novoTenant(app.db);
    await owner.db.update(tenants).set({ crn: 'CRN-3 12345', nomeProfissional: 'Débora Silva' }).where(eq(tenants.id, T.tenantId));
    await novoPaciente(app.db, T.ctx, { nome: 'Joana Pacientíssima' });
    const m = await salvarModelo(T.ctx, null, { nome: 'Primeira consulta', perguntas: SETE }, app.db);
    const { formularioId } = await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, { db: app.db, boss: await getBoss() });
    const espia = vi.fn(renderizarFormulario);
    await gerarFormularioPdf({ tenantId: T.tenantId, formularioId }, { db: app.db, dataDir, ultimaTentativa: false, renderizar: espia });
    expect(espia).toHaveBeenCalledTimes(1);
    const e = espia.mock.calls[0][0];
    expect(Object.keys(e).sort()).toEqual(['conteudo', 'marca', 'titulo']);
    expect(Object.keys(e.marca).sort()).toEqual(['cor', 'crn', 'logo', 'nome', 'nutricionista']);
    expect(Object.keys(e.conteudo).sort()).toEqual(['perguntas', 'tipo']);
    expect(JSON.stringify(e)).not.toContain('Joana');
    expect(e.marca.nutricionista).toBe('Débora Silva');

    const [l] = await withTenant(T.ctx, (tx) => tx.select().from(formulariosImpressao), app.db);
    expect(l.status).toBe('pronto');
    const texto = textoDoPdf(await readFile(resolverCaminho(dataDir, l.pdfPath!)));
    expect(texto).toContain('Queixa principal');
    expect(texto).not.toContain('Joana');
    expect(texto).not.toContain('Pacientíssima');
  });
});

describe('gerarFormularioPdf: sem nome profissional (revisão de normas da T6)', () => {
  it('o cabeçalho sai "Nutricionista: ________", nunca com o nome do consultório', async () => {
    const T = await novoTenant(app.db, 'Consultório Sem Nome Profissional');
    await owner.db.update(tenants).set({ nomeProfissional: null }).where(eq(tenants.id, T.tenantId));
    const { formularioId } = await pedirFormulario(T.ctx, { tipo: 'avaliacao_fisica', modeloId: null }, { db: app.db, boss: await getBoss() });
    const espia = vi.fn(renderizarFormulario);
    await gerarFormularioPdf({ tenantId: T.tenantId, formularioId }, { db: app.db, dataDir, ultimaTentativa: false, renderizar: espia });
    expect(espia.mock.calls[0][0].marca.nutricionista).toBeNull();
    const [l] = await withTenant(T.ctx, (tx) => tx.select().from(formulariosImpressao), app.db);
    const texto = textoDoPdf(await readFile(resolverCaminho(dataDir, l.pdfPath!)));
    expect(texto).toContain(M.cabecalho.semNome);
    expect(texto).not.toContain('Nutricionista: Consultório Sem Nome Profissional');
  });
});
