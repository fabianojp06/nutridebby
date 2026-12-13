import { describe, expect, it } from 'vitest';
import { comItem } from '../../../test/formulas';
import { MSG_ANTROPO } from './antropometria-constantes';
import {
  avisosDePopulacao,
  calcularComposicao,
  DOBRAS,
  dobrasDoProtocolo,
  FRACIONAMENTO,
  fracionamento,
  mlg,
  PROTOCOLOS,
  protocolosValidados,
  rotuloDoProtocolo,
  SEM_PROTOCOLO,
  WELTMAN,
  type DobraId,
  type ProtocoloId,
  type Sexo,
} from './formulas-composicao';

/** Apêndice A: tolerância ±0,01. */
const perto = (v: number, esperado: number) => expect(Math.abs(v - esperado), `${v} ≠ ${esperado}`).toBeLessThanOrEqual(0.01);

/** Os 7 ids do CHECK `anthropometry_protocolo_valido` (src/db/schema/pacientes.ts). */
const IDS_DO_CHECK = ['jp3', 'jp7', 'guedes3', 'durnin4', 'faulkner4', 'petroski4', 'nenhum'] as const;
const SETE_DE_HOJE = ['peitoral', 'axilar_media', 'triceps', 'subescapular', 'abdominal', 'suprailiaca', 'coxa'];

/** As 7 dobras de hoje somando `v` (a mesma montagem de `formulas.test.ts`). */
const sete = (v: number): Partial<Record<DobraId, number>> =>
  Object.fromEntries(dobrasDoProtocolo('jp7', 'M').map((d, i) => [d, i === 0 ? v - 6 * Math.floor(v / 7) : Math.floor(v / 7)]));

const dobras = (protocolo: ProtocoloId, sexo: Sexo, idade: number, d: Partial<Record<DobraId, number>>, peso = 70, altura = 170) =>
  calcularComposicao({ metodo: 'dobras', protocolo, sexo, idade, pesoKg: peso, alturaCm: altura, dobras: d });

describe('DOBRAS e protocolos (RN-334, §9.7)', () => {
  it('9 dobras, na ordem da §9.7, com os rótulos da §6.2', () => {
    expect(DOBRAS.map((d) => d.id)).toEqual(['biceps', 'triceps', 'subescapular', 'axilar_media', 'peitoral', 'abdominal', 'suprailiaca', 'coxa', 'panturrilha_medial']);
    expect(DOBRAS.map((d) => d.rotulo)).toEqual(['Bíceps', 'Tríceps', 'Subescapular', 'Axilar média', 'Peitoral', 'Abdominal', 'Supra-ilíaca', 'Coxa', 'Panturrilha medial']);
  });

  it('JP 7 pede as 7 dobras de hoje nos dois sexos (lista explícita, nunca DOBRAS.map)', () => {
    expect(dobrasDoProtocolo('jp7', 'M')).toEqual(SETE_DE_HOJE);
    expect(dobrasDoProtocolo('jp7', 'F')).toEqual(SETE_DE_HOJE);
    expect(dobrasDoProtocolo('jp3', 'M')).toEqual(['peitoral', 'abdominal', 'coxa']);
    expect(dobrasDoProtocolo('jp3', 'F')).toEqual(['triceps', 'suprailiaca', 'coxa']);
  });

  it('dobras de cada protocolo por sexo (US-332)', () => {
    expect(dobrasDoProtocolo('guedes3', 'M')).toEqual(['triceps', 'abdominal', 'suprailiaca']);
    expect(dobrasDoProtocolo('guedes3', 'F')).toEqual(['subescapular', 'suprailiaca', 'coxa']);
    expect(dobrasDoProtocolo('durnin4', 'M')).toEqual(['biceps', 'triceps', 'subescapular', 'suprailiaca']);
    expect(dobrasDoProtocolo('durnin4', 'F')).toEqual(['biceps', 'triceps', 'subescapular', 'suprailiaca']);
    expect(dobrasDoProtocolo('faulkner4', 'M')).toEqual(['triceps', 'subescapular', 'abdominal', 'suprailiaca']);
    expect(dobrasDoProtocolo('petroski4', 'M')).toEqual(['triceps', 'subescapular', 'suprailiaca', 'panturrilha_medial']);
    expect(dobrasDoProtocolo('petroski4', 'F')).toEqual(['axilar_media', 'suprailiaca', 'coxa', 'panturrilha_medial']);
    const ids = new Set(DOBRAS.map((d) => d.id as string));
    for (const p of PROTOCOLOS) for (const s of ['M', 'F'] as const) for (const d of p.dobras[s]) expect(ids.has(d), `${p.id}/${s}/${d}`).toBe(true);
  });

  it('portão (AF-D34): JP 3 e JP 7 nasceram validados; em 13/12/2026 a P-08 ligou Guedes, Durnin, Faulkner e Weltman; Petroski e o fracionamento seguem desligados', () => {
    expect(PROTOCOLOS.map((p) => p.id)).toEqual(['jp3', 'jp7', 'guedes3', 'durnin4', 'faulkner4', 'petroski4']);
    expect(protocolosValidados().map((p) => p.id)).toEqual(['jp3', 'jp7', 'guedes3', 'durnin4', 'faulkner4']);
    expect(PROTOCOLOS.filter((p) => !p.validada).map((p) => p.id)).toEqual(['petroski4']);
    expect(WELTMAN.validada).toBe(true);
    expect(FRACIONAMENTO.validada).toBe(false);
    for (const p of PROTOCOLOS) expect(p.versao, p.id).toBe(1);
    expect(PROTOCOLOS.find((p) => p.id === 'faulkner4')!.temDensidade).toBe(false);
    for (const p of PROTOCOLOS.filter((p) => p.id !== 'faulkner4')) expect(p.temDensidade, p.id).toBe(true);
  });
});

describe('rotuloDoProtocolo (fonte única, AF-D22, AF-D73)', () => {
  it('JP por sexo; os outros com nome e ano', () => {
    expect(rotuloDoProtocolo('jp7', 'F')).toBe('Jackson, Pollock e Ward, 7 dobras (1980)');
    expect(rotuloDoProtocolo('jp7', 'M')).toBe('Jackson e Pollock, 7 dobras (1978)');
    expect(rotuloDoProtocolo('jp3', 'F')).toBe('Jackson, Pollock e Ward, 3 dobras (1980)');
    expect(rotuloDoProtocolo('jp3', 'M')).toBe('Jackson e Pollock, 3 dobras (1978)');
    expect(rotuloDoProtocolo('guedes3', 'M')).toBe('Guedes, 3 dobras (1985)');
    expect(rotuloDoProtocolo('durnin4', 'F')).toBe('Durnin e Womersley, 4 dobras (1974)');
    expect(rotuloDoProtocolo('faulkner4', 'M')).toBe('Faulkner, 4 dobras (1968)');
    expect(rotuloDoProtocolo('petroski4', 'F')).toBe('Petroski, 4 dobras (1995)');
  });

  it('sem sexo: o nome sem o autor de um sexo só', () => {
    for (const id of ['jp3', 'jp7']) {
      const r = rotuloDoProtocolo(id, null);
      expect(r).not.toBe(rotuloDoProtocolo(id, 'M'));
      expect(r).not.toBe(rotuloDoProtocolo(id, 'F'));
      expect(r).not.toMatch(/Ward|1978|1980/);
      expect(r).toMatch(/Jackson/);
    }
    expect(rotuloDoProtocolo('jp7', null)).toBe('Jackson-Pollock, 7 dobras');
    expect(rotuloDoProtocolo('guedes3', null)).toBe('Guedes, 3 dobras (1985)');
  });

  it("'nenhum' → '—' (SEM_PROTOCOLO)", () => {
    expect(SEM_PROTOCOLO).toBe('—');
    expect(rotuloDoProtocolo('nenhum', null)).toBe('—');
    expect(rotuloDoProtocolo('nenhum', 'F')).toBe('—');
  });

  it('os 7 ids do CHECK têm rótulo não vazio, sem o id cru, nos dois sexos e sem sexo; id fora do CHECK lança', () => {
    for (const id of IDS_DO_CHECK) {
      for (const sexo of ['M', 'F', null] as const) {
        const r = rotuloDoProtocolo(id, sexo);
        expect(r.trim(), `${id}/${sexo}`).not.toBe('');
        expect(r, `${id}/${sexo}`).not.toContain(id);
        expect(r, `${id}/${sexo}`).not.toMatch(/undefined|null/);
      }
    }
    for (const fora of ['', 'jp5', 'JP3', 'weltman', 'toString', '__proto__', 'constructor']) expect(() => rotuloDoProtocolo(fora, 'M'), fora).toThrow();
  });
});

describe('calcularComposicao — dobras', () => {
  it('JP 3 da mulher de 35 anos, tríceps, supra-ilíaca e coxa 20 → 24,44 % (o mesmo do E2E de hoje)', () => {
    expect(dobras('jp3', 'F', 35, { triceps: 20, suprailiaca: 20, coxa: 20 })).toEqual({ ok: true, densidade: 1.04333, percGordura: 24.44, versao: 1 });
  });

  it('casos de hoje de formulas.test.ts pelo caminho novo, com os mesmos números', () => {
    expect(dobras('jp3', 'M', 30, { peitoral: 15, abdominal: 20, coxa: 15 })).toEqual({ ok: true, densidade: 1.06432, percGordura: 15.08, versao: 1 });
    expect(dobras('jp7', 'M', 30, sete(100))).toMatchObject({ ok: true, percGordura: 14.63 });
    expect(dobras('jp7', 'F', 35, sete(100))).toMatchObject({ ok: true, percGordura: 20.92 });
    // dobra a mais (bíceps) não muda o JP
    expect(dobras('jp3', 'M', 30, { peitoral: 15, abdominal: 20, coxa: 15, biceps: 40 })).toMatchObject({ percGordura: 15.08 });
  });

  it('dobra faltando → faltando, com os ids do protocolo daquele sexo', () => {
    expect(dobras('jp3', 'M', 30, {})).toEqual({ ok: false, motivo: 'faltando', faltando: ['peitoral', 'abdominal', 'coxa'] });
    expect(dobras('jp3', 'F', 30, { coxa: 10 })).toEqual({ ok: false, motivo: 'faltando', faltando: ['triceps', 'suprailiaca'] });
    const semAxilar = { peitoral: 10, triceps: 10, subescapular: 10, abdominal: 10, suprailiaca: 10, coxa: 10 };
    expect(dobras('jp7', 'F', 35, semAxilar)).toEqual({ ok: false, motivo: 'faltando', faltando: ['axilar_media'] });
    for (const x of [Number.NaN, Number.POSITIVE_INFINITY, -1]) expect(dobras('jp3', 'M', 30, { peitoral: x, abdominal: 20, coxa: 15 })).toMatchObject({ ok: false, faltando: ['peitoral'] });
  });

  it('protocolo validada: false → indisponível (antes de olhar as dobras)', async () => {
    for (const s of ['M', 'F'] as const) expect(dobras('petroski4', s, 30, {}), `petroski4/${s}`).toEqual({ ok: false, motivo: 'indisponivel' });
    // os ligados em 13/12/2026 voltam a ficar indisponíveis se desligados pelo comItem
    for (const p of ['guedes3', 'durnin4', 'faulkner4'] as const) {
      await comItem(PROTOCOLOS, p, { validada: false }, () => {
        for (const s of ['M', 'F'] as const) expect(dobras(p, s, 30, {}), `${p}/${s}`).toEqual({ ok: false, motivo: 'indisponivel' });
      });
    }
  });

  it('Durnin e Womersley: até 16 anos usa a linha "< 17" da tabela (c e m próprios), 17 a 19 a seguinte', () => {
    // soma 40 mm, log10(40) = 1,60206. Mulher de 16: 1,1369 − 0,0598 × log10(40) = 1,04110; de 17: 1,1549 − 0,0678 × log10(40) = 1,04627.
    const d = { biceps: 6, triceps: 10, subescapular: 12, suprailiaca: 12 };
    const r16 = dobras('durnin4', 'F', 16, d);
    const r17 = dobras('durnin4', 'F', 17, d);
    if (!r16.ok || !r17.ok) throw new Error('esperava ok');
    expect(r16.densidade).toBeCloseTo(1.0411, 4);
    expect(r17.densidade).toBeCloseTo(1.04627, 4);
  });

  it('JP desligado pelo comItem também fica indisponível', async () => {
    await comItem(PROTOCOLOS, 'jp3', { validada: false }, () => {
      expect(dobras('jp3', 'F', 35, { triceps: 20, suprailiaca: 20, coxa: 20 })).toEqual({ ok: false, motivo: 'indisponivel' });
    });
    expect(dobras('jp3', 'F', 35, { triceps: 20, suprailiaca: 20, coxa: 20 }).ok).toBe(true);
  });

  it('versão gravada = a versão do protocolo', async () => {
    await comItem(PROTOCOLOS, 'jp7', { versao: 3 }, () => {
      expect(dobras('jp7', 'M', 30, sete(100))).toMatchObject({ ok: true, versao: 3 });
    });
  });

  it('idade, peso ou altura não finitos lançam RangeError', () => {
    expect(() => dobras('jp3', 'M', Number.NaN, { peitoral: 15, abdominal: 20, coxa: 15 })).toThrow(RangeError);
  });

  it('Faulkner dá o %G direto, com densidade nula', async () => {
    await comItem(PROTOCOLOS, 'faulkner4', { validada: true }, () => {
      const r = dobras('faulkner4', 'F', 30, { triceps: 10, subescapular: 10, abdominal: 10, suprailiaca: 10 });
      expect(r).toMatchObject({ ok: true, densidade: null });
    });
  });

  it('Durnin e Womersley escolhe os coeficientes pela faixa etária (a densidade muda ao cruzar a faixa)', async () => {
    await comItem(PROTOCOLOS, 'durnin4', { validada: true }, () => {
      const d4 = { biceps: 10, triceps: 10, subescapular: 10, suprailiaca: 10 };
      const r29 = dobras('durnin4', 'M', 29, d4);
      const r30 = dobras('durnin4', 'M', 30, d4);
      const r39 = dobras('durnin4', 'M', 39, d4);
      if (!r29.ok || !r30.ok || !r39.ok) throw new Error('esperava ok');
      expect(r29.densidade).not.toBe(r30.densidade);
      expect(r30.densidade).toBe(r39.densidade); // mesma faixa (30 a 39)
    });
  });

  it('Petroski da mulher usa peso e altura; o do homem não', async () => {
    await comItem(PROTOCOLOS, 'petroski4', { validada: true }, () => {
      const f = { axilar_media: 15, suprailiaca: 15, coxa: 15, panturrilha_medial: 15 };
      expect(dobras('petroski4', 'F', 30, f, 60, 160)).not.toEqual(dobras('petroski4', 'F', 30, f, 80, 160));
      expect(dobras('petroski4', 'F', 30, f, 60, 160)).not.toEqual(dobras('petroski4', 'F', 30, f, 60, 175));
      const m = { triceps: 15, subescapular: 15, suprailiaca: 15, panturrilha_medial: 15 };
      expect(dobras('petroski4', 'M', 30, m, 60, 160)).toEqual(dobras('petroski4', 'M', 30, m, 90, 190));
    });
  });

  it('Petroski da mulher: dobras e coeficientes da MESMA variante (axilar média, supra-ilíaca, coxa, panturrilha medial)', async () => {
    // conta à mão (não é exemplo do artigo; a P-08 traz o do artigo): X = 60, I = 30, P = 60, A = 160
    // D = 1,03465850 − 0,00063129·60 + 0,00000187·3600 − 0,00031165·30 − 0,00048890·60 + 0,00051345·160 = 1,0469816
    // %G (Siri) = 495 / 1,0469816 − 450 = 22,79. Com os coeficientes da variante SB/TR/SI/PM (1,02902361…) daria 24,39.
    expect(dobrasDoProtocolo('petroski4', 'F')).toEqual(['axilar_media', 'suprailiaca', 'coxa', 'panturrilha_medial']);
    await comItem(PROTOCOLOS, 'petroski4', { validada: true }, () => {
      const f = { axilar_media: 15, suprailiaca: 15, coxa: 15, panturrilha_medial: 15 };
      expect(dobras('petroski4', 'F', 30, f, 60, 160)).toEqual({ ok: true, densidade: 1.04698, percGordura: 22.79, versao: 1 });
    });
  });

  it('propriedades dos não validados (sem afirmar valor de artigo): densidade entre 1,0 e 1,1 e %G entre 3 e 60', async () => {
    for (const id of ['guedes3', 'durnin4', 'faulkner4', 'petroski4'] as const) {
      await comItem(PROTOCOLOS, id, { validada: true }, () => {
        for (const sexo of ['M', 'F'] as const) {
          for (const idade of [20, 30, 45, 60]) {
            for (const mm of [5, 10, 20]) {
              for (const [peso, altura] of [[55, 155], [70, 170], [95, 185]] as const) {
                const d = Object.fromEntries(dobrasDoProtocolo(id, sexo).map((x) => [x, mm]));
                const r = dobras(id, sexo, idade, d, peso, altura);
                const onde = `${id}/${sexo}/${idade}/${mm}/${peso}/${altura}`;
                if (!r.ok) throw new Error(`esperava ok: ${onde}`);
                if (r.densidade !== null) {
                  expect(r.densidade, onde).toBeGreaterThanOrEqual(1.0);
                  expect(r.densidade, onde).toBeLessThanOrEqual(1.1);
                }
                expect(r.percGordura, onde).toBeGreaterThanOrEqual(3);
                expect(r.percGordura, onde).toBeLessThanOrEqual(60);
              }
            }
          }
        }
      });
    }
  });
});

describe('calcularComposicao — Weltman', () => {
  const welt = (sexo: Sexo, a1: number, a2: number, peso = 100, altura = 170) =>
    calcularComposicao({ metodo: 'weltman', sexo, pesoKg: peso, alturaCm: altura, abdome1Cm: a1, abdome2Cm: a2 });

  it('validada: false → indisponível', async () => {
    await comItem([WELTMAN], 'weltman', { validada: false }, () => {
      expect(welt('M', 110, 112)).toEqual({ ok: false, motivo: 'indisponivel' });
    });
  });

  it('usa a média dos dois abdomes; sem densidade; propriedades numa grade plausível', async () => {
    await comItem([WELTMAN], 'weltman', { validada: true }, () => {
      for (const sexo of ['M', 'F'] as const) {
        const a = welt(sexo, 100, 120);
        const b = welt(sexo, 110, 110);
        expect(a, sexo).toEqual(b);
        expect(a, sexo).toMatchObject({ ok: true, densidade: null, versao: 1 });
        for (const abd of [90, 110, 130]) {
          for (const peso of [80, 100, 120]) {
            for (const altura of [155, 170, 185]) {
              const r = welt(sexo, abd, abd, peso, altura);
              if (!r.ok) throw new Error('esperava ok');
              expect(r.percGordura).toBeGreaterThanOrEqual(3);
              expect(r.percGordura).toBeLessThanOrEqual(60);
            }
          }
        }
      }
    });
  });
});

describe('mlg, fracionamento e avisos de população', () => {
  it('mlg = P × (1 − %G/100)', () => {
    expect(mlg(80, 25)).toBe(60);
    perto(mlg(70, 15.08), 59.444);
  });

  it('fracionamento com validada: false → null', () => {
    expect(fracionamento({ pesoKg: 80, alturaCm: 175, percGordura: 20, sexo: 'M', punhoCm: 5.6, femurCm: 9.4 })).toBeNull();
  });

  it('fracionamento ligado: massas somam o peso; sem diâmetro, só a massa gorda', async () => {
    await comItem([FRACIONAMENTO], 'fracionamento', { validada: true }, () => {
      for (const sexo of ['M', 'F'] as const) {
        const r = fracionamento({ pesoKg: 80, alturaCm: 175, percGordura: 20, sexo, punhoCm: 5.6, femurCm: 9.4 })!;
        expect(r.massaGorda).toBe(16);
        for (const m of [r.massaOssea, r.massaResidual, r.massaMuscular]) expect(m).toBeGreaterThan(0);
        perto(r.massaGorda + r.massaOssea! + r.massaResidual! + r.massaMuscular!, 80);
        expect(r.massaOssea!).toBeGreaterThan(5);
        expect(r.massaOssea!).toBeLessThan(20);
      }
      const m = fracionamento({ pesoKg: 80, alturaCm: 175, percGordura: 20, sexo: 'M', punhoCm: 5.6, femurCm: 9.4 })!;
      const f = fracionamento({ pesoKg: 80, alturaCm: 175, percGordura: 20, sexo: 'F', punhoCm: 5.6, femurCm: 9.4 })!;
      expect(m.massaResidual).toBeGreaterThan(f.massaResidual!); // Würch: residual do homem maior
      expect(fracionamento({ pesoKg: 80, alturaCm: 175, percGordura: 20, sexo: 'M', punhoCm: 5.6, femurCm: null })).toEqual({
        massaGorda: 16,
        massaOssea: null,
        massaResidual: null,
        massaMuscular: null,
      });
    });
  });

  it('avisosDePopulacao: idade fora → o texto exato, sem bloquear; dentro → nada', () => {
    const jp7M = PROTOCOLOS.find((p) => p.id === 'jp7')!.populacao.M;
    expect(avisosDePopulacao(jp7M, { idade: 72, imc: 25 })).toEqual(['Fora da população em que a fórmula foi criada (18 a 61 anos).']);
    expect(avisosDePopulacao(jp7M, { idade: 17, imc: null })).toEqual(['Fora da população em que a fórmula foi criada (18 a 61 anos).']);
    expect(avisosDePopulacao(jp7M, { idade: 40, imc: 25 })).toEqual([]);
    // o protocolo continua calculando (o aviso não bloqueia)
    expect(dobras('jp7', 'M', 72, sete(100)).ok).toBe(true);
  });

  it('avisosDePopulacao: Weltman com IMC abaixo de 30; fonte sem revisão por pares', () => {
    expect(avisosDePopulacao(WELTMAN.populacao, { idade: 40, imc: 27 })).toEqual(['Fora da população em que a fórmula foi criada (adultos com obesidade).']);
    expect(avisosDePopulacao(WELTMAN.populacao, { idade: 40, imc: 32 })).toEqual([]);
    expect(avisosDePopulacao(WELTMAN.populacao, { idade: 40, imc: null })).toEqual([]);
    expect(avisosDePopulacao({ texto: '18 a 30 anos', idadeMin: 18, idadeMax: 30, fonteNaoRevisada: 'dissertação de mestrado' }, { idade: 25, imc: null })).toEqual([
      'Fonte: dissertação de mestrado, sem revisão por pares.',
    ]);
    const guedes = PROTOCOLOS.find((p) => p.id === 'guedes3')!;
    const petroski = PROTOCOLOS.find((p) => p.id === 'petroski4')!;
    for (const p of [guedes, petroski]) for (const s of ['M', 'F'] as const) expect(p.populacao[s].fonteNaoRevisada, `${p.id}/${s}`).toBeTruthy();
  });
});

describe('textos novos de MSG_ANTROPO (§6.2)', () => {
  it('iguais à spec', () => {
    expect(MSG_ANTROPO.metodoUnico).toBe('Use um método por avaliação. Os resultados de métodos diferentes não se comparam.');
    expect(MSG_ANTROPO.trocaDeMetodo('Dobras cutâneas')).toBe('Ao salvar, os dados de Dobras cutâneas desta avaliação serão descartados.');
    expect(MSG_ANTROPO.metodoLegenda).toBe('Método');
    expect(MSG_ANTROPO.metodos).toEqual({ nenhum: 'Nenhum', dobras: 'Dobras cutâneas', bioimpedancia: 'Bioimpedância', weltman: 'Weltman (circunferências)' });
    expect(MSG_ANTROPO.usadaNoProtocolo).toBe('usada neste protocolo');
    expect(MSG_ANTROPO.conversao).toBe('Densidade convertida em % de gordura pela equação de Siri (1961).');
    expect(MSG_ANTROPO.foraDaPopulacao('18 a 61 anos')).toBe('Fora da população em que a fórmula foi criada (18 a 61 anos).');
    expect(MSG_ANTROPO.fonteNaoRevisada('tese de doutorado')).toBe('Fonte: tese de doutorado, sem revisão por pares.');
    expect(MSG_ANTROPO.protocoloIndisponivel).toBe('Protocolo indisponível.');
    expect(MSG_ANTROPO.gestanteSemDobras).toBe(
      'Na gestação, o sistema não calcula o % de gordura por dobras nem pelo Weltman: os protocolos não foram criados com gestantes.',
    );
    expect(MSG_ANTROPO.biaGestante).toBe('Confira no manual do equipamento se ele pode ser usado na gestação.');
    expect(MSG_ANTROPO.weltmanAbdome1).toBe('Abdome 1 (entre o apêndice xifoide e a cicatriz umbilical)');
    expect(MSG_ANTROPO.weltmanAbdome2).toBe('Abdome 2 (na altura da cicatriz umbilical)');
    expect(MSG_ANTROPO.weltmanAjuda).toBe('O protocolo usa a média das duas medidas. Ele foi criado com adultos com obesidade.');
    expect(MSG_ANTROPO.weltmanFaixa).toBe('Circunferência deve estar entre 30 e 250 cm');
    expect([MSG_ANTROPO.massaGorda, MSG_ANTROPO.massaOssea, MSG_ANTROPO.massaResidual, MSG_ANTROPO.massaMuscular]).toEqual([
      'Massa gorda',
      'Massa óssea',
      'Massa residual',
      'Massa muscular',
    ]);
    expect(MSG_ANTROPO.fonteMassaOssea).toBe('Von Döbeln, modificada por Rocha (1975)');
    expect(MSG_ANTROPO.fonteMassaResidual).toBe('Würch (1974)');
    expect(MSG_ANTROPO.faltamDiametros).toBe('Para calcular as massas óssea, residual e muscular, informe os diâmetros do punho e do fêmur.');
    expect(FRACIONAMENTO.fontes).toEqual(['Von Döbeln, modificada por Rocha (1975)', 'Würch (1974)']);
  });

  it('os textos de hoje continuam iguais (sem ponto final)', () => {
    expect(MSG_ANTROPO.dobra).toBe('Dobra deve estar entre 1 e 100 mm');
    expect(MSG_ANTROPO.dobrasFaltando(3)).toBe('Preencha as 3 dobras para calcular o % de gordura');
  });
});
