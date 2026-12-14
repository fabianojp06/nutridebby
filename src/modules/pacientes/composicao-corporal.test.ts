import { describe, expect, it } from 'vitest';
import { composicaoDasAvaliacoes, seriesDeComposicao, type AvaliacaoParaComposicao } from './evolucao';

let n = 0;
const av = (data: string, extra: Partial<AvaliacaoParaComposicao> = {}, bia: AvaliacaoParaComposicao['bioimpedancia'] = {}): AvaliacaoParaComposicao => ({
  id: `a${++n}`, data, createdAt: new Date(`${data}T12:00:00Z`), pesoKg: 70, imc: 24, circunferencias: {}, percGordura: null, metodo: 'bioimpedancia', fase: 'adulto', bioimpedancia: bia, ...extra,
});

describe('seriesDeComposicao (massa gorda e massa magra, kg)', () => {
  it('só bioimpedância, em ordem cronológica, com a fase em cada ponto', () => {
    const s = seriesDeComposicao([
      av('2026-09-01', {}, { massa_gorda_kg: 20.1, massa_magra_kg: 47.5 }),
      av('2026-06-01', {}, { massa_gorda_kg: 24.3, massa_magra_kg: 46 }),
      av('2026-07-01', { metodo: 'dobras', percGordura: 30 }, {}),
    ]);
    expect(s.map((x) => x.id)).toEqual(['massa_gorda_kg', 'massa_magra_kg']);
    expect(s[0].pontos).toEqual([{ data: '2026-06-01', valor: 24.3, fase: 'adulto' }, { data: '2026-09-01', valor: 20.1, fase: 'adulto' }]);
    expect(s[1].pontos.map((p) => p.valor)).toEqual([46, 47.5]);
    expect(s[0]).toMatchObject({ unidade: 'kg', casas: 1 });
  });

  it('valor ausente (ou que não é número) não gera ponto; série sem ponto some; nenhuma cai em 0', () => {
    const s = seriesDeComposicao([av('2026-06-01', {}, { massa_gorda_kg: 20 }), av('2026-07-01', {}, { massa_gorda_kg: '20', massa_magra_kg: 40 })]);
    expect(s.find((x) => x.id === 'massa_gorda_kg')!.pontos).toHaveLength(1);
    expect(s.find((x) => x.id === 'massa_magra_kg')!.pontos).toEqual([{ data: '2026-07-01', valor: 40, fase: 'adulto' }]);
    expect(seriesDeComposicao([av('2026-06-01', { metodo: 'weltman', percGordura: 30 })])).toEqual([]);
    expect(seriesDeComposicao([])).toEqual([]);
  });

  it('mesma data: desempata pela criação', () => {
    const a = av('2026-06-01', { createdAt: new Date('2026-06-01T15:00:00Z') }, { massa_magra_kg: 2 });
    const b = av('2026-06-01', { createdAt: new Date('2026-06-01T09:00:00Z') }, { massa_magra_kg: 1 });
    expect(seriesDeComposicao([a, b])[0].pontos.map((p) => p.valor)).toEqual([1, 2]);
  });
});

describe('composicaoDasAvaliacoes (cartões, diferença, gráficos)', () => {
  const completa = { massa_gorda_kg: 20.1, perc_massa_magra: 70.1, massa_magra_kg: 47.5, perc_agua: 52.3, agua_kg: 35.5, peso_muscular_kg: 45.1, perc_musculo_esqueletico: 33.2, gordura_visceral_nivel: 8, idade_metabolica: 31, equipamento: 'InBody 270' };

  it('sem bioimpedância: estado vazio (dobras e Weltman não contam)', () => {
    const c = composicaoDasAvaliacoes([av('2026-06-01', { metodo: 'dobras', percGordura: 30 }), av('2026-07-01', { metodo: 'nenhum' })]);
    expect(c).toMatchObject({ comBia: 0, ultima: null, diferencas: [], empilhado: [], gordura: [] });
  });

  it('cartões da última, como digitados; campo ausente não aparece; equipamento e data', () => {
    const c = composicaoDasAvaliacoes([av('2026-06-01', { percGordura: 29.7 }, { massa_gorda_kg: 22, massa_magra_kg: 46 }), av('2026-09-01', { percGordura: 22.8 }, completa)]);
    const u = c.ultima!;
    expect(u).toMatchObject({ data: '2026-09-01', equipamento: 'InBody 270', fase: 'adulto' });
    const por = Object.fromEntries(u.cartoes.map((k) => [k.id, k.linhas.map((l) => l.texto)]));
    expect(por.gorda).toEqual(['20,1 kg', '22,8 %']);
    expect(por.magra).toEqual(['47,5 kg', '70,1 %']);
    expect(por.musculo).toEqual(['45,1 kg', '33,2 %']);
    expect(por.visceral).toEqual(['Nível 8']);
    expect(por.idade).toEqual(['31 anos']);
    expect(por.osseo).toBeUndefined(); // não digitado: nem 0 nem traço
    expect(por.residual).toBeUndefined();
    expect(JSON.stringify(u)).not.toMatch(/classif|ideal|faixa/i);
  });

  it('sem equipamento digitado, o campo é nulo (nada inventado)', () => {
    expect(composicaoDasAvaliacoes([av('2026-06-01', { percGordura: 20 }, { massa_gorda_kg: 14 })]).ultima!.equipamento).toBeNull();
  });

  it('diferença para a anterior e para a primeira, só dentro da mesma fase e do mesmo método', () => {
    const c = composicaoDasAvaliacoes([
      av('2026-01-01', { percGordura: 30 }, { massa_gorda_kg: 24, massa_magra_kg: 45 }),
      av('2026-02-01', { metodo: 'dobras', percGordura: 10 }, {}), // outro método: fora
      av('2026-03-01', { fase: 'gestante', percGordura: 40 }, { massa_gorda_kg: 30, massa_magra_kg: 50 }), // outra fase: fora
      av('2026-04-01', { percGordura: 27 }, { massa_gorda_kg: 22, massa_magra_kg: 46 }),
      av('2026-06-01', { percGordura: 25 }, { massa_gorda_kg: 20.5, massa_magra_kg: 47 }),
    ]);
    expect(c.ultima!.fase).toBe('adulto');
    expect(c.naFase).toBe(3);
    expect(c.outrasFases).toBe(true);
    expect(c.anterior).toEqual({ data: '2026-04-01' });
    expect(c.primeira).toEqual({ data: '2026-01-01' });
    const g = c.diferencas.find((d) => d.id === 'massa_gorda_kg')!;
    expect(g).toMatchObject({ rotulo: 'Massa gorda (kg)', ultima: '20,5 kg', anterior: '−1,5 kg', primeira: '−3,5 kg' });
    expect(c.diferencas.find((d) => d.id === 'perc_gordura')).toMatchObject({ anterior: '−2 p.p.', primeira: '−5 p.p.' });
    expect(c.diferencas.find((d) => d.id === 'massa_magra_kg')).toMatchObject({ anterior: '+1 kg', primeira: '+2 kg' });
  });

  it('a última é de outra fase que a anterior: sem diferença (uma só na fase)', () => {
    const c = composicaoDasAvaliacoes([av('2026-01-01', { percGordura: 30 }, { massa_gorda_kg: 24 }), av('2026-06-01', { fase: 'idoso', percGordura: 25 }, { massa_gorda_kg: 20 })]);
    expect(c).toMatchObject({ naFase: 1, anterior: null, primeira: null, outrasFases: true });
    expect(c.diferencas.every((d) => d.anterior === null && d.primeira === null)).toBe(true);
  });

  it('campo que a avaliação anterior não tem: "Não registrado nessa avaliação.", sem número inventado', () => {
    const c = composicaoDasAvaliacoes([av('2026-01-01', { percGordura: 30 }, { massa_gorda_kg: 24 }), av('2026-06-01', { percGordura: 25 }, { massa_gorda_kg: 20, massa_magra_kg: 47 })]);
    expect(c.diferencas.find((d) => d.id === 'massa_magra_kg')).toMatchObject({ anterior: 'Não registrado nessa avaliação.', primeira: 'Não registrado nessa avaliação.' });
  });

  it('gráfico empilhado só com as duas massas no mesmo registro e da fase da última; %G por método da mesma fase', () => {
    const c = composicaoDasAvaliacoes([
      av('2026-01-01', { percGordura: 30 }, { massa_gorda_kg: 24, massa_magra_kg: 45 }),
      av('2026-03-01', { percGordura: 29 }, { massa_gorda_kg: 22 }), // sem a magra: fora do empilhado
      av('2026-04-01', { fase: 'gestante', percGordura: 40 }, { massa_gorda_kg: 30, massa_magra_kg: 50 }),
      av('2026-06-01', { percGordura: 25 }, { massa_gorda_kg: 20.5, massa_magra_kg: 47 }),
      av('2026-07-01', { metodo: 'dobras', percGordura: 20 }, {}),
    ]);
    expect(c.empilhado).toEqual([{ data: '2026-01-01', gorda: 24, magra: 45 }, { data: '2026-06-01', gorda: 20.5, magra: 47 }]);
    expect(c.casasEmpilhado).toBe(1);
    expect(c.gordura.map((s) => s.id).sort()).toEqual(['perc_gordura', 'perc_gordura_bioimpedancia']);
    expect(c.gordura.find((s) => s.id === 'perc_gordura_bioimpedancia')!.pontos.map((p) => p.valor)).toEqual([30, 29, 25]);
  });
});
