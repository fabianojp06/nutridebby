import { describe, expect, it } from 'vitest';
import { comItem } from '../../../test/formulas';
import { REFERENCIAS } from './ferramentas-avaliacao';
import { calcularComposicao, FRACIONAMENTO, fracionamento, PROTOCOLOS, WELTMAN } from './formulas-composicao';
import {
  ATIVIDADES,
  calcularGasto,
  FAIXAS_DA_FORMULA,
  FATORES_INJURIA,
  FORMULAS,
  NIVEIS_ATIVIDADE,
  REGRA_DE_BOLSO,
  TETO_FATOR_COM_ATIVIDADES,
  type DadosGasto,
  type DefFormula,
} from './formulas-gasto';

/**
 * Portão por fórmula (AF-D34, C-332, CS-331): TODO item com `validada: true` tem aqui o exemplo do artigo (ou do Apêndice A
 * da spec do MVP, para as que nasceram validadas), com a fonte, e o exemplo passa com tolerância de 0,01 na unidade do
 * artigo. Ligar um item = PR de uma linha (`validada: true`) + a entrada dele neste mapa. Sem a entrada, o teste falha com
 * o id. Chaves: `protocolos/<id>:<sexo>`, `weltman:<sexo>`, `fracionamento:<sexo>` — um exemplo por sexo, porque os
 * coeficientes mudam com o sexo — e `ferramentas/<id>` (T3, `REFERENCIAS`: um exemplo por ferramenta; a que muda com o sexo
 * leva os dois no `calcular`, que devolve a lista de valores na ordem de `esperado`). (T3 e T9 acrescentam `REFERENCIAS`, `FORMULAS`, `ATIVIDADES`, `FATORES_INJURIA` e
 * `REGRA_DE_BOLSO` a este arquivo.)
 *
 * T9 (gasto): a chave segue o que muda o coeficiente (revisão da T9, T9-1) — `formulas/<id>` mais `:<sexo>` (fórmula que usa
 * o sexo), `:<faixa>` (faixa etária com coeficientes próprios, `FAIXAS_DA_FORMULA`: `18-29`, `30-59`, `60+`) e `:<nivel>`
 * (nível de atividade do EER, uma equação ou um PA por nível), e `formulas/<id>:gestacao` (o acréscimo do trimestre do EER
 * da gestação; o `calcular` devolve os três acréscimos), pelo `calcularGasto`; `atividades/<id>` (o MET do Compêndio, com o código da atividade na fonte),
 * `atividades/teto` (o teto do fator de atividade com atividades, RN-360), `injuria/<codigo>` (a faixa `[min, max]` do
 * motivo) e `regra_de_bolso` (as faixas, em kcal por kg, na ordem da lista).
 */
type Exemplo =
  | { tipo: 'composicao'; fonte: string; entrada: Parameters<typeof calcularComposicao>[0]; esperado: { densidade?: number; percGordura: number } }
  | {
      tipo: 'fracionamento';
      fonte: string;
      entrada: Parameters<typeof fracionamento>[0];
      esperado: { massaGorda: number; massaOssea: number; massaResidual: number; massaMuscular: number };
    }
  | { tipo: 'ferramenta'; fonte: string; calcular: () => readonly (number | null)[]; esperado: readonly number[] }
  | { tipo: 'gasto'; fonte: string; calcular: () => readonly (number | null)[]; esperado: readonly number[] };

const APENDICE_A = 'Apêndice A da spec do MVP (docs/superpowers/specs/2026-09-27-nutridebby-mvp-design.md), casos obrigatórios';

/** TMB pelo caminho novo (`calcularGasto`, fator 1): o exemplo do Apêndice A é de TMB. */
const tmbDe = (id: (typeof FORMULAS)[number]['id'], d: Pick<DadosGasto, 'sexo' | 'pesoKg' | 'alturaCm' | 'idade'>): (number | null)[] => {
  const r = calcularGasto(id, { ...d, mlgKg: null, nivel: null, fase: 'adulto', idadeGestacionalDias: null, imc: null }, { fator: 1, atividadesKcal: 0, injuria: null });
  return [r.ok ? r.tmb : null];
};

/** As 7 dobras somando 100 mm (a mesma montagem de `formulas.test.ts`). */
const SETE_100 = { peitoral: 16, axilar_media: 14, triceps: 14, subescapular: 14, abdominal: 14, suprailiaca: 14, coxa: 14 };

const EXEMPLOS_DO_ARTIGO: Record<string, Exemplo> = {
  // Jackson e Pollock (1978), Br J Nutr 40:497–504; Siri (1961). Homem, 30 anos, S = 50 mm → D 1,06432 → 15,08 %.
  'protocolos/jp3:M': {
    tipo: 'composicao',
    fonte: `${APENDICE_A}: homem, 30 anos, S (3 dobras) = 50 mm → D = 1,06432 → 15,08 %`,
    entrada: { metodo: 'dobras', protocolo: 'jp3', sexo: 'M', idade: 30, pesoKg: 70, alturaCm: 175, dobras: { peitoral: 15, abdominal: 20, coxa: 15 } },
    esperado: { densidade: 1.06432, percGordura: 15.08 },
  },
  // Jackson, Pollock e Ward (1980), Med Sci Sports Exerc 12:175–181; Siri (1961). Mulher, 35 anos, S = 60 mm → D 1,04333 → 24,44 %.
  'protocolos/jp3:F': {
    tipo: 'composicao',
    fonte: `${APENDICE_A}: mulher, 35 anos, S (3 dobras) = 60 mm → D = 1,04333 → 24,44 %`,
    entrada: { metodo: 'dobras', protocolo: 'jp3', sexo: 'F', idade: 35, pesoKg: 60, alturaCm: 165, dobras: { triceps: 20, suprailiaca: 20, coxa: 20 } },
    esperado: { densidade: 1.04333, percGordura: 24.44 },
  },
  // Jackson e Pollock (1978). O Apêndice A traz os coeficientes do JP 7, mas não um exemplo: o valor é o de `formulas.test.ts`,
  // calculado com os coeficientes do apêndice. O exemplo do artigo entra na P-08 (AF-P1).
  'protocolos/jp7:M': {
    tipo: 'composicao',
    fonte: `${APENDICE_A} (coeficientes do JP 7): homem, 30 anos, S (7 dobras) = 100 mm → 14,63 %`,
    entrada: { metodo: 'dobras', protocolo: 'jp7', sexo: 'M', idade: 30, pesoKg: 70, alturaCm: 175, dobras: SETE_100 },
    esperado: { percGordura: 14.63 },
  },
  // Jackson, Pollock e Ward (1980). Idem: calculado com os coeficientes do Apêndice A; o exemplo do artigo entra na P-08.
  'protocolos/jp7:F': {
    tipo: 'composicao',
    fonte: `${APENDICE_A} (coeficientes do JP 7): mulher, 35 anos, S (7 dobras) = 100 mm → 20,92 %`,
    entrada: { metodo: 'dobras', protocolo: 'jp7', sexo: 'F', idade: 35, pesoKg: 60, alturaCm: 165, dobras: SETE_100 },
    esperado: { percGordura: 20.92 },
  },
  // Harris e Benedict (1919), Carnegie Institution of Washington, publicação 279. Mulher 60 kg, 165 cm, 35 anos → 1370,47 pela
  // fórmula do Apêndice A (o apêndice escreve 1370,5 — P-08; ver formulas.test.ts).
  'formulas/harris_benedict:F': {
    tipo: 'gasto',
    fonte: `${APENDICE_A}: mulher, 60 kg, 165 cm, 35 anos → 1370,47 kcal`,
    calcular: () => tmbDe('harris_benedict', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35 }),
    esperado: [1370.47],
  },
  // Harris e Benedict (1919). O Apêndice A traz os coeficientes do homem, mas não um exemplo: o valor é o de `formulas.test.ts`,
  // calculado com os coeficientes do apêndice. O exemplo do artigo entra na P-08 (AF-P1).
  'formulas/harris_benedict:M': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes do homem): homem, 70 kg, 175 cm, 30 anos → 1701,85 kcal`,
    calcular: () => tmbDe('harris_benedict', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30 }),
    esperado: [1701.85],
  },
  // Mifflin et al. (1990), Am J Clin Nutr 51:241–247.
  'formulas/mifflin:M': {
    tipo: 'gasto',
    fonte: `${APENDICE_A}: homem, 70 kg, 175 cm, 30 anos → 1648,75 kcal`,
    calcular: () => tmbDe('mifflin', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30 }),
    esperado: [1648.75],
  },
  'formulas/mifflin:F': {
    tipo: 'gasto',
    fonte: `${APENDICE_A}: mulher, 60 kg, 165 cm, 35 anos → 1295,25 kcal`,
    calcular: () => tmbDe('mifflin', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35 }),
    esperado: [1295.25],
  },
  // FAO/WHO/UNU (1985), WHO Technical Report Series 724. Uma equação por sexo e faixa etária: o Apêndice A só traz o exemplo
  // da mulher de 30 a 59 anos; as outras 5 são calculadas com os coeficientes do apêndice (como o JP 7). O exemplo do
  // relatório entra na P-08 (AF-P1).
  'formulas/fao_oms:M:18-29': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes do homem, 18 a 29 anos): homem, 70 kg, 25 anos → 15,3 × 70 + 679 = 1750 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 25 }),
    esperado: [1750],
  },
  'formulas/fao_oms:M:30-59': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes do homem, 30 a 59 anos): homem, 70 kg, 30 anos → 11,6 × 70 + 879 = 1691 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30 }),
    esperado: [1691],
  },
  'formulas/fao_oms:M:60+': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes do homem, 60 anos ou mais): homem, 70 kg, 65 anos → 13,5 × 70 + 487 = 1432 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 65 }),
    esperado: [1432],
  },
  'formulas/fao_oms:F:18-29': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes da mulher, 18 a 29 anos): mulher, 60 kg, 29 anos → 14,7 × 60 + 496 = 1378 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 29 }),
    esperado: [1378],
  },
  'formulas/fao_oms:F:30-59': {
    tipo: 'gasto',
    fonte: `${APENDICE_A}: mulher, 60 kg, 35 anos → 1351,0 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35 }),
    esperado: [1351],
  },
  'formulas/fao_oms:F:60+': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes da mulher, 60 anos ou mais): mulher, 60 kg, 65 anos → 10,5 × 60 + 596 = 1226 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 65 }),
    esperado: [1226],
  },
};

/** As chaves de uma fórmula: o produto do que muda o coeficiente (sexo × faixa etária × nível) e, com `ig`, a da gestação. */
function chavesDaFormula(f: DefFormula): string[] {
  let chaves = [`formulas/${f.id}`];
  const multiplicar = (sufixos: readonly string[]) => (chaves = chaves.flatMap((c) => sufixos.map((s) => `${c}:${s}`)));
  if (f.entradas.includes('sexo')) multiplicar(['M', 'F']);
  const faixas = FAIXAS_DA_FORMULA[f.id];
  if (faixas) multiplicar(faixas);
  if (f.entradas.includes('nivel')) multiplicar(NIVEIS_ATIVIDADE);
  return f.entradas.includes('ig') ? [...chaves, `formulas/${f.id}:gestacao`] : chaves;
}

/** As chaves exigidas pelos itens hoje validados. */
function chavesExigidas(): string[] {
  const sexos = ['M', 'F'] as const;
  return [
    ...PROTOCOLOS.filter((p) => p.validada).flatMap((p) => sexos.map((s) => `protocolos/${p.id}:${s}`)),
    ...(WELTMAN.validada ? sexos.map((s) => `weltman:${s}`) : []),
    ...(FRACIONAMENTO.validada ? sexos.map((s) => `fracionamento:${s}`) : []),
    ...Object.values(REFERENCIAS)
      .filter((r) => r.validada)
      .map((r) => `ferramentas/${r.id}`),
    ...FORMULAS.filter((f) => f.validada).flatMap(chavesDaFormula),
    ...ATIVIDADES.filter((a) => a.validada).map((a) => `atividades/${a.id}`),
    ...(TETO_FATOR_COM_ATIVIDADES.validada ? ['atividades/teto'] : []),
    ...FATORES_INJURIA.filter((i) => i.validada).map((i) => `injuria/${i.codigo}`),
    ...(REGRA_DE_BOLSO.validada ? ['regra_de_bolso'] : []),
  ];
}

const semExemplo = () => chavesExigidas().filter((k) => !(k in EXEMPLOS_DO_ARTIGO));

const perto = (v: number | null, esperado: number, onde: string) => {
  expect(v, onde).not.toBeNull();
  expect(Math.abs((v as number) - esperado), `${onde}: ${v} ≠ ${esperado}`).toBeLessThanOrEqual(0.01);
};

function conferir(chave: string, e: Exemplo) {
  if (e.tipo === 'composicao') {
    const r = calcularComposicao(e.entrada);
    if (!r.ok) throw new Error(`${chave}: não calculou (${r.motivo})`);
    perto(r.percGordura, e.esperado.percGordura, `${chave} %G`);
    if (e.esperado.densidade !== undefined) perto(r.densidade, e.esperado.densidade, `${chave} densidade`);
  } else if (e.tipo === 'ferramenta' || e.tipo === 'gasto') {
    const valores = e.calcular();
    expect(valores, chave).toHaveLength(e.esperado.length);
    e.esperado.forEach((esperado, i) => perto(valores[i] ?? null, esperado, `${chave} [${i}]`));
  } else {
    const r = fracionamento(e.entrada);
    if (!r) throw new Error(`${chave}: fracionamento desligado`);
    for (const k of ['massaGorda', 'massaOssea', 'massaResidual', 'massaMuscular'] as const) perto(r[k], e.esperado[k], `${chave} ${k}`);
  }
}

describe('portão por fórmula (CS-331)', () => {
  it('todo item validada: true tem exemplo do artigo, com a fonte', () => {
    expect(semExemplo()).toEqual([]);
    for (const k of chavesExigidas()) expect(EXEMPLOS_DO_ARTIGO[k]!.fonte.trim(), k).not.toBe('');
  });

  it.each(Object.entries(EXEMPLOS_DO_ARTIGO))('%s: o exemplo passa com tolerância de 0,01', (chave, e) => {
    conferir(chave, e);
  });

  it('ligar um item sem exemplo faz a guarda falhar com o id', async () => {
    await comItem(PROTOCOLOS, 'guedes3', { validada: true }, () => {
      expect(semExemplo()).toEqual(['protocolos/guedes3:M', 'protocolos/guedes3:F']);
    });
    await comItem([WELTMAN], 'weltman', { validada: true }, () => {
      expect(semExemplo()).toEqual(['weltman:M', 'weltman:F']);
    });
    await comItem([FRACIONAMENTO], 'fracionamento', { validada: true }, () => {
      expect(semExemplo()).toEqual(['fracionamento:M', 'fracionamento:F']);
    });
    for (const id of Object.keys(REFERENCIAS)) {
      await comItem(Object.values(REFERENCIAS), id, { validada: true }, () => {
        expect(semExemplo()).toEqual([`ferramentas/${id}`]);
      });
    }
    expect(semExemplo()).toEqual([]);
  });

  it('gasto (T9): ligar uma fórmula, atividade, teto, motivo de injúria ou a regra de bolso sem exemplo faz a guarda falhar', async () => {
    const desligadas = FORMULAS.filter((f) => !f.validada);
    expect(desligadas.map((f) => f.id)).toEqual(['fao_oms_2001', 'schofield', 'henry_rees', 'katch_mcardle', 'tinsley_mlg', 'tinsley_peso', 'eer_2005', 'eer_2023']);
    // Escrito à mão (não pelo chavesDaFormula): uma chave por equação ou coeficiente que muda.
    const porFaixa = (id: string, faixas: readonly string[]) => ['M', 'F'].flatMap((s) => faixas.map((x) => `formulas/${id}:${s}:${x}`));
    const porNivel = (id: string) => ['M', 'F'].flatMap((s) => ['sedentario', 'pouco_ativo', 'ativo', 'muito_ativo'].map((n) => `formulas/${id}:${s}:${n}`));
    const esperadas: Record<string, string[]> = {
      fao_oms_2001: porFaixa('fao_oms_2001', ['18-29', '30-59', '60+']),
      schofield: porFaixa('schofield', ['18-29', '30-59', '60+']),
      henry_rees: porFaixa('henry_rees', ['18-29', '30-59']),
      katch_mcardle: ['formulas/katch_mcardle'],
      tinsley_mlg: ['formulas/tinsley_mlg'],
      tinsley_peso: ['formulas/tinsley_peso'],
      eer_2005: [...porNivel('eer_2005'), 'formulas/eer_2005:gestacao'],
      eer_2023: porNivel('eer_2023'),
    };
    expect(esperadas.eer_2023).toHaveLength(8);
    for (const f of desligadas) {
      await comItem(FORMULAS, f.id, { validada: true }, () => {
        expect(semExemplo(), f.id).toEqual(esperadas[f.id]);
      });
    }
    for (const a of ATIVIDADES) {
      await comItem(ATIVIDADES, a.id, { validada: true }, () => {
        expect(semExemplo()).toEqual([`atividades/${a.id}`]);
      });
    }
    await comItem([TETO_FATOR_COM_ATIVIDADES], 'teto_fator_atividades', { validada: true }, () => {
      expect(semExemplo()).toEqual(['atividades/teto']);
    });
    for (const i of FATORES_INJURIA) {
      await comItem(FATORES_INJURIA, i.codigo, { validada: true }, () => {
        expect(semExemplo()).toEqual([`injuria/${i.codigo}`]);
      });
    }
    await comItem([REGRA_DE_BOLSO], 'regra_de_bolso', { validada: true }, () => {
      expect(semExemplo()).toEqual(['regra_de_bolso']);
    });
    expect(semExemplo()).toEqual([]);
  });
});
