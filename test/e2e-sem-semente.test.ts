import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A semente (scripts/e2e-seed.ts) executa ao ser importada: uma spec que a importa recria as contas no meio da rodada e
// derruba a sessão das specs que rodam ao lado. As credenciais são copiadas para a spec.
describe('specs do E2E', () => {
  it('nenhum arquivo de e2e/ importa a semente', () => {
    const importam = readdirSync('e2e')
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => /(from|import\()\s*['"][^'"]*e2e-seed['"]/.test(readFileSync(`e2e/${f}`, 'utf8')));
    expect(importam).toEqual([]);
  });
});
