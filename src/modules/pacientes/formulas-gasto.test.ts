import { describe, expect, it } from 'vitest';
import { comItem } from '../../../test/formulas';
import { MSG_ANTROPO } from './antropometria-constantes';
import { trimestreDaIdadeGestacional } from './ferramentas-avaliacao';
import {
  ACRESCIMO_GESTACAO_EER_2005,
  ATIVIDADES,
  avisosDaFormula,
  calcularGasto,
  energiaParaObjetivo,
  FAIXAS_DA_FORMULA,
  FATORES_INJURIA,
  FORMULAS,
  kcal,
  motivoNaoSeAplica,
  NIVEIS_ATIVIDADE,
  nomeDaFormula,
  parcelaAtividades,
  REGRA_DE_BOLSO,
  regraDeBolso,
  TETO_FATOR_COM_ATIVIDADES,
  tmb,
  type DadosGasto,
  type DefFormula,
  type FormulaId,
} from './formulas-gasto';
import { MSG_GASTO } from './gasto-constantes';

const perto = (v: number, esperado: number) => expect(Math.abs(v - esperado), `${v} ≠ ${esperado}`).toBeLessThanOrEqual(0.01);

const def = (id: FormulaId): DefFormula => FORMULAS.find((f) => f.id === id)!;

const MULHER: DadosGasto = { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, mlgKg: null, nivel: null, fase: 'adulto', idadeGestacionalDias: null, imc: 22.04 };
const HOMEM: DadosGasto = { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, mlgKg: null, nivel: null, fase: 'adulto', idadeGestacionalDias: null, imc: 22.86 };
const SEM_EXTRAS = { fator: 1, atividadesKcal: 0, injuria: null };

const TODAS: readonly FormulaId[] = [
  'harris_benedict',
  'mifflin',
  'fao_oms',
  'fao_oms_2001',
  'schofield',
  'henry_rees',
  'katch_mcardle',
  'tinsley_mlg',
  'tinsley_peso',
  'eer_2005',
  'eer_2023',
];

/** Liga as fórmulas `ids` (comItem aninhado) e roda `fn`; restaura tudo no fim. */
async function ligadas(ids: readonly FormulaId[], fn: () => void): Promise<void> {
  const [id, ...resto] = ids;
  if (id === undefined) return fn();
  await comItem(FORMULAS, id, { validada: true }, () => ligadas(resto, fn));
}

function get(r: ReturnType<typeof calcularGasto>): number {
  if (!r.ok) throw new Error(`não calculou: ${r.motivo}`);
  return r.get;
}

describe('FORMULAS (US-343, AF-D22, AF-D34)', () => {
  it('as 11 fórmulas, na ordem da §6.2, com nome e ano (nomeDaFormula é a fonte única)', () => {
    expect(FORMULAS.map((f) => f.id)).toEqual(TODAS);
    expect(TODAS.map(nomeDaFormula)).toEqual([
      'Harris e Benedict (1919)',
      'Mifflin-St Jeor (1990)',
      'FAO/OMS (1985)',
      'FAO/OMS/UNU (2001)',
      'Schofield, peso e altura (1985)',
      'Henry e Rees (1991)',
      'Katch-McArdle (1996)',
      'Tinsley, com massa livre de gordura (2019)',
      'Tinsley, com peso (2019)',
      'EER/IOM (2005)',
      'EER/NASEM (2023)',
    ]);
  });

  it('nomeDaFormula: id desconhecido lança, sem o valor na mensagem (regra 3)', () => {
    expect(() => nomeDaFormula('zzz_segredo')).toThrow();
    try {
      nomeDaFormula('zzz_segredo');
    } catch (e) {
      expect(String((e as Error).message)).not.toContain('zzz_segredo');
    }
  });

  it('as três do Apêndice A nasceram validadas; em 13/12/2026 a P-08 ligou 6 das 8 novas, e o Schofield com peso e altura e Henry e Rees seguem desligados (aguardam conferência)', () => {
    expect(FORMULAS.filter((f) => f.validada).map((f) => f.id)).toEqual(['harris_benedict', 'mifflin', 'fao_oms', 'fao_oms_2001', 'katch_mcardle', 'tinsley_mlg', 'tinsley_peso', 'eer_2005', 'eer_2023']);
    expect(FORMULAS.filter((f) => !f.validada).map((f) => f.id)).toEqual(['schofield', 'henry_rees']);
    for (const f of FORMULAS) expect(f.versao, f.id).toBe(1);
  });

  it('referências curtas das quase duplicadas e de Henry e Rees e Tinsley (§6.2, R-344)', () => {
    expect(def('fao_oms').referencia).toBe('Equações de Schofield, só peso, coeficientes arredondados');
    expect(def('fao_oms_2001').referencia).toBe('Equações de Schofield, só peso, coeficientes do relatório de 2004');
    expect(def('schofield').referencia).toBe('Equações com peso e altura');
    expect(def('henry_rees').referencia).toBe('Populações de regiões tropicais');
    expect(def('tinsley_mlg').referencia).toBe('Criada com atletas de físico (27 pessoas).');
    expect(def('tinsley_peso').referencia).toBe('Criada com atletas de físico (27 pessoas).');
    for (const f of FORMULAS) expect(f.referencia.trim(), f.id).not.toBe('');
  });

  it('abas (AF-D25, AF-D53): Tinsley só na Atleta, Katch-McArdle nas duas, o resto na Adulto', () => {
    expect(FORMULAS.filter((f) => f.aba === 'atleta').map((f) => f.id)).toEqual(['tinsley_mlg', 'tinsley_peso']);
    expect(FORMULAS.filter((f) => f.aba === 'ambas').map((f) => f.id)).toEqual(['katch_mcardle']);
  });

  it('o que muda o coeficiente (guarda do portão, T9-1): faixas etárias por fórmula e os 4 níveis do EER', () => {
    expect(FAIXAS_DA_FORMULA).toEqual({
      fao_oms: ['18-29', '30-59', '60+'],
      fao_oms_2001: ['18-29', '30-59', '60+'],
      schofield: ['18-29', '30-59', '60+'],
      henry_rees: ['18-29', '30-59'],
    });
    expect(NIVEIS_ATIVIDADE).toEqual(['sedentario', 'pouco_ativo', 'ativo', 'muito_ativo']);
  });

  it('EER dá o GET direto; as outras pedem a TMB', () => {
    expect(FORMULAS.filter((f) => f.daGetDireto).map((f) => f.id)).toEqual(['eer_2005', 'eer_2023']);
    expect(def('eer_2005').entradas).toContain('nivel');
    expect(def('eer_2005').entradas).toContain('ig');
    expect(def('eer_2023').entradas).not.toContain('ig');
    expect(def('katch_mcardle').entradas).toEqual(['mlg']);
    expect(def('tinsley_mlg').entradas).toEqual(['mlg']);
  });
});

describe('as três de hoje pelo caminho novo (Apêndice A; mesmos números de formulas.test.ts)', () => {
  it('Harris e Benedict: mulher 60/165/35 → 1370,47; homem 70/175/30 → 1701,85', () => {
    perto(get(calcularGasto('harris_benedict', MULHER, SEM_EXTRAS)), 1370.47);
    perto(get(calcularGasto('harris_benedict', HOMEM, SEM_EXTRAS)), 1701.85);
  });

  it('Mifflin-St Jeor: homem 1648,75; mulher 1295,25 e GET × 1,55 = 2008 (TMB sem arredondar)', () => {
    perto(get(calcularGasto('mifflin', HOMEM, SEM_EXTRAS)), 1648.75);
    const r = calcularGasto('mifflin', MULHER, { fator: 1.55, atividadesKcal: 0, injuria: null });
    expect(r).toMatchObject({ ok: true, acrescimoGestacao: null });
    if (!r.ok) throw new Error();
    perto(r.tmb!, 1295.25);
    expect(kcal(r.get)).toBe(2008);
  });

  it('FAO/OMS (1985): mulher 60 kg, 35 anos → 1351,0', () => {
    perto(get(calcularGasto('fao_oms', MULHER, SEM_EXTRAS)), 1351);
  });

  it('o GET sem injúria e sem atividades é o de hoje (gastoTotal), também no meio exato (RN-14)', () => {
    const d: DadosGasto = { ...HOMEM, pesoKg: 45, alturaCm: 150, idade: 18 };
    expect(get(calcularGasto('mifflin', d, { fator: 1.4, atividadesKcal: 0, injuria: null }))).toBe(1823.5);
    expect(kcal(get(calcularGasto('mifflin', d, { fator: 1.4, atividadesKcal: 0, injuria: null })))).toBe(1824);
  });

  it('tmb() de hoje continua igual ao caminho novo nas três', () => {
    for (const id of ['harris_benedict', 'mifflin', 'fao_oms'] as const) {
      const r = calcularGasto(id, MULHER, SEM_EXTRAS);
      expect(r.ok && r.tmb).toBe(tmb(id, MULHER));
    }
  });
});

describe('calcularGasto (RN-356, RN-358, RN-361, RN-362)', () => {
  it('validada: false → "Fórmula indisponível."', () => {
    for (const f of FORMULAS.filter((x) => !x.validada)) {
      expect(calcularGasto(f.id, { ...HOMEM, mlgKg: 60, nivel: 'ativo' }, SEM_EXTRAS), f.id).toEqual({ ok: false, motivo: 'Fórmula indisponível.' });
    }
  });

  it('id desconhecido lança', () => {
    expect(() => calcularGasto('zzz' as FormulaId, HOMEM, SEM_EXTRAS)).toThrow();
  });

  it('GET = TMB × fator de atividade × fator de injúria + atividades (injúria 1,15 e uma atividade)', () => {
    const parcela = parcelaAtividades(70, [{ met: 5, minutosDia: 60, diasSemana: 3 }]);
    const r = calcularGasto('mifflin', MULHER, { fator: 1.55, atividadesKcal: parcela, injuria: 1.15 });
    if (!r.ok) throw new Error(r.motivo);
    // 1295,25 × 1,55 × 1,15 + 120 = 2428,783125
    perto(r.get, 2428.783125);
    expect(kcal(r.get)).toBe(2429);
    expect(r.tmb).toBe(1295.25);
  });

  it('sem fator de atividade (fórmula com TMB) → não calcula', () => {
    expect(calcularGasto('mifflin', MULHER, { fator: null, atividadesKcal: 0, injuria: null })).toEqual({ ok: false, motivo: MSG_GASTO.fator });
  });

  it('entrada não finita lança (nunca cai numa faixa por engano)', () => {
    expect(() => calcularGasto('mifflin', { ...MULHER, pesoKg: Number.NaN }, SEM_EXTRAS)).toThrow(RangeError);
    expect(() => calcularGasto('mifflin', MULHER, { fator: 1.2, atividadesKcal: Number.NaN, injuria: null })).toThrow(RangeError);
  });

  it('EER: tmb nula, GET direto; fator, atividades e injúria não entram', async () => {
    await ligadas(['eer_2005', 'eer_2023'], () => {
      for (const id of ['eer_2005', 'eer_2023'] as const) {
        const a = calcularGasto(id, { ...HOMEM, nivel: 'ativo' }, { fator: null, atividadesKcal: 0, injuria: null });
        const b = calcularGasto(id, { ...HOMEM, nivel: 'ativo' }, { fator: 1.8, atividadesKcal: 300, injuria: 1.5 });
        expect(a, id).toMatchObject({ ok: true, tmb: null, acrescimoGestacao: null });
        expect(b, id).toEqual(a);
      }
    });
  });

  it('EER sem nível de atividade → "Escolha o nível de atividade."', async () => {
    await ligadas(['eer_2005'], () => {
      expect(calcularGasto('eer_2005', HOMEM, SEM_EXTRAS)).toEqual({ ok: false, motivo: 'Escolha o nível de atividade.' });
    });
  });

  it('EER/IOM (2005), coeficientes da referência (a conferir na P-08): homem e mulher, os quatro níveis', async () => {
    await ligadas(['eer_2005'], () => {
      // homem: 662 − 9,53·I + PA × (15,91·P + 539,6·A[m]); PA 1,00 / 1,11 / 1,25 / 1,48
      const h = (pa: number) => 662 - 9.53 * 30 + pa * (15.91 * 70 + 539.6 * 1.75);
      // mulher: 354 − 6,91·I + PA × (9,36·P + 726·A[m]); PA 1,00 / 1,12 / 1,27 / 1,45
      const m = (pa: number) => 354 - 6.91 * 35 + pa * (9.36 * 60 + 726 * 1.65);
      const niveis = ['sedentario', 'pouco_ativo', 'ativo', 'muito_ativo'] as const;
      niveis.forEach((nivel, i) => {
        perto(get(calcularGasto('eer_2005', { ...HOMEM, nivel }, SEM_EXTRAS)), h([1, 1.11, 1.25, 1.48][i]));
        perto(get(calcularGasto('eer_2005', { ...MULHER, nivel }, SEM_EXTRAS)), m([1, 1.12, 1.27, 1.45][i]));
      });
      perto(get(calcularGasto('eer_2005', { ...HOMEM, nivel: 'sedentario' }, SEM_EXTRAS)), 2434.1);
    });
  });

  it('EER/NASEM (2023), as 8 equações (sexo × nível), com os coeficientes usados (a conferir na P-08)', async () => {
    await ligadas(['eer_2023'], () => {
      // [c, i, a, p] de c + i·I + a·A[cm] + p·P. M.ativo tem divergência a resolver na P-08 (6,52/15,91 × 4,68/20,69).
      const coef = {
        M: { sedentario: [753.07, -10.83, 6.5, 14.1], pouco_ativo: [581.47, -10.83, 8.3, 14.94], ativo: [1004.82, -10.83, 6.52, 15.91], muito_ativo: [-517.88, -10.83, 15.61, 19.11] },
        F: { sedentario: [584.9, -7.01, 5.72, 11.71], pouco_ativo: [575.77, -7.01, 6.6, 12.14], ativo: [710.25, -7.01, 6.54, 12.34], muito_ativo: [511.83, -7.01, 9.07, 12.56] },
      } as const;
      for (const [sexo, base] of [
        ['M', HOMEM],
        ['F', MULHER],
      ] as const) {
        for (const nivel of ['sedentario', 'pouco_ativo', 'ativo', 'muito_ativo'] as const) {
          const [c, i, a, p] = coef[sexo][nivel];
          perto(get(calcularGasto('eer_2023', { ...base, nivel }, SEM_EXTRAS)), c + i * base.idade + a * base.alturaCm + p * base.pesoKg);
        }
      }
      perto(get(calcularGasto('eer_2023', { ...HOMEM, nivel: 'sedentario' }, SEM_EXTRAS)), 2552.67);
    });
  });

  it('gestante: só o EER/IOM (2005), com o acréscimo do trimestre pela idade gestacional', async () => {
    expect(ACRESCIMO_GESTACAO_EER_2005).toEqual({ 1: 0, 2: 340, 3: 452 });
    await ligadas(['eer_2005'], () => {
      const base = { ...MULHER, nivel: 'pouco_ativo' as const };
      const naoGestante = get(calcularGasto('eer_2005', base, SEM_EXTRAS));
      for (const [dias, tri] of [
        [90, 1],
        [140, 2],
        [200, 3],
      ] as const) {
        expect(trimestreDaIdadeGestacional(dias)).toBe(tri);
        const r = calcularGasto('eer_2005', { ...base, fase: 'gestante', idadeGestacionalDias: dias }, SEM_EXTRAS);
        expect(r, `${dias} dias`).toMatchObject({ ok: true, tmb: null, acrescimoGestacao: ACRESCIMO_GESTACAO_EER_2005[tri] });
        perto(get(r), naoGestante + ACRESCIMO_GESTACAO_EER_2005[tri]);
      }
      // 20 semanas (US-343, "Acréscimo do 2º trimestre: 340 kcal")
      expect(calcularGasto('eer_2005', { ...base, fase: 'gestante', idadeGestacionalDias: 140 }, SEM_EXTRAS)).toMatchObject({ acrescimoGestacao: 340 });
      expect(() => calcularGasto('eer_2005', { ...base, fase: 'gestante', idadeGestacionalDias: null }, SEM_EXTRAS)).toThrow(RangeError);
    });
  });

  it('as novas com TMB, com os coeficientes da referência (a conferir na P-08)', async () => {
    const kcalPorMj = 1000 / 4.184;
    await ligadas(['fao_oms_2001', 'schofield', 'henry_rees', 'katch_mcardle', 'tinsley_mlg', 'tinsley_peso'], () => {
      const t = (id: FormulaId, d: DadosGasto) => {
        const r = calcularGasto(id, d, SEM_EXTRAS);
        if (!r.ok) throw new Error(r.motivo);
        return r.tmb!;
      };
      // FAO/OMS/UNU (2001), relatório de 2004 (FNTRS 1), Schofield só peso
      perto(t('fao_oms_2001', { ...HOMEM, idade: 25 }), 15.057 * 70 + 692.2);
      perto(t('fao_oms_2001', HOMEM), 11.472 * 70 + 873.1);
      perto(t('fao_oms_2001', { ...HOMEM, idade: 60 }), 11.711 * 70 + 587.7);
      perto(t('fao_oms_2001', { ...MULHER, idade: 29 }), 14.818 * 60 + 486.6);
      perto(t('fao_oms_2001', MULHER), 8.126 * 60 + 845.6);
      perto(t('fao_oms_2001', { ...MULHER, idade: 70 }), 9.082 * 60 + 658.5);
      // Schofield (1985), peso e altura, em MJ/dia (A em metros)
      perto(t('schofield', { ...HOMEM, idade: 25 }), (0.063 * 70 - 0.042 * 1.75 + 2.953) * kcalPorMj);
      perto(t('schofield', HOMEM), (0.048 * 70 - 0.011 * 1.75 + 3.67) * kcalPorMj);
      perto(t('schofield', { ...HOMEM, idade: 65 }), (0.038 * 70 + 4.068 * 1.75 - 3.491) * kcalPorMj);
      perto(t('schofield', { ...MULHER, idade: 25 }), (0.057 * 60 + 1.184 * 1.65 + 0.411) * kcalPorMj);
      perto(t('schofield', MULHER), (0.034 * 60 + 0.006 * 1.65 + 3.53) * kcalPorMj);
      perto(t('schofield', { ...MULHER, idade: 65 }), (0.033 * 60 + 1.917 * 1.65 + 0.074) * kcalPorMj);
      // Henry e Rees (1991), em MJ/dia, 18 a 59 anos
      perto(t('henry_rees', { ...HOMEM, idade: 25 }), (0.056 * 70 + 2.8) * kcalPorMj);
      perto(t('henry_rees', HOMEM), (0.046 * 70 + 3.16) * kcalPorMj);
      perto(t('henry_rees', { ...MULHER, idade: 25 }), (0.048 * 60 + 2.562) * kcalPorMj);
      perto(t('henry_rees', MULHER), (0.048 * 60 + 2.448) * kcalPorMj);
      // Katch-McArdle (1996): 370 + 21,6 × MLG
      perto(t('katch_mcardle', { ...HOMEM, mlgKg: 58.4 }), 370 + 21.6 * 58.4);
      // Tinsley et al. (2019): 25,9 × MLG + 284; 24,8 × P + 10
      perto(t('tinsley_mlg', { ...HOMEM, mlgKg: 58.4 }), 25.9 * 58.4 + 284);
      perto(t('tinsley_peso', HOMEM), 24.8 * 70 + 10);
    });
  });
});

describe('motivoNaoSeAplica (RN-357: aba → gestação → idade → MLG → cadastro)', () => {
  it('Katch-McArdle sem MLG', () => {
    expect(motivoNaoSeAplica(def('katch_mcardle'), HOMEM, 'adulto')).toBe('Precisa de uma avaliação com composição corporal.');
    expect(motivoNaoSeAplica(def('katch_mcardle'), { ...HOMEM, mlgKg: 58.4 }, 'adulto')).toBeNull();
    expect(motivoNaoSeAplica(def('tinsley_mlg'), HOMEM, 'atleta')).toBe('Precisa de uma avaliação com composição corporal.');
  });

  it('EER aos 18 anos', () => {
    for (const id of ['eer_2005', 'eer_2023'] as const) {
      expect(motivoNaoSeAplica(def(id), { ...HOMEM, idade: 18, nivel: 'ativo' }, 'adulto')).toBe('Precisa de 19 anos ou mais.');
      expect(motivoNaoSeAplica(def(id), { ...HOMEM, idade: 19, nivel: 'ativo' }, 'adulto')).toBeNull();
    }
  });

  it('gestante em Mifflin (e no EER 2023); o EER 2005 se aplica', () => {
    const gestante: DadosGasto = { ...MULHER, fase: 'gestante', idadeGestacionalDias: 140 };
    expect(motivoNaoSeAplica(def('mifflin'), gestante, 'adulto')).toBe('Na gestação, o sistema não calcula esta fórmula.');
    expect(motivoNaoSeAplica(def('eer_2023'), gestante, 'adulto')).toBe('Na gestação, o sistema não calcula esta fórmula.');
    expect(motivoNaoSeAplica(def('eer_2005'), gestante, 'adulto')).toBeNull();
  });

  it('Tinsley na aba Adulto', () => {
    expect(motivoNaoSeAplica(def('tinsley_peso'), HOMEM, 'adulto')).toBe('Só na aba Atleta.');
    expect(motivoNaoSeAplica(def('tinsley_peso'), HOMEM, 'atleta')).toBeNull();
    expect(motivoNaoSeAplica(def('katch_mcardle'), { ...HOMEM, mlgKg: 60 }, 'atleta')).toBeNull();
  });

  it('Henry e Rees desligada: "Fórmula indisponível." antes de olhar os dados (aguarda conferência)', () => {
    expect(calcularGasto('henry_rees', HOMEM, SEM_EXTRAS)).toEqual({ ok: false, motivo: MSG_GASTO.formulaIndisponivel });
    expect(calcularGasto('henry_rees', { ...HOMEM, idade: 64 }, SEM_EXTRAS)).toEqual({ ok: false, motivo: MSG_GASTO.formulaIndisponivel });
  });

  it('Henry e Rees (ligada só no teste) aos 64 anos: sem equação para a faixa (o código não calcula a partir de 60)', async () => {
    await ligadas(['henry_rees'], () => {
      expect(motivoNaoSeAplica(def('henry_rees'), { ...HOMEM, idade: 64 }, 'adulto')).toBe('Sem equação para esta faixa etária.');
      expect(motivoNaoSeAplica(def('henry_rees'), { ...HOMEM, idade: 59 }, 'adulto')).toBeNull();
    });
  });

  it('a ordem: aba antes de gestação, gestação antes de idade, idade antes de MLG, MLG antes de cadastro', () => {
    const gestante18: DadosGasto = { ...MULHER, idade: 18, fase: 'gestante', idadeGestacionalDias: 140 };
    expect(motivoNaoSeAplica(def('tinsley_mlg'), gestante18, 'adulto')).toBe('Só na aba Atleta.');
    expect(motivoNaoSeAplica(def('tinsley_mlg'), gestante18, 'atleta')).toBe('Na gestação, o sistema não calcula esta fórmula.');
    expect(motivoNaoSeAplica(def('eer_2005'), gestante18, 'adulto')).toBe('Precisa de 19 anos ou mais.');
    expect(motivoNaoSeAplica(def('katch_mcardle'), { ...HOMEM, idade: Number.NaN }, 'adulto')).toBe('Precisa de uma avaliação com composição corporal.');
    expect(motivoNaoSeAplica(def('katch_mcardle'), { ...HOMEM, idade: Number.NaN, mlgKg: 60 }, 'adulto')).toBe(MSG_GASTO.cadastroIncompleto);
    expect(motivoNaoSeAplica(def('mifflin'), { ...HOMEM, idade: 17 }, 'adulto')).toBe(MSG_GASTO.menor);
  });

  it('calcularGasto aplica as mesmas regras (sem a aba, que é só apresentação)', async () => {
    expect(calcularGasto('mifflin', { ...MULHER, fase: 'gestante', idadeGestacionalDias: 140 }, SEM_EXTRAS)).toEqual({ ok: false, motivo: 'Na gestação, o sistema não calcula esta fórmula.' });
    expect(calcularGasto('fao_oms', { ...MULHER, idade: 17 }, SEM_EXTRAS)).toEqual({ ok: false, motivo: MSG_GASTO.menor });
    await ligadas(['katch_mcardle', 'tinsley_peso', 'eer_2005'], () => {
      expect(calcularGasto('katch_mcardle', HOMEM, SEM_EXTRAS)).toEqual({ ok: false, motivo: 'Precisa de uma avaliação com composição corporal.' });
      expect(calcularGasto('tinsley_peso', HOMEM, SEM_EXTRAS).ok).toBe(true);
      expect(calcularGasto('eer_2005', { ...HOMEM, idade: 18, nivel: 'ativo' }, SEM_EXTRAS)).toEqual({ ok: false, motivo: 'Precisa de 19 anos ou mais.' });
    });
  });
});

describe('o domínio de cada fórmula ligada em 13/12/2026 (RN-357, RN-358, RN-362): o código recusa fora dele', () => {
  const LIGADAS: readonly FormulaId[] = ['fao_oms_2001', 'katch_mcardle', 'tinsley_mlg', 'tinsley_peso', 'eer_2005', 'eer_2023'];
  const recusa = (id: FormulaId, d: Partial<DadosGasto>) => {
    const r = calcularGasto(id, { ...HOMEM, mlgKg: 60, nivel: 'ativo', ...d }, SEM_EXTRAS);
    return r.ok ? null : r.motivo;
  };

  it('estão ligadas e calculam dentro do domínio, com e sem MLG', () => {
    for (const id of LIGADAS) expect(def(id).validada, id).toBe(true);
    for (const id of LIGADAS) expect(recusa(id, {}), id).toBeNull();
    expect(recusa('katch_mcardle', { mlgKg: null })).toBe(MSG_GASTO.precisaComposicao);
    expect(recusa('tinsley_mlg', { mlgKg: null })).toBe(MSG_GASTO.precisaComposicao);
  });

  it('menores de 18 anos: nenhuma calcula (RN-17); EER só a partir de 19', () => {
    for (const id of LIGADAS) expect(recusa(id, { idade: 17 }), id).not.toBeNull();
    expect(recusa('fao_oms_2001', { idade: 17 })).toBe(MSG_GASTO.menor);
    expect(recusa('fao_oms_2001', { idade: 18 })).toBeNull();
    expect(recusa('eer_2005', { idade: 18 })).toBe(MSG_GASTO.precisa19Anos);
    expect(recusa('eer_2023', { idade: 18 })).toBe(MSG_GASTO.precisa19Anos);
    expect(recusa('eer_2023', { idade: 19 })).toBeNull();
  });

  it('Henry e Rees: desligada recusa; ligada só no teste, calcula até 59 e recusa a partir de 60', async () => {
    expect(recusa('henry_rees', {})).toBe(MSG_GASTO.formulaIndisponivel);
    await ligadas(['henry_rees'], () => {
      expect(recusa('henry_rees', { idade: 17 })).not.toBeNull();
      expect(recusa('henry_rees', { idade: 59 })).toBeNull();
      expect(recusa('henry_rees', { idade: 60 })).toBe(MSG_GASTO.semEquacaoParaIdade);
    });
  });

  it('gestante: só o EER/IOM (2005) calcula; as demais e o EER/NASEM (2023) recusam', () => {
    const g: Partial<DadosGasto> = { sexo: 'F', fase: 'gestante', idadeGestacionalDias: 140 };
    for (const id of LIGADAS) expect(recusa(id, g), id).toBe(id === 'eer_2005' ? null : MSG_GASTO.gestacaoNaoCalcula);
  });

  it('EER sem nível não calcula; não existe no EER fator, atividades nem injúria na conta (tmb nula)', () => {
    for (const id of ['eer_2005', 'eer_2023'] as const) {
      expect(recusa(id, { nivel: null }), id).toBe(MSG_GASTO.escolhaNivel);
      const r = calcularGasto(id, { ...HOMEM, nivel: 'ativo' }, { fator: 1.9, atividadesKcal: 500, injuria: 1.5 });
      expect(r.ok && r.tmb).toBeNull();
    }
  });
});

describe('avisos de população (RN-356, RN-358): nunca bloqueiam', () => {
  it('Mifflin-St Jeor aos 80 anos', () => {
    expect(avisosDaFormula(def('mifflin'), { ...HOMEM, idade: 80 })).toEqual(['Fora da população em que a fórmula foi criada (19 a 78 anos).']);
    expect(avisosDaFormula(def('mifflin'), HOMEM)).toEqual([]);
  });

  it('EER com IMC de 25 ou mais', () => {
    expect(avisosDaFormula(def('eer_2005'), { ...HOMEM, imc: 31 })).toEqual(['IMC de 25 ou mais: o app calcula o EER com a mesma equação das demais faixas.']);
    expect(avisosDaFormula(def('eer_2023'), { ...HOMEM, imc: 25 })).toEqual(['IMC de 25 ou mais: o app calcula o EER com a mesma equação das demais faixas.']);
    expect(avisosDaFormula(def('eer_2005'), { ...HOMEM, imc: 24.9 })).toEqual([]);
    expect(avisosDaFormula(def('eer_2005'), { ...HOMEM, imc: null })).toEqual([]);
    expect(avisosDaFormula(def('mifflin'), { ...HOMEM, imc: 31 })).toEqual([]);
  });
});

describe('atividades (RN-360, AF-D26)', () => {
  it('parcela = Σ (MET − 1) × kg × (min/60) × dias/7: MET 5, 70 kg, 60 min, 3 dias → 120 kcal', () => {
    expect(parcelaAtividades(70, [{ met: 5, minutosDia: 60, diasSemana: 3 }])).toBe(120);
    expect(parcelaAtividades(70, [])).toBe(0);
    perto(
      parcelaAtividades(70, [
        { met: 5, minutosDia: 60, diasSemana: 3 },
        { met: 3.5, minutosDia: 30, diasSemana: 7 },
      ]),
      120 + 2.5 * 70 * 0.5,
    );
  });

  it('entrada não finita lança', () => {
    expect(() => parcelaAtividades(Number.NaN, [{ met: 5, minutosDia: 60, diasSemana: 3 }])).toThrow(RangeError);
    expect(() => parcelaAtividades(70, [{ met: 5, minutosDia: Number.NaN, diasSemana: 3 }])).toThrow(RangeError);
  });

  it('lista fechada com MET, ids únicos, todas conferidas no Compêndio (13/12/2026); teto 1,40, decisão clínica também ligada', () => {
    expect(ATIVIDADES.length).toBeGreaterThan(0);
    expect(new Set(ATIVIDADES.map((a) => a.id)).size).toBe(ATIVIDADES.length);
    for (const a of ATIVIDADES) {
      expect(a.validada, a.id).toBe(true);
      expect(a.met, a.id).toBeGreaterThan(1);
      expect(a.rotulo.trim(), a.id).not.toBe('');
    }
    expect(ATIVIDADES.some((a) => a.rotulo === 'Musculação')).toBe(true);
    expect(TETO_FATOR_COM_ATIVIDADES).toMatchObject({ valor: 1.4, validada: true });
  });
});

describe('fator de injúria (RN-361, AF-D27)', () => {
  it('lista com motivo, faixa e fonte; todos desligados (faixas de Long não confirmadas, 13/12/2026); faixa dentro do CHECK do banco (1,00 a 2,50)', () => {
    expect(FATORES_INJURIA.length).toBeGreaterThan(0);
    expect(new Set(FATORES_INJURIA.map((f) => f.codigo)).size).toBe(FATORES_INJURIA.length);
    for (const f of FATORES_INJURIA) {
      expect(f.validada, f.codigo).toBe(false);
      expect(f.min, f.codigo).toBeGreaterThanOrEqual(1);
      expect(f.max, f.codigo).toBeLessThanOrEqual(2.5);
      expect(f.min, f.codigo).toBeLessThanOrEqual(f.max);
      expect(f.fonte, f.codigo).toMatch(/Long et al\., 1979/);
    }
    const cirurgia = FATORES_INJURIA.find((f) => f.rotulo === 'Cirurgia eletiva');
    expect(cirurgia).toBeDefined();
    expect(cirurgia!.min <= 1.15 && 1.15 <= cirurgia!.max).toBe(true);
  });
});

describe('energia para o objetivo (RN-363, AF-D28): estimativa', () => {
  it('2.300 kcal, 76 → 70 kg em 90 dias → 1.786,67 (exibido 1787)', () => {
    const e = energiaParaObjetivo({ getKcal: 2300, pesoAtualKg: 76, pesoDesejadoKg: 70, prazoDias: 90 });
    perto(e, 1786.67);
    expect(kcal(e)).toBe(1787);
  });

  it('superávit quando o peso desejado é maior; igual ao GET quando é o mesmo', () => {
    perto(energiaParaObjetivo({ getKcal: 2000, pesoAtualKg: 60, pesoDesejadoKg: 62, prazoDias: 140 }), 2110);
    expect(energiaParaObjetivo({ getKcal: 2000, pesoAtualKg: 60, pesoDesejadoKg: 60, prazoDias: 30 })).toBe(2000);
  });

  it('prazo zero ou entrada não finita lança', () => {
    expect(() => energiaParaObjetivo({ getKcal: 2000, pesoAtualKg: 60, pesoDesejadoKg: 58, prazoDias: 0 })).toThrow(RangeError);
    expect(() => energiaParaObjetivo({ getKcal: Number.NaN, pesoAtualKg: 60, pesoDesejadoKg: 58, prazoDias: 30 })).toThrow(RangeError);
  });
});

describe('regra de bolso (RN-365, AF-D30)', () => {
  it('validada: false → null (a seção não aparece)', () => {
    expect(REGRA_DE_BOLSO.validada).toBe(false);
    expect(regraDeBolso(70)).toBeNull();
  });

  it('ligada, as faixas em kcal por kg do peso atual, com o total do dia em kcal inteiros', async () => {
    await comItem([REGRA_DE_BOLSO], 'regra_de_bolso', { validada: true }, () => {
      const r = regraDeBolso(70)!;
      expect(r).toHaveLength(REGRA_DE_BOLSO.faixas.length);
      REGRA_DE_BOLSO.faixas.forEach((f, i) => {
        expect(r[i]!.rotulo).toBe(f.rotulo);
        expect(r[i]!.texto).toBe(`${f.rotulo}: de ${f.deKcalKg} a ${f.ateKcalKg} kcal por kg (${kcal(f.deKcalKg * 70)} a ${kcal(f.ateKcalKg * 70)} kcal/dia)`);
      });
    });
  });
});

describe('os textos dos motivos vêm de MSG_GASTO e de MSG_ANTROPO (fonte única)', () => {
  it('cadastro incompleto é o texto de hoje', () => {
    expect(MSG_GASTO.cadastroIncompleto).toBe('Complete a data de nascimento e o sexo do paciente no cadastro.');
    expect(MSG_ANTROPO.foraDaPopulacao('19 a 78 anos')).toBe('Fora da população em que a fórmula foi criada (19 a 78 anos).');
  });
});
