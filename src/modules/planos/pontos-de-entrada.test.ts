import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENTRADAS as IA_ASSISTENTE } from './entradas/ia-assistente';
import { ENTRADAS as IA_NUTRI } from './entradas/ia-nutri';
import { ENTRADAS as LIMITE } from './entradas/limite';
import { ENTRADAS as QUESTIONARIOS } from './entradas/questionarios';
import { ENTRADAS as RECEPCAO } from './entradas/recepcao';
import { ENTRADAS as SITE } from './entradas/site';

// Guarda dos pontos de entrada dos recursos pagos (Planos e Cobrança, E1-02/E1-03). Limite conhecido: ela só confere os
// arquivos listados — um ponto de entrada esquecido não aparece aqui; a defesa contra isso é o teste de módulo de cada trilha.
const TODAS = [...IA_ASSISTENTE, ...IA_NUTRI, ...QUESTIONARIOS, ...SITE, ...RECEPCAO, ...LIMITE];

describe('pontos de entrada dos recursos pagos', () => {
  it('cada arquivo listado existe e confere o recurso dele', () => {
    for (const { arquivo, recurso } of TODAS) {
      expect(existsSync(arquivo), arquivo).toBe(true);
      const texto = readFileSync(arquivo, 'utf8');
      if (recurso === 'limite') {
        expect(/ehLimiteDePacientes\(|LimiteDePacientesError/.test(texto), arquivo).toBe(true);
      } else {
        expect(/podeUsar\(|exigirRecurso\(/.test(texto), arquivo).toBe(true);
        expect(texto.includes(`'${recurso}'`), `${arquivo} cita '${recurso}'`).toBe(true);
      }
    }
  });
  it('nenhum arquivo aparece duas vezes', () => {
    const arquivos = TODAS.map((e) => e.arquivo);
    expect(new Set(arquivos).size).toBe(arquivos.length);
  });
});
