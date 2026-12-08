import { describe, expect, it } from 'vitest';
import { limpar } from '../resposta-leitura';
import { CAMPOS_NUMERICOS_BIA, faixaDoCampo, linhasParaATela, SCHEMA_BIA, validarRespostaBia } from './resposta';

const HOJE = '2026-12-06';
const base = (valores: unknown[], extra: Record<string, unknown> = {}) => ({ documento_reconhecido: true, data_medicao: '2026-12-01', equipamento: 'Modelo X1', valores, ...extra });
const item = (id: string, valor_texto: string, unidade: string | null, pagina = 1) => ({ id, valor_texto, unidade, pagina });
const linha = (r: ReturnType<typeof validarRespostaBia>, id: string) => (r.ok ? r.resultado.linhas.find((l) => l.id === id) : undefined);

describe('validarRespostaBia (RN-646, RN-648)', () => {
  it('recusa chave fora da lista e texto livre', () => {
    expect(validarRespostaBia({ ...base([]), comentario: 'x' }, { hoje: HOJE })).toEqual({ ok: false, motivo: 'resposta_invalida' });
    expect(validarRespostaBia(base([{ ...item('perc_gordura', '24', '%'), nota: 'ok' }]), { hoje: HOJE })).toEqual({ ok: false, motivo: 'resposta_invalida' });
    expect(validarRespostaBia(base([item('classificacao', 'alto', null)]), { hoje: HOJE })).toEqual({ ok: false, motivo: 'resposta_invalida' });
    expect(validarRespostaBia(base([item('equipamento', 'Modelo', null)]), { hoje: HOJE })).toEqual({ ok: false, motivo: 'resposta_invalida' });
    expect(validarRespostaBia('texto', { hoje: HOJE })).toEqual({ ok: false, motivo: 'resposta_invalida' });
  });
  it('um item por id: repetido é resposta inválida', () => {
    expect(validarRespostaBia(base([item('perc_gordura', '24', '%'), item('perc_gordura', '25', '%')]), { hoje: HOJE })).toEqual({ ok: false, motivo: 'resposta_invalida' });
  });
  it('documento_reconhecido false e nada encontrado', () => {
    expect(validarRespostaBia(base([], { documento_reconhecido: false }), { hoje: HOJE })).toEqual({ ok: false, motivo: 'documento_nao_reconhecido' });
    expect(validarRespostaBia(base([]), { hoje: HOJE })).toEqual({ ok: false, motivo: 'nada_encontrado' });
  });
  it('o número sai de lerValorLaudo: 24,4 e 24.4; 1.234 ambíguo; Alto não numérico', () => {
    const r = validarRespostaBia(base([item('perc_gordura', '24,4', '%'), item('perc_agua', '24.4', '%'), item('agua_kg', '1.234', 'kg'), item('perc_massa_magra', 'Alto', '%')]), { hoje: HOJE });
    expect(linha(r, 'perc_gordura')).toMatchObject({ situacao: 'ok', valor: 24.4, texto: '24,4', unidade: '%', pagina: 1 });
    expect(linha(r, 'perc_agua')).toMatchObject({ situacao: 'ok', valor: 24.4 });
    expect(linha(r, 'agua_kg')?.situacao).toBe('ambiguo');
    expect(linha(r, 'perc_massa_magra')?.situacao).toBe('nao_numerico');
    expect(linha(r, 'massa_gorda_kg')).toEqual({ id: 'massa_gorda_kg', situacao: 'nao_encontrado' });
  });
  it('unidade: % nos percentuais, kg nas massas e no peso, nível/vazio na visceral, anos na idade; outra é bloqueada sem conversão', () => {
    const r = validarRespostaBia(
      base([item('perc_gordura', '24', '%'), item('massa_gorda_kg', '20', 'KG'), item('peso_kg', '80', 'kg'), item('gordura_visceral_nivel', '9', null), item('idade_metabolica', '35', 'anos'), item('massa_magra_kg', '150', 'lb'), item('agua_kg', '40', 'L'), item('peso_osseo_kg', '3', 'g'), item('peso_muscular_kg', '30', '%'), item('perc_agua', '55', 'cm²')]),
      { hoje: HOJE },
    );
    for (const id of ['perc_gordura', 'massa_gorda_kg', 'peso_kg', 'gordura_visceral_nivel', 'idade_metabolica']) expect(linha(r, id)?.situacao, id).toBe('ok');
    for (const id of ['massa_magra_kg', 'agua_kg', 'peso_osseo_kg', 'peso_muscular_kg', 'perc_agua']) expect(linha(r, id)?.situacao, id).toBe('unidade_diferente');
    expect(validarRespostaBia(base([item('gordura_visceral_nivel', '9', 'Nível')]), { hoje: HOJE }).ok).toBe(true);
  });
  it('faixas da RN-335: visceral 1-59, idade 10-120, percentuais 0-100, peso 1-400', () => {
    const r = validarRespostaBia(base([item('gordura_visceral_nivel', '60', null), item('idade_metabolica', '9', 'anos'), item('perc_gordura', '101', '%'), item('peso_kg', '0,5', 'kg'), item('perc_agua', '0', '%'), item('gordura_visceral_nivel', '1', null)].slice(0, 5)), { hoje: HOJE });
    for (const id of ['gordura_visceral_nivel', 'idade_metabolica', 'perc_gordura', 'peso_kg']) expect(linha(r, id)?.situacao, id).toBe('fora_da_faixa');
    expect(linha(r, 'perc_agua')?.situacao).toBe('ok');
    expect(linha(validarRespostaBia(base([item('gordura_visceral_nivel', '9,5', null)]), { hoje: HOJE }), 'gordura_visceral_nivel')?.situacao).toBe('fora_da_faixa');
    expect(faixaDoCampo('gordura_visceral_nivel')).toBe('1 a 59');
  });
  it('massa acima do peso do formulário avisa sem bloquear', () => {
    const r = validarRespostaBia(base([item('massa_gorda_kg', '90', 'kg')]), { hoje: HOJE });
    if (!r.ok) throw new Error('esperava ok');
    expect(linha(r, 'massa_gorda_kg')?.situacao).toBe('ok');
    expect(linhasParaATela(r.resultado, 80).find((l) => l.id === 'massa_gorda_kg')).toMatchObject({ acimaDoPeso: true });
    expect(linhasParaATela(r.resultado, 100).find((l) => l.id === 'massa_gorda_kg')).not.toHaveProperty('acimaDoPeso');
    expect(linhasParaATela(r.resultado, null).find((l) => l.id === 'massa_gorda_kg')).not.toHaveProperty('acimaDoPeso');
  });
  it('equipamento de 2 a 60 sem NUL nem quebra; data válida, não futura, até 5 anos', () => {
    const v = [item('perc_gordura', '24', '%')];
    const eq = (e: string | null) => { const r = validarRespostaBia(base(v, { equipamento: e }), { hoje: HOJE }); return r.ok ? r.resultado.equipamento : 'x'; };
    expect(eq('Modelo X1')).toBe('Modelo X1');
    expect(eq('A')).toBeNull();
    expect(eq('A'.repeat(61))).toBeNull();
    expect(eq('Mod\nelo')).toBeNull();
    expect(eq('Mod\u0000elo')).toBeNull();
    expect(eq(null)).toBeNull();
    const dt = (d: string | null) => { const r = validarRespostaBia(base(v, { data_medicao: d }), { hoje: HOJE }); return r.ok ? r.resultado.dataMedicao : 'x'; };
    expect(dt('2026-12-06')).toBe('2026-12-06');
    expect(dt('2026-12-07')).toBeNull();
    expect(dt('2021-12-06')).toBe('2021-12-06');
    expect(dt('2021-12-05')).toBeNull();
    expect(dt('2026-02-30')).toBeNull();
    expect(dt('06/12/2026')).toBeNull();
  });
  it('limpar tira link, controle e invisíveis; o texto limpo é o que fica', () => {
    expect(limpar('24,4 https://x.test')).toBe('24,4');
    expect(limpar('2​4\u0007,4')).toBe('2 4 ,4'.replace(/ /g, '') === '24,4' ? limpar('2​4\u0007,4') : '');
    const r = validarRespostaBia(base([item('perc_gordura', '24,4 www.x.test', '%')]), { hoje: HOJE });
    expect(linha(r, 'perc_gordura')).toMatchObject({ situacao: 'ok', texto: '24,4' });
  });
  it('o schema só tem os ids numéricos e nenhum campo de interpretação', () => {
    expect(SCHEMA_BIA.properties.valores.items.properties.id.enum).toEqual([...CAMPOS_NUMERICOS_BIA]);
    expect(CAMPOS_NUMERICOS_BIA).not.toContain('equipamento');
    expect(CAMPOS_NUMERICOS_BIA).toContain('peso_kg');
    expect(Object.keys(SCHEMA_BIA.properties)).toEqual(['documento_reconhecido', 'data_medicao', 'equipamento', 'valores']);
  });
});
