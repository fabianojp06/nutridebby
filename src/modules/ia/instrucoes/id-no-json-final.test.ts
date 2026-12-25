import { describe, expect, it } from 'vitest';
import { SCHEMA_PLANO_IA } from '../plano-ia';
import { PROMPT_VERSAO_MODELOS, SISTEMA_MODELOS } from './modelos';
import { PROMPT_VERSAO_RASCUNHO, SISTEMA_RASCUNHO } from './rascunho';

// 25/12/2026: a IA usava o código do alimento nas ferramentas e escrevia o NOME no JSON final (20 de 20 itens recusados).
describe('o "alimento" do JSON final é o id, nunca o nome', () => {
  it('as duas instruções dizem isso na regra 1, com as mesmas palavras', () => {
    const regra = (t: string) => t.split('\n').find((l) => l.startsWith('1. '))!;
    for (const t of [SISTEMA_MODELOS, SISTEMA_RASCUNHO]) expect(regra(t)).toContain('No JSON final, o campo "alimento" leva só o id (por exemplo "A7"), nunca o nome do alimento.');
    expect(regra(SISTEMA_MODELOS)).toBe(regra(SISTEMA_RASCUNHO));
  });
  it('o formato do item (que a API é obrigada a seguir) descreve o campo como o id', () => {
    const alimento = SCHEMA_PLANO_IA.properties.refeicoes.items.properties.itens.items.properties.alimento as { type: string; description?: string };
    expect(alimento.type).toBe('string');
    expect(alimento.description).toMatch(/id devolvido pela busca.*nunca o nome/);
  });
  it('mudar a instrução subiu a versão do prompt (RN-127)', () => {
    expect(PROMPT_VERSAO_MODELOS).toBe('modelos-2026-12-25');
    expect(PROMPT_VERSAO_RASCUNHO).toBe('rascunho-2026-12-25');
  });
});
