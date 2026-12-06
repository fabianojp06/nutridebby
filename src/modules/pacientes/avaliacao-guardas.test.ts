import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { caminhoAte, fontesDe, grafoDeImports } from '../../../test/grafo-de-imports';

/**
 * Plano 21 (RN-338, RN-345, RN-351, AF-D74, AF-D76): as guardas de busca e de grafo da avaliação física.
 * - RN-351: fotos, anexos e versões da avaliação nunca chegam à IA nem ao app do paciente.
 * - RN-345: o portal (e a Jornada) lê a avaliação só por `avaliacoesParaOPortalNaTransacao`; nunca por `listarAntropometrias`.
 * - RN-338: método e fase de uma linha de `anthropometry` só pelos helpers (`metodoDaAvaliacao`, `faseDaAvaliacao`).
 */
const rel = (abs: string) => path.relative(process.cwd(), abs).split(path.sep).join('/');
const fontes = (...pastas: string[]) => pastas.flatMap((p) => fontesDe(p)).map(rel);
const ler = (f: string) => readFileSync(f, 'utf8');

const IA = 'src/modules/ia';
const PORTAL = 'src/modules/portal';
const APP_P = 'src/app/p';

describe('RN-351: fotos, anexos e versões da avaliação fora da IA e do app', () => {
  it('nada alcançável da IA, do portal e de src/app/p é avaliacao-arquivos.ts', () => {
    const g = grafoDeImports(fontes(IA, PORTAL, APP_P));
    expect(g.arquivos.size, 'o grafo foi montado (controle positivo)').toBeGreaterThan(50);
    expect(g.arquivos.has('src/modules/portal/jornada.ts'), 'controle positivo').toBe(true);
    const proibido = 'src/modules/pacientes/avaliacao-arquivos.ts';
    expect(g.arquivos.has(proibido), `${proibido} alcançado por: ${caminhoAte(g, proibido).join(' → ')}`).toBe(false);
  });

  it('nada alcançável do portal e de src/app/p é o serviço da antropometria nem a Evolução do painel (AF-D76)', () => {
    const g = grafoDeImports(fontes(PORTAL, APP_P));
    expect(g.arquivos.has('src/modules/pacientes/evolucao-regras.ts'), 'controle positivo: o portal usa as regras puras').toBe(true);
    for (const proibido of ['src/modules/pacientes/antropometria.ts', 'src/modules/pacientes/evolucao.ts', 'src/modules/pacientes/avaliacao-arquivos.ts']) {
      expect(g.arquivos.has(proibido), `${proibido} alcançado por: ${caminhoAte(g, proibido).join(' → ')}`).toBe(false);
    }
  });

  it('nenhum arquivo da IA, do portal e de src/app/p cita as tabelas ou os tipos de arquivo da avaliação', () => {
    const arquivos = fontes(IA, PORTAL, APP_P);
    expect(arquivos.length, 'controle positivo').toBeGreaterThan(50);
    const PROIBIDO = /anthropometry_files|anthropometry_versoes|avaliacao_foto|avaliacao_anexo|anthropometryFiles|anthropometryVersoes/;
    expect(arquivos.filter((f) => PROIBIDO.test(ler(f)))).toEqual([]);
    expect(PROIBIDO.test("import { anthropometryFiles } from '@/db/schema'"), 'controle positivo do padrão').toBe(true);
  });
});

describe('RN-345 / AF-D74: leitor único do portal', () => {
  it('no portal e em src/app/p, o texto "anthropometry" só aparece em portal/avaliacoes.ts', () => {
    const arquivos = fontes(PORTAL, APP_P);
    expect(arquivos).toContain('src/modules/portal/avaliacoes.ts');
    expect(arquivos.filter((f) => ler(f).includes('anthropometry'))).toEqual(['src/modules/portal/avaliacoes.ts']);
  });

  it('ninguém importa listarAntropometrias (nem lerAvaliacoes, a mesma leitura na transação de quem chama, T7) fora do serviço, da Evolução do painel e das telas do painel', () => {
    const PERMITIDOS = new Set(['src/modules/pacientes/antropometria.ts', 'src/modules/pacientes/evolucao.ts']);
    // a declaração de import (ou de reexportação) que traz listarAntropometrias ou lerAvaliacoes, também em várias linhas;
    // comentário não conta
    const importa = /\b(import|export)\s+(type\s+)?\{[^}]*\b(listarAntropometrias|lerAvaliacoes)\b[^}]*\}\s*from\b/;
    const fora = fontes('src').filter((f) => !PERMITIDOS.has(f) && !f.startsWith('src/app/painel/') && importa.test(ler(f)));
    expect(fora).toEqual([]);
    // controle positivo: a Evolução do painel ainda a usa; a forma em várias linhas também é pega
    expect(importa.test(ler('src/modules/pacientes/evolucao.ts'))).toBe(true);
    expect(importa.test("import {\n  excluirAntropometria,\n  listarAntropometrias,\n} from '@/modules/pacientes/antropometria';")).toBe(true);
    expect(importa.test("import { lerAvaliacoes } from '@/modules/pacientes/antropometria';")).toBe(true);
    expect(importa.test('// como listarAntropometrias hoje')).toBe(false);
  });
});

/**
 * RN-338: a comparação ou o uso direto do valor cru de `metodoComposicao`/`fase` de `anthropometry` (nulos no legado) só nos
 * helpers e no serviço de gravação. Selecionar a coluna é livre. `energy_calcs.fase` (PR 3) fica fora da busca.
 */
const PADROES_RN338: RegExp[] = [/metodoComposicao\s*(===|!==|==|\?\?)/, /eq\(anthropometry\.metodoComposicao/, /eq\(anthropometry\.fase/];
const FASE_CRUA = /\.fase\s*(===|!==)/;
const DE_AVALIACAO = /anthropometry|avaliacao/i;
const DO_GASTO = /energyCalcs|calculo/i;
function violaRn338(linha: string): boolean {
  if (PADROES_RN338.some((r) => r.test(linha))) return true;
  return FASE_CRUA.test(linha) && DE_AVALIACAO.test(linha) && !DO_GASTO.test(linha);
}

describe('RN-338: método e fase só pelos helpers', () => {
  it('o padrão pega as formas cruas e deixa passar os helpers e o gasto (controle)', () => {
    for (const ruim of [
      "if (row.metodoComposicao === 'dobras')",
      'const m = a.metodoComposicao ?? derivar(a)',
      "where(eq(anthropometry.metodoComposicao, 'bioimpedancia'))",
      "where(eq(anthropometry.fase, 'gestante'))",
      "const gestante = avaliacao.fase === 'gestante';",
    ]) {
      expect(violaRn338(ruim), ruim).toBe(true);
    }
    for (const ok of [
      "if (metodoDaAvaliacao(row) === 'dobras')",
      "faseDaAvaliacao(avaliacao, nascimento) === 'gestante'",
      'select({ metodoComposicao: anthropometry.metodoComposicao })',
      "const eer = calculo.fase === 'gestante'",
      "energyCalcs.fase === 'gestante' // avaliacao",
    ]) {
      expect(violaRn338(ok), ok).toBe(false);
    }
  });

  it('nenhum arquivo de src/ (fora de ferramentas-avaliacao.ts e antropometria.ts) compara o valor cru', () => {
    const PERMITIDOS = new Set(['src/modules/pacientes/ferramentas-avaliacao.ts', 'src/modules/pacientes/antropometria.ts']);
    const achados = fontes('src')
      .filter((f) => !PERMITIDOS.has(f))
      .flatMap((f) =>
        ler(f)
          .split('\n')
          .map((linha, i) => ({ linha, i }))
          .filter(({ linha }) => violaRn338(linha))
          .map(({ i }) => `${f}:${i + 1}`),
      );
    expect(achados).toEqual([]);
  });
});
