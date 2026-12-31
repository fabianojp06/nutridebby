import { describe, expect, it } from 'vitest';
import { caminhoAte, fontesDe, grafoDeImports } from '../../../test/grafo-de-imports';

/**
 * Biblioteca NutriDeby: conteúdo fixo, revisado por nutricionista. Nada em `src/modules/biblioteca/**` chama a IA nem
 * enfileira pedido a ela, nem por caminho indireto. Guarda pelo grafo de imports: do módulo da IA só entram os textos
 * (`ia/constantes.ts`, que o `env.ts` lê), e nada de `src/jobs` (a fila de IA é posta por ali), pg-boss ou cliente de modelo.
 */
const SO_TEXTOS = 'src/modules/ia/constantes.ts';
const PACOTES_PROIBIDOS = ['pg-boss', '@anthropic-ai/sdk', '@anthropic-ai/bedrock-sdk'];

describe('biblioteca sem IA (grafo de imports)', () => {
  const raizes = fontesDe('src/modules/biblioteca');
  const g = grafoDeImports(raizes);

  it('o grafo anda de verdade (a biblioteca alcança o banco e o rascunho do plano)', () => {
    expect(raizes.length).toBeGreaterThan(5);
    expect(g.arquivos.has('src/db/tenant.ts')).toBe(true);
    expect(g.arquivos.has('src/modules/plano-alimentar/rascunho.ts')).toBe(true);
  });

  it('nada alcançável é do módulo da IA (salvo os textos) nem das filas', () => {
    const proibidos = [...g.arquivos.keys()].filter((a) => (a.startsWith('src/modules/ia/') && a !== SO_TEXTOS) || a.startsWith('src/jobs/') || a.startsWith('src/worker/'));
    expect(proibidos.map((p) => caminhoAte(g, p).join(' → '))).toEqual([]);
  });

  it('nenhum arquivo alcançável importa a fila ou o cliente de um modelo', () => {
    expect(PACOTES_PROIBIDOS.filter((p) => g.pacotes.has(p)).map((p) => `${p} ← ${caminhoAte(g, g.pacotes.get(p)!).join(' → ')}`)).toEqual([]);
  });
});
