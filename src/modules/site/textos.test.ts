import { describe, expect, it } from 'vitest';
import { nomeNaOpiniao, sinaisDeResultado, sinaisNaOpiniao, termosDeSaudeNaResposta } from './textos';

/**
 * Plano 28 (RN-566, SP-D42): as duas listas fechadas. `sinaisDeResultado` vale para os textos da nutricionista (site e
 * resposta) e recusa na gravação; `sinaisNaOpiniao` é a mesma lista mais exame, composição corporal e diagnóstico (só tira
 * a opinião do site). Os trechos achados voltam como estão no texto (com acento e maiúsculas), para a mensagem citá-los.
 */
describe('sinaisDeResultado (RN-566)', () => {
  it.each([
    ['Emagreça 10 kg em 2 meses, resultado garantido', ['10 kg', 'garantido']],
    ['Perca 8 quilos', ['8 quilos']],
    ['Reduza 5% de gordura', ['5%']],
    ['Menos 3cm na cintura', ['3cm']],
    ['Baixei 20 pontos', ['20 pontos']],
    ['Glicemia de 90 mg/dL em um mês', ['Glicemia de 90 mg/dL']], // trechos que se sobrepõem viram um
    ['Diminua 2 tamanhos', ['2 tamanhos']],
    ['Veja o antes e depois das pacientes', ['antes e depois']],
    ['Eu perdi muito', ['perdi']],
    ['Ela emagreceu rápido', ['emagreceu']],
    ['Emagreci com a dieta', ['Emagreci']],
    ['Engordei 1,5 kg', ['Engordei', '1,5 kg']],
    ['Ganhei massa sem sofrer', ['Ganhei massa']],
    ['Garantia de satisfação', ['Garantia']],
    ['Eu garanto', ['garanto']],
    ['Atenção garantida', ['garantida']],
    ['A cura da gastrite', ['cura']],
    ['Isso curou minha azia', ['curou']],
    ['Resultados em 30 dias', ['Resultados em']],
    ['IMC 25 de novo', ['IMC 25']],
    ['colesterol: 180', ['colesterol: 180']],
    ['Atenção GARANTIDA', ['GARANTIDA']],
    ['Perdeu peso', ['Perdeu']],
    // revisão de normas da T5 (I1, I2, M3): garantia, exclusividade, unidades e verbos de resultado, "antes x depois"
    ['O método garante resultado', ['garante']],
    ['Nossos planos garantem', ['garantem']],
    ['Garantimos a sua meta', ['Garantimos']],
    ['Resultados garantidos', ['garantidos']],
    ['Um método exclusivo', ['método exclusivo']],
    ['Protocolo exclusivo da clínica', ['Protocolo exclusivo']],
    ['O único método que funciona', ['único método']],
    ['Dieta infalível', ['infalível']],
    ['Faço milagres', ['milagres']],
    ['Um chá milagroso', ['milagroso']],
    ['Receitas milagrosas', ['milagrosas']],
    ['Menos 10 kgs', ['10 kgs']],
    ['Menos 5 kilos', ['5 kilos']],
    ['Menos 3 quilogramas', ['3 quilogramas']],
    ['Elas perderam peso', ['perderam']],
    ['Minhas pacientes emagreceram', ['emagreceram']],
    ['Eliminei a barriga', ['Eliminei']],
    ['Ela eliminou o inchaço', ['eliminou']],
    ['Eles eliminaram gordura', ['eliminaram']],
    ['Sequei em um mês', ['Sequei']],
    ['A barriga secou', ['secou']],
    ['As pacientes secaram', ['secaram']],
    ['Ele ganhou massa', ['ganhou massa']],
    ['Elas ganharam massa', ['ganharam massa']],
    ['Antes x depois', ['Antes x depois']],
    ['antes/depois', ['antes/depois']],
    ['antes & depois', ['antes & depois']],
    ['antes-depois', ['antes-depois']],
    ['#antesedepois', ['antesedepois']],
  ])('%s → %j', (texto, esperado) => {
    expect(sinaisDeResultado(texto)).toEqual(esperado);
  });

  it.each(['Quero garantir um atendimento acolhedor', 'Ajudo a reverter hábitos', 'Exclusivo para adultos', 'Único consultório da cidade'])(
    'passa (fora da lista: "garantir", "reverter", exclusividade sem método): %s',
    (texto) => {
      expect(sinaisDeResultado(texto)).toEqual([]);
    },
  );

  it.each([
    'Nutricionista clínica e esportiva',
    'Curso de extensão em nutrição esportiva',
    'Ganhei confiança no atendimento',
    'Atendo com bioimpedância',
    'Procuro entender a rotina de cada paciente',
    'Graduação em Nutrição — Universidade X (2015)',
    'Consulta de 60 minutos',
    'Atendo há 10 anos',
    'Sopa, salada e garrafa de água',
    'Exames laboratoriais na consulta',
    'Glicemia, colesterol e exames',
    '',
  ])('passa: %s', (texto) => {
    expect(sinaisDeResultado(texto)).toEqual([]);
  });
});

describe('sinaisNaOpiniao (RN-566, RN-575)', () => {
  it('a lista do site vale também para a opinião', () => {
    expect(sinaisNaOpiniao('Perdi 10 kg em dois meses')).toEqual(['Perdi', '10 kg']);
  });
  it.each([
    ['Atendo com bioimpedância', ['bioimpedância']],
    ['Minha glicemia melhorou', ['glicemia']],
    ['A glicada baixou', ['glicada']],
    ['Colesterol e triglicerídeos', ['Colesterol', 'triglicerídeos']],
    ['Pedi hemograma e ferritina', ['hemograma', 'ferritina']],
    ['Tomo vitamina D', ['vitamina']],
    ['Os exames ficaram ótimos', ['exames']],
    ['Meu percentual de gordura caiu', ['percentual de gordura']],
    ['Ganhei massa magra', ['Ganhei massa magra']],
    ['A gordura corporal diminuiu', ['gordura corporal']],
    ['Minhas medidas mudaram', ['medidas']],
    ['Diminuiu a cintura', ['cintura']],
    ['Mudei de manequim', ['manequim']],
    ['Perdi peso', ['Perdi peso']],
    ['Tenho diabetes', ['diabetes']],
    ['Tenho pré-diabetes', ['pré-diabetes']],
    ['Controle da hipertensão', ['hipertensão']],
    ['Durante a gestação', ['gestação']],
    ['Atende gestante', ['gestante']],
    ['Tenho SOP', ['SOP']],
    ['Tratei a depressão', ['depressão']],
    ['Depois do câncer', ['câncer']],
    ['Fiz a cirurgia bariátrica', ['bariátrica']],
    ['Tratamento da obesidade', ['obesidade']],
    ['Na gravidez', ['gravidez']],
    ['Fiquei grávida', ['grávida']],
    ['Tenho doença celíaca', ['doença celíaca']],
    ['Sou celíaca', ['celíaca']],
    ['Tenho intolerância à lactose', ['intolerância']],
    ['Intolerâncias alimentares', ['Intolerâncias']],
    ['Tratei o lipedema', ['lipedema']],
    ['Melhorei a compulsão', ['compulsão']],
    ['Menos ansiedade', ['ansiedade']],
  ])('%s → %j', (texto, esperado) => {
    expect(sinaisNaOpiniao(texto)).toEqual(esperado);
  });
  it.each(['Atendimento atencioso e explicações claras.', 'Ganhei confiança para cozinhar', 'Gostei muito da sopa', 'Curso ótimo', ''])('passa: %s', (texto) => {
    expect(sinaisNaOpiniao(texto)).toEqual([]);
  });
  it('"Atendo com bioimpedância" passa no site e cai na opinião (RN-566)', () => {
    expect(sinaisDeResultado('Atendo com bioimpedância')).toEqual([]);
    expect(sinaisNaOpiniao('Atendo com bioimpedância')).toEqual(['bioimpedância']);
  });
});

describe('termosDeSaudeNaResposta (RN-581: só avisa)', () => {
  it('acha os termos de saúde, sem os sinais de resultado', () => {
    expect(termosDeSaudeNaResposta('Que bom que a glicemia e a ansiedade melhoraram!')).toEqual(['glicemia', 'ansiedade']);
    expect(termosDeSaudeNaResposta('Obrigada pela confiança!')).toEqual([]);
    expect(termosDeSaudeNaResposta('Fico feliz que perdeu 3 kg')).toEqual([]);
  });
});

describe('nomeNaOpiniao (RN-577)', () => {
  it('anônimo: "Paciente"', () => {
    expect(nomeNaOpiniao('Ana Souza', 'anonimo')).toBe('Paciente');
  });
  it.each([
    ['Ana Souza', 'Ana S.'],
    ['Ana Maria da Silva', 'Ana S.'],
    ['Ana de Souza e Silva', 'Ana S.'],
    ['Ana dos Santos', 'Ana S.'],
    ['João da', 'João'],
    ['Ana', 'Ana'],
    ['  ana   souza  ', 'ana S.'],
    ['Ana 🌸 Souza', 'Ana S.'],
    ['🌸 Ana ★ Souza 💚', 'Ana S.'],
    ['Ana Éster', 'Ana É.'],
    ['Maria-Clara Ávila', 'Maria-Clara Á.'],
    ['🌸', 'Paciente'],
    ['', 'Paciente'],
  ])('%s → %s', (nome, esperado) => {
    expect(nomeNaOpiniao(nome, 'iniciais')).toBe(esperado);
  });
  it('nome social: o módulo recebe o nome exibido (social, se houver)', () => {
    expect(nomeNaOpiniao('Bia Lima', 'iniciais')).toBe('Bia L.');
  });
  it('primeiro nome longo é cortado para caber em 40 (por code point)', () => {
    const longo = 'Maximilianoalexandrinofredericoaugustodasilva';
    const r = nomeNaOpiniao(`${longo} Souza`, 'iniciais');
    expect([...r].length).toBe(40);
    expect(r.endsWith(' S.')).toBe(true);
    expect(r.startsWith('Maximiliano')).toBe(true);
    const so = nomeNaOpiniao(longo, 'iniciais');
    expect([...so].length).toBe(40);
    const comAcento = nomeNaOpiniao(`${'É'.repeat(50)} Souza`, 'iniciais');
    expect([...comAcento].length).toBeLessThanOrEqual(40);
  });
});
