import { describe, expect, it } from 'vitest';
import { comItem } from '../../../test/formulas';
import { REFERENCIAS } from './ferramentas-avaliacao';
import { calcularComposicao, FRACIONAMENTO, fracionamento, PROTOCOLOS, WELTMAN } from './formulas-composicao';

/**
 * Portão por fórmula (AF-D34, C-332, CS-331): TODO item com `validada: true` tem aqui o exemplo do artigo (ou do Apêndice A
 * da spec do MVP, para as que nasceram validadas), com a fonte, e o exemplo passa com tolerância de 0,01 na unidade do
 * artigo. Ligar um item = PR de uma linha (`validada: true`) + a entrada dele neste mapa. Sem a entrada, o teste falha com
 * o id. Chaves: `protocolos/<id>:<sexo>`, `weltman:<sexo>`, `fracionamento:<sexo>` — um exemplo por sexo, porque os
 * coeficientes mudam com o sexo — e `ferramentas/<id>` (T3, `REFERENCIAS`: um exemplo por ferramenta; a que muda com o sexo
 * leva os dois no `calcular`, que devolve a lista de valores na ordem de `esperado`). (T3 e T9 acrescentam `REFERENCIAS`, `FORMULAS`, `ATIVIDADES`, `FATORES_INJURIA` e
 * `REGRA_DE_BOLSO` a este arquivo.)
 */
type Exemplo =
  | { tipo: 'composicao'; fonte: string; entrada: Parameters<typeof calcularComposicao>[0]; esperado: { densidade?: number; percGordura: number } }
  | {
      tipo: 'fracionamento';
      fonte: string;
      entrada: Parameters<typeof fracionamento>[0];
      esperado: { massaGorda: number; massaOssea: number; massaResidual: number; massaMuscular: number };
    }
  | { tipo: 'ferramenta'; fonte: string; calcular: () => readonly (number | null)[]; esperado: readonly number[] };

const APENDICE_A = 'Apêndice A da spec do MVP (docs/superpowers/specs/2026-09-27-nutridebby-mvp-design.md), casos obrigatórios';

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
};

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
  } else if (e.tipo === 'ferramenta') {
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
});
