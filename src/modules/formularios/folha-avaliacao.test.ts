import { describe, expect, it } from 'vitest';
import { IDS_DE_CIRCUNFERENCIA, rotuloDaCircunferencia } from '@/modules/pacientes/antropometria-constantes';
import { DOBRAS } from '@/modules/pacientes/formulas';
import { MSG_FORMULARIOS } from './constantes';
import { folhaDeAvaliacao } from './folha-avaliacao';

/** Plano 29 (RN-628, US-604): a folha de avaliação física em branco sai das constantes da antropometria. */
describe('folhaDeAvaliacao (RN-628)', () => {
  const folha = folhaDeAvaliacao();
  const secao = (titulo: string) => folha.secoes.find((s) => s.titulo === titulo);

  it('"Dados": peso em kg e altura em cm', () => {
    expect(secao('Dados')?.campos).toEqual([
      { rotulo: 'Peso', unidade: 'kg' },
      { rotulo: 'Altura', unidade: 'cm' },
    ]);
  });

  it('toda circunferência de IDS_DE_CIRCUNFERENCIA entra, com a unidade (cm), na ordem da constante', () => {
    const s = secao('Circunferências (cm)');
    expect(s?.campos.map((c) => c.rotulo)).toEqual(IDS_DE_CIRCUNFERENCIA.map((id) => rotuloDaCircunferencia(id)));
    expect(s?.campos.every((c) => c.unidade === 'cm' && c.colunas === undefined)).toBe(true);
  });

  it('toda dobra de DOBRAS entra, em mm, com três colunas (1ª, 2ª, 3ª medida)', () => {
    const s = secao('Dobras cutâneas (mm)');
    expect(s?.campos.map((c) => c.rotulo)).toEqual(DOBRAS.map((d) => d.rotulo));
    expect(s?.campos.every((c) => c.unidade === 'mm' && c.colunas === 3)).toBe(true);
    expect(folha.colunasDasMedidas).toEqual(['1ª', '2ª', '3ª']);
  });

  it('"Observações" com 6 linhas, no fim', () => {
    expect(folha.observacoes).toEqual({ titulo: MSG_FORMULARIOS.pdfNome.observacoes, linhas: 6 });
  });

  it('nenhum campo da bioimpedância (TN-D83) e só as três seções de medidas, nesta ordem (as Observações vêm à parte)', () => {
    expect(folha.secoes.map((s) => s.titulo)).toEqual(['Dados', 'Circunferências (cm)', 'Dobras cutâneas (mm)']);
    const rotulos = folha.secoes.flatMap((s) => s.campos.map((c) => c.rotulo.toLowerCase()));
    for (const bia of ['bioimped', 'massa magra', 'água', 'gordura visceral']) expect(rotulos.some((r) => r.includes(bia))).toBe(false);
  });

  it('é puro: chamadas seguidas devolvem objetos iguais e independentes', () => {
    const a = folhaDeAvaliacao();
    a.secoes[0].campos.pop();
    expect(folhaDeAvaliacao()).toEqual(folha);
  });
});
