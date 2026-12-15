import { describe, expect, it, vi } from 'vitest';
import { paginasDoPdf, rodapesDoPdf, textoDoPdf, textosPorPagina } from '../../../test/pdf';
import type { DadosExportacao } from './exportacao-job';
import { renderizarProntuario } from './prontuario-pdf';

const agora = '2026-10-01T15:00:00.000Z';

function dados(atendimentos: number, exames: number): DadosExportacao {
  return {
    versao: 1,
    geradoEm: agora,
    dataEmissao: '2026-10-01',
    paciente: {
      nome: 'Ana Souza',
      dataNascimento: '1991-03-10',
      sexo: 'F',
      email: 'ana@ex.com',
      telefone: null,
      status: 'ativo',
      cadastradoEm: agora,
      autorizacoesIa: [],
      pesoOcultoNoAppEm: null,
      lembretesPausadosEm: null,
      cadastro: null,
    },
    anamneses: [],
    antropometria: [],
    gastoEnergetico: [],
    exames: Array.from({ length: exames }, (_, i) => ({
      data: '2026-09-01',
      titulo: `Painel ${i + 1}`,
      temLaudo: false,
      laudo: null,
      valores: Array.from({ length: 8 }, (_, j) => ({ nome: `Marcador ${j + 1}`, valor: j, unidade: 'mg/dL', referencia: null })),
      versoesAnteriores: [], // Plano 22: não vão ao PDF
      notaDeInterpretacao: null,
      mostradoNoAppEm: null, // Plano 22 (PR 3): não vai ao PDF
    })),
    atendimentos: Array.from({ length: atendimentos }, (_, i) => ({
      data: '2026-09-01',
      orientacoes: `Orientação do atendimento ${i + 1}: beber água e manter o plano.`,
      retornoPrevistoEm: null,
    })),
    planos: [],
    pedidosLgpd: [],
    consultas: [],
    lembretes: [],
    lembretesDeRotina: [],
    aceitesDoTermo: [],
    dispositivosPush: [],
    diario: [],
    conteudos: { vistos: [], favoritos: [] },
    documentos: [],
    ia: [],
    examesEnviados: [],
    iaNutri: { consentimentos: [], mensagens: [] },
    financeiro: [],
    conversa: null,
    mensagens: [],
    aniversario: [],
    laudosForaDoZip: false,
    tarefas: [],
    opinioes: [],
    pesquisasDeSatisfacao: [],
    questionarios: [],
    recordatorios: [],
    metas: [],
  };
}

const RODAPE = 'Dados exportados do NutriDebby (LGPD, art. 18)';

/** SUS-99: em toda página, o rodapé e o número "k/n" dentro da margem de baixo do A4 e na mesma linha. */
function confereRodapes(pdf: Buffer) {
  const rodapes = rodapesDoPdf(pdf, RODAPE);
  expect(rodapes.length).toBe(paginasDoPdf(pdf));
  rodapes.forEach(({ rotulo, numero }, i) => {
    expect(rotulo, `rodapé da página ${i + 1}`).toBeDefined();
    expect(numero, `número da página ${i + 1}`).toBeDefined();
    expect(rotulo!.y, `rodapé da página ${i + 1}`).toBeGreaterThan(0);
    expect(rotulo!.y, `rodapé da página ${i + 1}`).toBeLessThan(36);
    expect(Math.abs(numero!.y - rotulo!.y), `número da página ${i + 1} na linha do rodapé`).toBeLessThan(1);
    expect(numero!.x).toBeGreaterThan(rotulo!.x);
  });
}

describe('PDF do prontuário (exportação do titular, US-018)', () => {
  it('SUS-99: prontuário longo (mais de 10 páginas) gera com o rodapé e o número da página dentro de cada página (o rodapé por `bottom` quebrava o @react-pdf 4.9)', async () => {
    const avisos = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const pdf = await renderizarProntuario(dados(320, 40), 'Debby Silva');
      const n = paginasDoPdf(pdf);
      expect(n).toBeGreaterThanOrEqual(10);
      const texto = textoDoPdf(pdf);
      expect(texto).toContain(RODAPE);
      expect(texto).toContain(`${n}/${n}`);
      expect(texto).toContain('Orientação do atendimento 320');
      confereRodapes(pdf);
      expect(avisos).not.toHaveBeenCalled();
    } finally {
      avisos.mockRestore();
    }
  });

  it('SUS-99: prontuário curto (1 a poucas páginas): o rodapé e o número ficam dentro da página, não abaixo dela', async () => {
    for (const atendimentos of [3, 80]) {
      const pdf = await renderizarProntuario(dados(atendimentos, 0), 'Debby Silva');
      // curtos, abaixo das ~10 páginas em que o padrão antigo quebrava; a contagem exata muda com as seções do prontuário
      const n = paginasDoPdf(pdf);
      if (atendimentos === 3) expect(n).toBe(1);
      else expect(n).toSatisfy((p: number) => p >= 2 && p < 10);
      confereRodapes(pdf);
    }
  });

  it('o corpo não encosta no rodapé: entre a última linha do corpo e a do rodapé, pelo menos uma linha (14 pt) e 10 pt de folga', async () => {
    const pdf = await renderizarProntuario(dados(320, 40), 'Debby Silva');
    for (const textos of textosPorPagina(pdf)) {
      const rodape = textos.find((t) => t.texto === RODAPE)!;
      const corpo = textos.filter((t) => t !== rodape && !/^\d+\/\d+$/.test(t.texto));
      expect(Math.min(...corpo.map((t) => t.y)) - rodape.y).toBeGreaterThanOrEqual(24); // sem o paddingBottom 48: ~18
    }
  });
});

describe('Plano 27 (RN-531, RN-553): questionários pré-consulta e a nota SIC no prontuario.pdf', () => {
  // textoDoPdf junta as linhas sem separador (a quebra de linha come o espaço) e lê o WinAnsi como latin1 ("—" = 0x97)
  const plano = (t: string) => t.replace(/\s+/g, '').replace(/—/g, '\x97');
  const TITULO = plano('Questionários pré-consulta — informações dadas pelo paciente (SIC)');
  const base = { origem: 'nutri' as const, consulta: null, enviadoEm: agora, expiraEm: agora, canceladoEm: null, canceladoMotivo: null };
  const respondido = {
    ...base,
    modelo: 'Pré-consulta MARCADOR-RESPONDIDO',
    situacao: 'respondido' as const,
    respondidoEm: '2026-11-18T23:12:00.000Z',
    diaDaResposta: '2026-11-18',
    respondidoVia: 'link' as const,
    perguntas: [
      { pergunta: 'Qual é o principal motivo da consulta?', resposta: 'Emagrecer com saúde' },
      { pergunta: 'Usa algum medicamento?', resposta: null },
    ],
  };
  const aberto = (situacao: 'enviado' | 'cancelado' | 'expirado') => ({
    ...base,
    modelo: `Pré-consulta MARCADOR-${situacao}`,
    situacao,
    respondidoEm: null,
    diaDaResposta: null,
    respondidoVia: null,
    perguntas: [{ pergunta: 'Qual é o principal motivo da consulta?', resposta: null }],
  });

  it('a seção leva só os respondidos (data, canal e cada pergunta, "Sem resposta" na que ficou em branco); a anamnese copiada leva a nota SIC', async () => {
    const d = dados(0, 0);
    d.questionarios = [respondido, aberto('enviado'), aberto('cancelado'), aberto('expirado')];
    d.anamneses = [
      { data: '2026-11-20', modelo: 'Pré-consulta (questionário)', respostas: [{ pergunta: 'Qual é o principal motivo da consulta?', resposta: 'Emagrecer' }], origemQuestionario: { respondidoEm: respondido.respondidoEm, diaDaResposta: '2026-11-18' } },
      { data: '2026-11-21', modelo: 'Consulta', respostas: [], origemQuestionario: null },
    ];
    const texto = plano(textoDoPdf(await renderizarProntuario(d, 'Debby Silva')));
    const nota = plano('Contém respostas do questionário respondido pelo paciente em 18/11/2026 (SIC — segundo informações coletadas).');
    // a nota sai uma vez, na anamnese copiada (logo depois do título dela), não na anamnese comum
    expect(texto.split(nota).length - 1).toBe(1);
    expect(texto.indexOf(nota)).toBeGreaterThan(texto.indexOf(plano('20/11/2026 · Pré-consulta (questionário)')));
    expect(texto.indexOf(nota)).toBeLessThan(texto.indexOf(plano('21/11/2026 · Consulta')));
    const secao = texto.slice(texto.indexOf(TITULO));
    expect(texto.indexOf(TITULO)).toBeGreaterThan(-1);
    expect(secao).toContain(plano('18/11/2026 · Pré-consulta MARCADOR-RESPONDIDO · pelo link do e-mail'));
    expect(secao).toContain(plano('Qual é o principal motivo da consulta?: Emagrecer com saúde'));
    expect(secao).toContain(plano('Usa algum medicamento?: Sem resposta'));
    for (const fora of ['MARCADOR-enviado', 'MARCADOR-cancelado', 'MARCADOR-expirado']) expect(texto, fora).not.toContain(fora);
  });

  it('sem questionário respondido: a seção diz "Nenhum."', async () => {
    const d = dados(0, 0);
    d.questionarios = [aberto('enviado')];
    const texto = plano(textoDoPdf(await renderizarProntuario(d, 'Debby Silva')));
    expect(texto).toContain(`${TITULO}Nenhum.`);
  });
});

describe('Plano 21B (T7, US-644, LB-D10, m5): a marca "IA" não sai no PDF do prontuário', () => {
  it('prontuario-pdf.tsx não lê a origem da IA nem os textos da marca', async () => {
    const { readFileSync } = await import('node:fs');
    const fonte = readFileSync('src/modules/pacientes/prontuario-pdf.tsx', 'utf8');
    expect(fonte).not.toMatch(/biaIa|bia_ia_|marcaOrigem|notaOrigem|origemNaVersao/);
  });
});
