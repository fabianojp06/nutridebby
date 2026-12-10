import { describe, expect, it } from 'vitest';
import {
  CAMPOS_BIA,
  CAMPOS_LIDOS_PELA_IA,
  COLUNAS_DA_VERSAO,
  LEITURA_BIOIMPEDANCIA,
  CHAVES_DE_DIAMETRO,
  CHAVES_WELTMAN,
  CIRCUNFERENCIAS_DA_IA,
  CIRCUNFERENCIAS_DO_APP,
  CIRCUNFERENCIAS_LEGADAS,
  FASES,
  GRUPOS_DE_CIRCUNFERENCIA,
  IDS_DE_CIRCUNFERENCIA,
  METODOS,
  POSICOES_DE_FOTO,
  rotuloDaCircunferencia,
  SUCESSORA_DA_LEGADA,
} from './antropometria-constantes';

/** Plano 21 (spec §9.7, AF-D4, AF-D5, R17): as listas fechadas e a fonte única do rótulo de cada circunferência. */
describe('listas da avaliação física (§9.7)', () => {
  it('GRUPOS_DE_CIRCUNFERENCIA: 3 grupos na ordem, 13 medidas, 20 ids sem repetição', () => {
    expect(GRUPOS_DE_CIRCUNFERENCIA.map((g) => g.rotulo)).toEqual(['Membros superiores', 'Tronco', 'Membros inferiores']);
    expect(GRUPOS_DE_CIRCUNFERENCIA.flatMap((g) => g.medidas)).toHaveLength(13);
    expect(IDS_DE_CIRCUNFERENCIA).toHaveLength(20);
    expect(new Set(IDS_DE_CIRCUNFERENCIA).size).toBe(20);
    expect(IDS_DE_CIRCUNFERENCIA).toEqual([
      'braco_relaxado_d', 'braco_relaxado_e', 'braco_contraido_d', 'braco_contraido_e', 'antebraco_d', 'antebraco_e', 'punho_d', 'punho_e',
      'pescoco', 'ombro', 'peitoral', 'cintura', 'abdome', 'quadril',
      'panturrilha_d', 'panturrilha_e', 'coxa_d', 'coxa_e', 'coxa_proximal_d', 'coxa_proximal_e',
    ]);
    // os ids de hoje que continuam (US-330 "Ids que não mudam")
    for (const id of ['cintura', 'abdome', 'quadril']) expect(IDS_DE_CIRCUNFERENCIA).toContain(id);
  });

  it('rotuloDaCircunferencia: os 20 ids e os 3 legados com rótulo não vazio, sem o id cru; id desconhecido lança', () => {
    for (const id of [...IDS_DE_CIRCUNFERENCIA, ...CIRCUNFERENCIAS_LEGADAS.map((l) => l.id)]) {
      const r = rotuloDaCircunferencia(id);
      expect(r.trim(), id).not.toBe('');
      expect(r, id).not.toContain(id);
      expect(r, id).not.toMatch(/undefined|_/);
    }
    expect(rotuloDaCircunferencia('braco_relaxado_d')).toBe('Braço relaxado (direito)');
    expect(rotuloDaCircunferencia('coxa_proximal_e')).toBe('Coxa proximal (esquerdo)');
    expect(rotuloDaCircunferencia('cintura')).toBe('Cintura');
    expect(rotuloDaCircunferencia('braco')).toBe('Braço (medida antiga)');
    expect(rotuloDaCircunferencia('panturrilha')).toBe('Panturrilha (medida antiga)');
    for (const desconhecido of ['', 'braco_relaxado', 'cintura_d', 'circ_cintura', 'toString', '__proto__']) expect(() => rotuloDaCircunferencia(desconhecido), desconhecido).toThrow();
  });

  it('legados e sucessoras (RN-331): o prefixo da sucessora existe com lado', () => {
    expect(CIRCUNFERENCIAS_LEGADAS).toEqual([
      { id: 'braco', rotulo: 'Braço' },
      { id: 'coxa', rotulo: 'Coxa' },
      { id: 'panturrilha', rotulo: 'Panturrilha' },
    ]);
    expect(SUCESSORA_DA_LEGADA).toEqual({ braco: 'braco_relaxado', coxa: 'coxa', panturrilha: 'panturrilha' });
    for (const prefixo of Object.values(SUCESSORA_DA_LEGADA)) {
      expect(IDS_DE_CIRCUNFERENCIA).toContain(`${prefixo}_d`);
      expect(IDS_DE_CIRCUNFERENCIA).toContain(`${prefixo}_e`);
    }
    // os legados nunca são ids novos (o formulário novo não os grava)
    for (const l of CIRCUNFERENCIAS_LEGADAS) expect(IDS_DE_CIRCUNFERENCIA).not.toContain(l.id);
  });

  it('CIRCUNFERENCIAS_DO_APP e CIRCUNFERENCIAS_DA_IA (AF-D4, AF-D5): as 6 de hoje e as 6 sucessoras com lado, nada mais', () => {
    // os 6 ids de antes do Plano 21 (a lista antiga das 6 saiu na T8: os rótulos vêm de rotuloDaCircunferencia)
    const HOJE = ['braco', 'cintura', 'abdome', 'quadril', 'coxa', 'panturrilha'];
    const esperada = ['braco', 'cintura', 'abdome', 'quadril', 'coxa', 'panturrilha', 'braco_relaxado_d', 'braco_relaxado_e', 'coxa_d', 'coxa_e', 'panturrilha_d', 'panturrilha_e'];
    for (const [nome, lista] of [
      ['CIRCUNFERENCIAS_DO_APP', CIRCUNFERENCIAS_DO_APP],
      ['CIRCUNFERENCIAS_DA_IA', CIRCUNFERENCIAS_DA_IA],
    ] as const) {
      expect(lista, nome).toEqual(esperada);
      for (const id of lista) expect([...HOJE, ...IDS_DE_CIRCUNFERENCIA], `${nome}: ${id}`).toContain(id);
      expect(new Set(lista).size, nome).toBe(lista.length);
      // nada do braço contraído, antebraço, punho, pescoço, ombro, peitoral nem da coxa proximal
      expect(lista.filter((id) => /contraido|antebraco|punho|pescoco|ombro|peitoral|proximal/.test(id)), nome).toEqual([]);
    }
    expect(CIRCUNFERENCIAS_DA_IA).not.toBe(CIRCUNFERENCIAS_DO_APP); // constante própria: podem divergir por decisão futura
  });

  it('diâmetros, Weltman, bioimpedância, posições, fases e métodos', () => {
    expect(CHAVES_DE_DIAMETRO).toEqual(['punho', 'femur']);
    expect(CHAVES_WELTMAN).toEqual(['abdome_1', 'abdome_2']);
    expect(CAMPOS_BIA.map((c) => c.id)).toEqual([
      'perc_gordura',
      'massa_gorda_kg',
      'perc_massa_magra',
      'massa_magra_kg',
      'perc_agua',
      'agua_kg',
      'peso_osseo_kg',
      'peso_residual_kg',
      'peso_muscular_kg',
      'gordura_visceral_nivel',
      'idade_metabolica',
      'perc_musculo_esqueletico',
      'equipamento',
      'jejum',
    ]);
    for (const c of CAMPOS_BIA) {
      expect(c.rotulo.trim(), c.id).not.toBe('');
      if (c.unidade === '%') expect(c.faixa, c.id).toBe('percentual');
      if (c.unidade === 'kg') expect(c.faixa, c.id).toBe('massa');
    }
    expect(CAMPOS_BIA.find((c) => c.id === 'gordura_visceral_nivel')).toMatchObject({ rotulo: 'Gordura visceral (nível do equipamento)', unidade: 'nivel', faixa: { min: 1, max: 59, inteiro: true } });
    expect(CAMPOS_BIA.find((c) => c.id === 'idade_metabolica')).toMatchObject({ rotulo: 'Idade metabólica (anos)', unidade: 'anos', faixa: { min: 10, max: 120 } });
    expect(CAMPOS_BIA.find((c) => c.id === 'equipamento')).toMatchObject({ rotulo: 'Equipamento', unidade: null, faixa: null });
    expect(POSICOES_DE_FOTO).toEqual(['frente', 'direita', 'esquerda', 'costas', 'livre']);
    expect(FASES).toEqual(['adulto', 'idoso', 'gestante']);
    expect(METODOS).toEqual(['nenhum', 'dobras', 'bioimpedancia', 'weltman']);
  });
});

describe('Plano 21B (T1): a leitura do relatório da balança', () => {
  it('CAMPOS_LIDOS_PELA_IA: 14 ids, sem repetição, todos em CAMPOS_BIA ou peso_kg, sem `jejum` (a IA não lê o jejum)', () => {
    expect(CAMPOS_LIDOS_PELA_IA).toHaveLength(14);
    expect(new Set(CAMPOS_LIDOS_PELA_IA).size).toBe(14);
    const permitidos = new Set([...CAMPOS_BIA.map((c) => c.id), 'peso_kg']);
    expect(CAMPOS_LIDOS_PELA_IA.filter((c) => !permitidos.has(c))).toEqual([]);
    expect(CAMPOS_LIDOS_PELA_IA).not.toContain('jejum');
  });

  it('a função está ligada (PR 4, RN-663: decisão do dono em 10/12/2026) e a origem entra em COLUNAS_DA_VERSAO sem quem conferiu', () => {
    expect(LEITURA_BIOIMPEDANCIA).toEqual({ liberada: true });
    const colunas = COLUNAS_DA_VERSAO.map((c) => c.coluna);
    expect(colunas).toEqual(expect.arrayContaining(['bia_ia_tarefa_id', 'bia_ia_campos', 'bia_ia_conferido_em']));
    expect(colunas).not.toContain('bia_ia_conferido_por');
  });
});
