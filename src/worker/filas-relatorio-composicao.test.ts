import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** Entrega 2: o worker registra a fila do relatório de composição com o handler que gera o PDF (o registro fica dentro de `startWorker`: a guarda lê o fonte). */
const fonte = readFileSync(path.join(import.meta.dirname, 'index.ts'), 'utf8');

describe('fila do relatório de composição corporal', () => {
  it('o worker registra `relatorio-composicao-pdf` com gerarRelatorioComposicao (uma chamada) e devolve o resultado (o `output` que a tela lê)', () => {
    expect(fonte).toMatch(/await work\('relatorio-composicao-pdf', \{ includeMetadata: true \}, async \(\[job\]: JobWithMetadata<DadosDoJobRelatorio>\[\]\) => \{\s*return gerarRelatorioComposicao\(job\.data,/);
    expect(fonte.match(/gerarRelatorioComposicao\(/g)).toHaveLength(1);
  });
});
