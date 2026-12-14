import { describe, expect, it } from 'vitest';
import { comItem } from '../../../test/formulas';
import { MSG_CADASTRO_INCOMPLETO } from './base';
import { ATIVIDADES, FATORES_INJURIA, FORMULAS, REGRA_DE_BOLSO, regraDeBolso, TETO_FATOR_COM_ATIVIDADES } from './formulas-gasto';
import { MSG_GASTO } from './gasto-constantes';
import { MSG_GASTO as MSG_GASTO_DO_SERVICO } from './gasto-energetico';

/**
 * Plano 21 (spec §6.2, RN-363, RN-365, RN-369, AF-D68): os textos do gasto em `MSG_GASTO` (`gasto-constantes.ts`), chave a
 * chave, iguais à tabela da spec. Os três textos de antes do Plano 21 ficam como estão (sem ponto final). As funções são
 * chamadas com o próprio marcador da spec ("{n}", "{teto}"…), para comparar com o modelo literal.
 *
 * ESTIMATIVA NÃO É CONDUTA (C-333, RN-339): nenhum texto do gasto (nem os nomes, referências, rótulos de atividade e de
 * injúria e a regra de bolso ligada) tem "diagnóstico", "peso ideal", "ideal", "recomendado", "meta", "use só", "use"
 * (imperativo de conduta, AF-D47; revisão da T9) ou um piso de 1.200/1.500 kcal (RN-363: não há fonte para os pisos).
 */
type Esperado = string | { args: readonly unknown[]; texto: string } | { [k: string]: Esperado };

const f = (args: readonly unknown[], texto: string) => ({ args, texto });

/** Os textos de antes do Plano 21 (`gasto-energetico.ts`), sem ponto final. */
const DE_HOJE: Record<string, Esperado> = {
  fator: 'Fator de atividade deve estar entre 1,00 e 2,50',
  formula: 'Escolha a fórmula',
  menor: 'O sistema atende apenas pacientes a partir de 18 anos',
};

/** §6.2, na ordem da tabela (linhas "Gasto: …" até "Meta do plano"). */
const DA_SPEC: Record<string, Esperado> = {
  // Indisponível
  formulaIndisponivel: 'Fórmula indisponível.',
  // Gasto: filtro e tabela
  filtroLegenda: 'Mostrar fórmulas para',
  abas: { adulto: 'Adulto', atleta: 'Atleta' },
  formulaEscondida: 'A fórmula marcada não é desta lista e foi desmarcada.',
  tabelaCaption: 'Comparação das fórmulas',
  colunas: { formula: 'Fórmula', tmb: 'TMB', get: 'GET', referencia: 'Referência', usar: 'Usar' },
  salvarCalculo: 'Salvar cálculo',
  calculosSalvos: 'Cálculos salvos',
  // Gasto: não se aplica
  precisaComposicao: 'Precisa de uma avaliação com composição corporal.',
  soNaAbaAtleta: 'Só na aba Atleta.',
  // Emenda da spec (revisão da T9, T9-N2; AF-D47, Lei 8.234/1991, art. 3º, VIII): a §6.2 diz "Na gestação, use o EER/IOM
  // (2005).", imperativo que escolhe o método pela nutricionista; vale a forma factual (verdadeira também com o EER desligado).
  gestacaoNaoCalcula: 'Na gestação, o sistema não calcula esta fórmula.',
  precisa19Anos: 'Precisa de 19 anos ou mais.',
  semEquacaoParaIdade: 'Sem equação para esta faixa etária.',
  // EER
  nivelLegenda: 'Nível de atividade',
  niveis: { sedentario: 'Sedentário', pouco_ativo: 'Pouco ativo', ativo: 'Ativo', muito_ativo: 'Muito ativo' },
  eerTotal: 'O EER já é o gasto total: o fator de atividade, as atividades e o fator de injúria não se aplicam.',
  eerImc25: 'IMC de 25 ou mais: o app calcula o EER com a mesma equação das demais faixas.',
  escolhaNivel: 'Escolha o nível de atividade.',
  acrescimoGestacao: f(['{n}', '{x}'], 'Acréscimo do {n}º trimestre: {x} kcal (IOM, 2005)'),
  // MLG
  origemMlg: f(['{x}', '{dd/mm/aaaa}', '{método}', '{protocolo}'], 'Massa livre de gordura: {x} kg, da avaliação de {dd/mm/aaaa} ({método} — {protocolo})'),
  mlgInvalida: 'Escolha uma avaliação deste paciente com composição corporal.',
  registrarAvaliacao: 'Registrar avaliação',
  // Estimados no gasto
  pesoEstimado: f(['{x}'], 'Peso: {x} kg (estimado)'),
  alturaEstimada: f(['{x}'], 'Altura: {x} cm (estimado)'),
  // Atividades
  atividadesTitulo: 'Atividades físicas',
  incluirAtividade: 'Incluir atividade',
  atividade: 'Atividade',
  minutosPorDia: 'Minutos por dia',
  diasPorSemana: 'Dias por semana',
  remover: 'Remover',
  parcelaAtividades: f(['{n}'], 'Parcela das atividades: {n} kcal por dia'),
  // Emenda da spec (revisão da T9, N4): a §6.2 diz "Ao somar atividades, use o fator de atividade sem o exercício (até {teto})."
  semExercicioNoFator: f(['{teto}'], 'Ao somar atividades, o fator de atividade vai até {teto} e não inclui o exercício.'),
  fatorAcimaDoTeto: f(['{teto}'], 'Com atividades somadas, o fator de atividade vai até {teto}.'),
  atividadeIndisponivel: 'Atividade indisponível.',
  minutosFaixa: 'Minutos por dia deve estar entre 5 e 600',
  diasFaixa: 'Dias por semana deve estar entre 1 e 7',
  ateDezAtividades: 'Até 10 atividades.',
  // Injúria
  incluirInjuria: 'Incluir fator de injúria',
  motivo: 'Motivo',
  fatorInjuria: 'Fator',
  injuriaAjuda: f(['{fonte}'], 'Uso clínico. Escolha o valor dentro da faixa da referência ({fonte}).'),
  injuriaFaixa: f(['{motivo}', '{a}', '{b}'], 'O fator para {motivo} vai de {a} a {b}.'),
  // Objetivo
  objetivoTitulo: 'Energia para o objetivo',
  pesoDesejado: 'Peso desejado (kg)',
  prazo: 'Prazo (dias)',
  objetivo: f(['{p}', '{n}', '{kcal}'], 'Energia para chegar a {p} kg em {n} dias: {kcal} kcal/dia (estimativa)'),
  premissa: 'Conta com 7.700 kcal por kg de peso (Wishnofsky, 1958). Essa conta superestima a perda ao longo do tempo (Hall, 2008 e 2011).',
  abaixoDaTmb: f(['{n}'], 'O valor ficou abaixo da TMB estimada ({n} kcal).'),
  pesoDesejadoFaixa: 'Peso desejado deve estar entre 30 e 300 kg',
  prazoFaixa: 'Prazo deve estar entre 7 e 730 dias',
  objetivoJuntos: 'Informe o peso desejado e o prazo juntos.',
  // Regra de bolso
  regraTitulo: 'Regra de bolso',
  regraFaixa: f(['{faixa}', '{a}', '{b}', '{x}', '{y}'], '{faixa}: de {a} a {b} kcal por kg ({x} a {y} kcal/dia)'),
  fonte: f(['{referência}'], 'Fonte: {referência}'),
  // Meta do plano (`meta.ts`)
  opcaoObjetivo: f(['{fórmula}', '{dd/mm/aaaa}', '{n}'], 'Energia para o objetivo (estimativa) · {fórmula} · {dd/mm/aaaa} · {n} kcal'),
  opcaoGet: f(['{fórmula}', '{dd/mm/aaaa}', '{n}'], '{fórmula} · {dd/mm/aaaa} · {n} kcal'),
};

/** Textos sem modelo na §6.2: o motivo "dados do cadastro" da RN-357 é a mensagem de hoje (`MSG_CADASTRO_INCOMPLETO`). */
const DO_SERVICO: Record<string, Esperado> = {
  cadastroIncompleto: 'Complete a data de nascimento e o sexo do paciente no cadastro.',
  // revisão da T10 (T10-M2): motivo de injúria fora da lista validada; entra na §6.2 pela emenda da spec
  motivoIndisponivel: 'Motivo indisponível.',
};

function materializar(valor: unknown, e: Esperado): unknown {
  if (typeof e === 'string') return valor;
  if ('args' in e && 'texto' in e && Array.isArray(e.args)) {
    expect(typeof valor).toBe('function');
    return (valor as (...a: unknown[]) => string)(...e.args);
  }
  const obj = valor as Record<string, unknown>;
  return Object.fromEntries(Object.keys(obj).map((k) => [k, materializar(obj[k], (e as Record<string, Esperado>)[k] ?? '')]));
}
function plano(e: Esperado): unknown {
  if (typeof e === 'string') return e;
  if ('args' in e && 'texto' in e && Array.isArray(e.args)) return e.texto;
  return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, plano(v as Esperado)]));
}

function todosOsTextos(): string[] {
  const esperado = { ...DE_HOJE, ...DA_SPEC, ...DO_SERVICO };
  const saida: string[] = [];
  const percorrer = (v: unknown) => {
    if (typeof v === 'string') saida.push(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(percorrer);
  };
  for (const k of Object.keys(MSG_GASTO)) percorrer(materializar(MSG_GASTO[k as keyof typeof MSG_GASTO], esperado[k] ?? ''));
  return saida;
}

/** Nomes, referências, rótulos e a regra de bolso ligada, com um peso de exemplo. */
async function textosDasListas(): Promise<string[]> {
  const saida = [
    ...FORMULAS.flatMap((x) => [x.nome, x.referencia, x.populacao.texto]),
    ...ATIVIDADES.map((a) => a.rotulo),
    ...FATORES_INJURIA.flatMap((i) => [i.rotulo, i.fonte]),
    TETO_FATOR_COM_ATIVIDADES.fonte,
    REGRA_DE_BOLSO.fonte,
  ];
  await comItem([REGRA_DE_BOLSO], 'regra_de_bolso', { validada: true }, () => {
    for (const r of regraDeBolso(70) ?? []) saida.push(r.rotulo, r.texto);
  });
  return saida;
}

const PROIBIDOS: readonly RegExp[] = [/diagn[oó]stic/i, /peso ideal/i, /\bideal\b/i, /recomendad/i, /\bmeta\b/i, /use só/i, /\buse\b/i, /\b1[.,]?[25]00\b/];

function conferirProibidos(textos: readonly string[]) {
  for (const t of textos) for (const re of PROIBIDOS) expect(t, `${re} em "${t}"`).not.toMatch(re);
}

describe('MSG_GASTO (spec §6.2, AF-D68)', () => {
  it('as chaves são exatamente as de hoje mais as da §6.2 (e a do cadastro)', () => {
    expect(Object.keys(MSG_GASTO).sort()).toEqual(Object.keys({ ...DE_HOJE, ...DA_SPEC, ...DO_SERVICO }).sort());
  });

  it.each(Object.entries(DE_HOJE))('texto de hoje, sem ponto final: %s', (k, e) => {
    const v = materializar(MSG_GASTO[k as keyof typeof MSG_GASTO], e);
    expect(v).toEqual(plano(e));
    expect(String(v)).not.toMatch(/\.$/);
  });

  it.each(Object.entries(DA_SPEC))('texto da §6.2: %s', (k, e) => {
    expect(materializar(MSG_GASTO[k as keyof typeof MSG_GASTO], e)).toEqual(plano(e));
  });

  it.each(Object.entries(DO_SERVICO))('texto sem modelo na §6.2: %s', (k, e) => {
    expect(materializar(MSG_GASTO[k as keyof typeof MSG_GASTO], e)).toEqual(plano(e));
  });

  it('o cadastro incompleto é o mesmo texto de hoje (base.ts)', () => {
    expect(MSG_GASTO.cadastroIncompleto).toBe(MSG_CADASTRO_INCOMPLETO);
  });

  it('gasto-energetico.ts reexporta o mesmo objeto (importadores de hoje)', () => {
    expect(MSG_GASTO_DO_SERVICO).toBe(MSG_GASTO);
  });
});

describe('estimativa não é conduta (C-333, RN-339, RN-363)', () => {
  it('nenhum texto de MSG_GASTO tem diagnóstico, ideal, recomendado, meta, "use só", "use" nem piso de 1.200/1.500 kcal', () => {
    const textos = todosOsTextos();
    expect(textos.length).toBeGreaterThan(60);
    conferirProibidos(textos);
  });

  it('nem os nomes, as referências, os rótulos das listas e a regra de bolso ligada', async () => {
    const textos = await textosDasListas();
    expect(textos.length).toBeGreaterThan(30);
    conferirProibidos(textos);
  });

  it('a guarda pega o que proíbe', () => {
    for (const t of ['Peso ideal: 60 kg', 'Valor ideal', 'Recomendado pela OMS', 'Use como meta do plano', 'Use só com atletas', 'Na gestação, use o EER/IOM (2005).', 'Abaixo de 1.200 kcal', 'Piso de 1500 kcal', 'Diagnóstico'])
      expect(() => conferirProibidos([t]), t).toThrow();
    expect(() => conferirProibidos(['Energia para chegar a 70 kg em 90 dias: 1787 kcal/dia (estimativa)', 'Uso clínico.', 'Usar'])).not.toThrow();
  });
});
