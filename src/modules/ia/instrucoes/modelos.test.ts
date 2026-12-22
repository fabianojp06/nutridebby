import { describe, expect, it } from 'vitest';
import { TIPOS_PERGUNTA } from '@/modules/pacientes/anamnese-tipos';
import { SCHEMA_MODELOS } from './modelos';

describe('SCHEMA_MODELOS: o tipo da pergunta da anamnese é lista fechada', () => {
  it('só aceita os tipos que o validarModelo aceita (um tipo fora da lista derrubaria o pacote inteiro)', () => {
    const tipo = SCHEMA_MODELOS.properties.anamnese.properties.perguntas.items.properties.tipo as { enum?: string[] };
    expect(tipo.enum).toEqual(TIPOS_PERGUNTA.map((t) => t.id));
  });
});
