import { describe, expect, it } from 'vitest';
import { linha } from '../../../test/relatorio-composicao';
import { MSG_RELATORIO, montarRelatorio, normalizarOrientacao, ORIENTACAO_MAX } from './relatorio-composicao-regras';

const bia = (magra: number, gorda: number, extra: Record<string, number | string> = {}) => ({ massa_magra_kg: magra, massa_gorda_kg: gorda, ...extra });

describe('montarRelatorio: método e fase', () => {
  it('compara só as avaliações do mesmo método e da mesma fase, na ordem da data', () => {
    const a1 = linha({ data: '2026-01-10', pesoKg: 80, bioimpedancia: bia(50, 30) });
    const dobras = linha({ data: '2026-02-10', pesoKg: 99, metodoComposicao: 'dobras', protocolo: 'jp3', bioimpedancia: {} });
    const gest = linha({ data: '2026-03-10', pesoKg: 90, fase: 'gestante', bioimpedancia: bia(40, 50) });
    const a2 = linha({ data: '2026-04-10', pesoKg: 77, bioimpedancia: bia(51, 26) });
    const r = montarRelatorio({ linhas: [a2, gest, dobras, a1], nascimento: '1990-01-01', avaliacaoId: a2.id, incluirGordura: false });
    expect(r.ok && r.relatorio.avaliacoes).toBe(2);
    if (!r.ok) throw new Error();
    expect(r.relatorio.cartoes.find((c) => c.id === 'peso')).toMatchObject({ valor: '77,0', variacao: '−3,0 kg desde 10/01/2026', serie: [80, 77] });
    expect(r.relatorio.evolucaoMassas?.datas).toEqual(['2026-01-10', '2026-04-10']);
    expect(r.relatorio.metodo).toBe('bioimpedancia');
  });

  it('a fase de linha legada (sem fase gravada) sai pelo helper: 60 anos ou mais na data é idoso', () => {
    const velha = linha({ data: '2026-01-10', fase: null, metodoComposicao: null, protocolo: 'jp3', bioimpedancia: {}, circunferencias: { cintura: 90 } });
    const nova = linha({ data: '2026-02-10', fase: 'idoso', metodoComposicao: 'dobras', protocolo: 'jp3', circunferencias: { cintura: 88 } });
    const r = montarRelatorio({ linhas: [velha, nova], nascimento: '1950-01-01', avaliacaoId: nova.id, incluirGordura: true });
    if (!r.ok) throw new Error();
    expect(r.relatorio.avaliacoes).toBe(2);
    expect(r.relatorio.faseRotulo).toBe('Idoso');
  });

  it('só até a avaliação do relatório: as posteriores não entram', () => {
    const a1 = linha({ data: '2026-01-10', bioimpedancia: bia(50, 20) });
    const a2 = linha({ data: '2026-02-10', bioimpedancia: bia(51, 19) });
    const a3 = linha({ data: '2026-03-10', bioimpedancia: bia(52, 18) });
    const r = montarRelatorio({ linhas: [a3, a1, a2], nascimento: null, avaliacaoId: a2.id, incluirGordura: false });
    if (!r.ok) throw new Error();
    expect(r.relatorio.avaliacoes).toBe(2);
    expect(r.relatorio.dataAtual).toBe('10/02/2026');
  });
});

describe('montarRelatorio: muitas avaliações', () => {
  it('gráficos e sparklines só com as últimas 12; a "primeira" das diferenças e das variações continua a real', () => {
    const l = Array.from({ length: 30 }, (_, i) => linha({ data: `2026-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`, pesoKg: 100 - i, bioimpedancia: bia(50 + i / 10, 40 - i / 2) }));
    const r = montarRelatorio({ linhas: l, nascimento: null, avaliacaoId: l[29].id, incluirGordura: false });
    if (!r.ok) throw new Error();
    expect(r.relatorio.avaliacoes).toBe(30);
    expect(r.relatorio.ultimas).toBe(12);
    expect(r.relatorio.evolucaoMassas?.datas).toHaveLength(12);
    expect(r.relatorio.evolucaoMassas?.datas[11]).toBe(l[29].data);
    expect(r.relatorio.cartoes[0].serie).toHaveLength(12);
    expect(r.relatorio.diferencas[0]).toMatchObject({ primeira: '100,0', atual: '71,0', difPrimeira: '−29,0' });
    expect(r.relatorio.cartoes[0].variacao).toBe('−29,0 kg desde 01/01/2026');
  });
  it('até 12: sem corte', () => {
    const l = Array.from({ length: 12 }, (_, i) => linha({ data: `2026-01-${String(i + 1).padStart(2, '0')}`, bioimpedancia: bia(50, 20) }));
    const r = montarRelatorio({ linhas: l, nascimento: null, avaliacaoId: l[11].id, incluirGordura: false });
    expect(r.ok && r.relatorio.ultimas).toBeNull();
  });
});

describe('montarRelatorio: campos ausentes', () => {
  it('só mostra o que existe: sem água, músculo, visceral e idade metabólica, nada de "Outros dados"; sem massas, nada de barra', () => {
    const a = linha({ data: '2026-01-10', bioimpedancia: { equipamento: 'Balança X' }, circunferencias: { cintura: 80 } });
    const r = montarRelatorio({ linhas: [a], nascimento: null, avaliacaoId: a.id, incluirGordura: false });
    if (!r.ok) throw new Error();
    expect(r.relatorio.outros).toEqual([]);
    expect(r.relatorio.composicao).toBeNull();
    expect(r.relatorio.cartoes.map((c) => c.id)).toEqual(['peso']);
    expect(r.relatorio.equipamento).toBe('Balança X');
    expect(r.relatorio.semComparacao).toBe(true);
    expect(r.relatorio.diferencas).toEqual([]);
  });

  it('os 4 outros dados saem como digitados, com a unidade, sem classificação', () => {
    const a = linha({ data: '2026-01-10', bioimpedancia: bia(47.5, 19.6, { agua_kg: 35.2, peso_muscular_kg: 44.8, gordura_visceral_nivel: 8, idade_metabolica: 41 }) });
    const r = montarRelatorio({ linhas: [a], nascimento: null, avaliacaoId: a.id, incluirGordura: false });
    if (!r.ok) throw new Error();
    expect(r.relatorio.outros).toEqual([
      { rotulo: 'Água corporal', valor: '35,2 kg' },
      { rotulo: 'Peso muscular', valor: '44,8 kg' },
      { rotulo: 'Gordura visceral', valor: 'nível 8' },
      { rotulo: 'Idade metabólica', valor: '41 anos' },
    ]);
    expect(r.relatorio.composicao).toMatchObject({ gorda: '19,6 kg', magra: '47,5 kg' });
  });

  it('sem bioimpedância e sem circunferência: recusa com a mensagem clara', () => {
    const a = linha({ data: '2026-01-10', metodoComposicao: 'nenhum', percGordura: null, bioimpedancia: {} });
    expect(montarRelatorio({ linhas: [a], nascimento: null, avaliacaoId: a.id, incluirGordura: true })).toEqual({ ok: false, recusa: MSG_RELATORIO.semDados });
    expect(montarRelatorio({ linhas: [a], nascimento: null, avaliacaoId: 'outra', incluirGordura: true }).ok).toBe(false);
  });

  it('com circunferências e sem bioimpedância, mostra o que há (peso e mapa)', () => {
    const a = linha({ data: '2026-01-10', metodoComposicao: 'nenhum', percGordura: null, circunferencias: { cintura: 80, abdome: 90 } });
    const r = montarRelatorio({ linhas: [a], nascimento: null, avaliacaoId: a.id, incluirGordura: true });
    if (!r.ok) throw new Error();
    expect(r.relatorio.cartoes.map((c) => c.id)).toEqual(['peso']);
    expect(r.relatorio.mapa.map((m) => m.id)).toEqual(['cintura', 'abdome']);
  });
});

describe('montarRelatorio: % de gordura condicionado', () => {
  const duas = () => {
    const a1 = linha({ data: '2026-01-10', percGordura: 34.3, bioimpedancia: bia(46, 24) });
    const a2 = linha({ data: '2026-02-10', percGordura: 29.2, bioimpedancia: bia(47.5, 19.6) });
    return [a1, a2];
  };
  it('sem a marca, o % não entra em cartão, tabela nem gráfico', () => {
    const [a1, a2] = duas();
    const r = montarRelatorio({ linhas: [a1, a2], nascimento: null, avaliacaoId: a2.id, incluirGordura: false });
    if (!r.ok) throw new Error();
    expect(r.relatorio.incluiGordura).toBe(false);
    expect(r.relatorio.cartoes.some((c) => c.id === 'perc_gordura')).toBe(false);
    expect(r.relatorio.diferencas.some((d) => d.rotulo.includes('gordura'))).toBe(false);
    expect(r.relatorio.evolucaoGordura).toBeNull();
  });
  it('com a marca, entra, com a variação em p.p.', () => {
    const [a1, a2] = duas();
    const r = montarRelatorio({ linhas: [a1, a2], nascimento: null, avaliacaoId: a2.id, incluirGordura: true });
    if (!r.ok) throw new Error();
    expect(r.relatorio.cartoes.find((c) => c.id === 'perc_gordura')).toMatchObject({ valor: '29,2', unidade: '%', variacao: '−5,1 p.p. desde 10/01/2026' });
    expect(r.relatorio.diferencas.find((d) => d.rotulo === '% de gordura')).toMatchObject({ primeira: '34,3', atual: '29,2', difPrimeira: '−5,1 p.p.', difAnterior: '−5,1 p.p.' });
    expect(r.relatorio.evolucaoGordura).toEqual({ datas: ['2026-01-10', '2026-02-10'], valores: [34.3, 29.2] });
  });
});

describe('montarRelatorio: diferenças e medidas', () => {
  it('tabela com primeira, anterior e atual', () => {
    const a1 = linha({ data: '2026-01-10', pesoKg: 70, bioimpedancia: bia(46, 24) });
    const a2 = linha({ data: '2026-02-10', pesoKg: 67.5, bioimpedancia: bia(47.1, 20.4) });
    const a3 = linha({ data: '2026-03-10', pesoKg: 67.1, bioimpedancia: bia(47.5, 19.6) });
    const r = montarRelatorio({ linhas: [a1, a2, a3], nascimento: null, avaliacaoId: a3.id, incluirGordura: false });
    if (!r.ok) throw new Error();
    expect(r.relatorio.diferencas[0]).toEqual({ rotulo: 'Peso (kg)', primeira: '70,0', anterior: '67,5', atual: '67,1', difPrimeira: '−2,9', difAnterior: '−0,4' });
    expect(r.relatorio.diferencas.find((d) => d.rotulo === 'Massa magra (kg)')).toMatchObject({ difPrimeira: '+1,5', difAnterior: '+0,4' });
  });

  it('circunferência: variação em cm e em %, "sem variação" quando igual, e vazio sem medida na primeira', () => {
    const a1 = linha({ data: '2026-01-10', circunferencias: { cintura: 86, abdome: 98, punho_d: 16 }, bioimpedancia: bia(40, 20) });
    const a2 = linha({ data: '2026-02-10', circunferencias: { cintura: 80.5, abdome: 91, punho_d: 16, quadril: 100 }, bioimpedancia: bia(40, 20) });
    const r = montarRelatorio({ linhas: [a1, a2], nascimento: null, avaliacaoId: a2.id, incluirGordura: false });
    if (!r.ok) throw new Error();
    const m = (id: string) => r.relatorio.medidas.find((x) => x.id === id)!;
    expect(m('cintura')).toMatchObject({ primeira: '86,0', atual: '80,5', variacao: '−5,5 cm (−6,4%)' });
    expect(m('abdome').variacao).toBe('−7,0 cm (−7,1%)');
    expect(m('punho_d').variacao).toBe('sem variação');
    expect(m('quadril')).toMatchObject({ primeira: '', variacao: '' });
    // a ordem é a do formulário (rótulos fixos), não a da digitação
    expect(r.relatorio.medidas.map((x) => x.id)).toEqual(['punho_d', 'cintura', 'abdome', 'quadril']);
    expect(r.relatorio.mapa.map((x) => x.id)).toEqual(['cintura', 'abdome', 'quadril']);
  });

  it('nada de NaN, undefined ou classificação nos textos', () => {
    const a1 = linha({ data: '2026-01-10', bioimpedancia: bia(46, 24, { gordura_visceral_nivel: 8 }), circunferencias: { cintura: 86 } });
    const a2 = linha({ data: '2026-02-10', bioimpedancia: bia(47, 20, { gordura_visceral_nivel: 7 }), circunferencias: { cintura: 84 } });
    const r = montarRelatorio({ linhas: [a1, a2], nascimento: null, avaliacaoId: a2.id, incluirGordura: true });
    const t = JSON.stringify(r);
    expect(t).not.toMatch(/NaN|undefined|"null"/);
    expect(t).not.toMatch(/normal|ideal|elevad|saudável|risco|classifica/i);
  });
});

describe('normalizarOrientacao', () => {
  it('vazia ou ausente → null; texto → aparado, sem NUL nem surrogate solto', () => {
    expect(normalizarOrientacao(undefined)).toEqual({ ok: true, valor: null });
    expect(normalizarOrientacao('   \n ')).toEqual({ ok: true, valor: null });
    expect(normalizarOrientacao('  Beba água\u0000 \ud800 hoje\r\n\r\n\r\n\r\nvolte  ')).toEqual({ ok: true, valor: 'Beba água   hoje\n\nvolte' });
  });
  it('limite de 1500 caracteres (emoji conta 1)', () => {
    expect(normalizarOrientacao('a'.repeat(ORIENTACAO_MAX))).toMatchObject({ ok: true });
    expect(normalizarOrientacao('😀'.repeat(ORIENTACAO_MAX))).toMatchObject({ ok: true });
    expect(normalizarOrientacao('a'.repeat(ORIENTACAO_MAX + 1))).toEqual({ ok: false, erro: MSG_RELATORIO.orientacaoMax(ORIENTACAO_MAX) });
    expect(normalizarOrientacao(42)).toMatchObject({ ok: false });
  });
  it('limite de 20 linhas (cabe na terceira folha)', () => {
    expect(normalizarOrientacao(Array.from({ length: 20 }, () => 'a').join('\n'))).toMatchObject({ ok: true });
    expect(normalizarOrientacao(Array.from({ length: 21 }, () => 'a').join('\n'))).toEqual({ ok: false, erro: MSG_RELATORIO.orientacaoLinhas(20) });
  });
});
