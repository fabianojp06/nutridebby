import { describe, expect, it } from 'vitest';
import { avaliacaoExportada, dadosDeExportacao } from '../../../test/exportacao';
import { textoDoPdf } from '../../../test/pdf';
import type { ArquivoExportado } from './exportacao-job';
import { renderizarProntuario } from './prontuario-pdf';

// Plano 21 (T8, US-342, RN-354, C-333): a avaliação física no PDF do prontuário — agrupada por fase, só o medido ou
// digitado, a contagem de fotos e anexos sem imprimir imagem, nunca estimativa calculada na leitura (classificação, faixa,
// fracionamento, superfície corporal, energia para o objetivo). O .test.ts monta os dados à mão (o caminho do banco ao PDF
// fica em exportacao.test.ts e rotulos-por-id.test.ts).
const arquivo = (tipo: ArquivoExportado['tipo'], posicao: ArquivoExportado['posicao'] = null): ArquivoExportado => ({
  data: '2026-09-01T12:00:00.000Z',
  tipo,
  posicao,
  formato: tipo === 'foto' ? 'jpg' : 'pdf',
  concordanciaEm: tipo === 'foto' ? '2026-09-01T12:00:00.000Z' : null,
  caminho: 'fora do ZIP',
});
const pdfDe = (antropometria: ReturnType<typeof avaliacaoExportada>[]) => renderizarProntuario(dadosDeExportacao({ antropometria }), 'Debby Silva');

describe('PDF do prontuário — avaliação física (Plano 21, US-342)', () => {
  it('agrupa por fase na ordem Adulto, Idoso, Gestante, com as datas em ordem dentro de cada grupo', async () => {
    const t = textoDoPdf(
      await pdfDe([
        avaliacaoExportada({ data: '2026-01-10', fase: 'idoso' }),
        avaliacaoExportada({ data: '2026-02-10', fase: 'gestante', idadeGestacionalDias: 143, pesoPreGestacionalKg: 58 }),
        avaliacaoExportada({ data: '2026-03-10', fase: 'adulto' }),
        avaliacaoExportada({ data: '2026-04-10', fase: 'idoso' }),
        avaliacaoExportada({ data: '2026-05-10', fase: 'adulto' }),
      ]),
    );
    const ordem = ['Adulto', '10/03/2026', '10/05/2026', 'Idoso', '10/01/2026', '10/04/2026', 'Gestante', '10/02/2026'].map((x) => [x, t.indexOf(x)] as const);
    for (const [x, i] of ordem) expect(i, x).toBeGreaterThanOrEqual(0);
    expect(ordem.map(([, i]) => i)).toEqual(ordem.map(([, i]) => i).toSorted((a, b) => a - b));
    expect(t).toContain('Idade gestacional: 20 semanas e 3 dias · peso antes da gestação 58,00 kg');
  });

  it('grupo sem avaliação não aparece; sem avaliação, "Nenhuma."', async () => {
    const t = textoDoPdf(await pdfDe([avaliacaoExportada({ fase: 'adulto' })]));
    expect(t).toContain('Adulto');
    expect(t).not.toContain('Idoso');
    expect(t).not.toContain('Gestante');
    expect(textoDoPdf(await pdfDe([]))).toMatch(/Antropometria\s*Nenhuma\./);
  });

  it('só o medido ou digitado: "(estimado)", método e protocolo (rótulo da exportação), medidas por grupo, observação com quebra de linha e "3 fotos, 1 anexo"', async () => {
    const pdf = await pdfDe([
      avaliacaoExportada({
        pesoEstimado: true,
        alturaEstimada: true,
        metodoComposicao: 'dobras',
        protocolo: 'jp7',
        protocoloRotulo: 'Jackson, Pollock e Ward, 7 dobras (1980)',
        densidade: 1.04512,
        percGordura: 24.44,
        circunferencias: { quadril: 100, braco_relaxado_d: 30.5, coxa: 50 },
        dobrasMm: { triceps: 12 },
        diametrosCm: { punho: 5.5, femur: 9 },
        alturaJoelhoCm: 50,
        observacao: 'Primeira linha\nSegunda linha',
        arquivos: [arquivo('foto', 'frente'), arquivo('foto', 'costas'), arquivo('foto', 'livre'), arquivo('laudo_equipamento')],
      }),
    ]);
    const t = textoDoPdf(pdf);
    for (const x of [
      '01/09/2026: peso 60,50 kg (estimado) · altura 165,0 cm (estimado) · IMC 22,22',
      'Composição corporal: Dobras cutâneas · Jackson, Pollock e Ward, 7 dobras (1980) · densidade 1,04512 · % de gordura 24,44',
      // na ordem dos grupos (membros superiores, tronco, membros inferiores) e as medidas antigas no fim
      'Circunferências: Braço relaxado (direito) 30,5 cm · Quadril 100 cm · Coxa (medida antiga) 50 cm',
      'Dobras: Tríceps 12 mm',
      'Diâmetro do punho 5,5 cm · Diâmetro do fêmur 9 cm · Altura do joelho 50 cm',
      'Primeira linha',
      'Segunda linha',
      '3 fotos, 1 anexo',
    ])
      expect(t).toContain(x);
    // a quebra de linha da observação fica (paraWinAnsi não a troca por "?")
    expect(t).not.toContain('linha?Segunda');
    // nenhuma imagem: as fotos só contam (RN-349)
    expect(pdf.toString('latin1')).not.toMatch(/\/Subtype\s*\/Image/);
    // estimativa não é conduta (C-333): nada calculado na leitura
    for (const proibido of ['Classificação', 'Eutrofia', 'Faixa de peso', 'Superfície corporal', 'Massa óssea', 'Massa muscular', 'Massa residual', 'cintura/quadril', 'objetivo', 'segundo', 'Ganho até agora']) {
      expect(t, proibido).not.toContain(proibido);
    }
  });

  it('singular e plural da contagem; só anexos ou só fotos; sem arquivo, sem a linha', async () => {
    const t = textoDoPdf(
      await pdfDe([
        avaliacaoExportada({ data: '2026-01-01', arquivos: [arquivo('foto', 'frente')] }),
        avaliacaoExportada({ data: '2026-02-01', arquivos: [arquivo('anexo'), arquivo('laudo_equipamento')] }),
        avaliacaoExportada({ data: '2026-03-01' }),
      ]),
    );
    expect(t).toContain('1 foto');
    expect(t).not.toContain('1 foto,');
    expect(t).toContain('2 anexos');
    expect(t).not.toMatch(/0 fotos|0 anexos/);
  });

  it('bioimpedância (os dados do equipamento, sem classificação) e Weltman (as duas medidas)', async () => {
    const t = textoDoPdf(
      await pdfDe([
        avaliacaoExportada({
          data: '2026-01-01',
          metodoComposicao: 'bioimpedancia',
          percGordura: 25,
          bioimpedancia: { perc_gordura: 25, massa_gorda_kg: 15.2, gordura_visceral_nivel: 8, idade_metabolica: 30, equipamento: 'InBody 270', jejum: true },
        }),
        avaliacaoExportada({ data: '2026-02-01', metodoComposicao: 'weltman', percGordura: 31.5, weltmanCm: { abdome_1: 90, abdome_2: 92.5 } }),
      ]),
    );
    for (const x of [
      'Composição corporal: Bioimpedância · % de gordura 25,00',
      'Bioimpedância: Massa gorda (kg) 15,20 · Gordura visceral (nível do equipamento) 8 · Idade metabólica (anos) 30 · Em jejum? Sim · Equipamento: InBody 270',
      'Composição corporal: Weltman (circunferências) · % de gordura 31,50',
      'Abdome 1 (entre o apêndice xifoide e a cicatriz umbilical) 90 cm · Abdome 2 (na altura da cicatriz umbilical) 92,5 cm',
    ])
      expect(t).toContain(x);
  });
});
