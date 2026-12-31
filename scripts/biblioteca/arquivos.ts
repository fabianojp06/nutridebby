/** Leitura de `conteudo/biblioteca/` e dos seeds, a partir da raiz do repositório. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { montarBase, type BaseDeAlimentos } from '../../src/modules/biblioteca/base';
import type { FichaDeCriterios, PlanoConteudo } from '../../src/modules/biblioteca/ficha';
import { errosDeFormato, schemaFicha, schemaPlano } from '../../src/modules/biblioteca/formato';
import type { Arquivo } from '../../src/modules/biblioteca/selecao';

const PASTA = 'conteudo/biblioteca';

const json = (arquivo: string): unknown => {
  try {
    return JSON.parse(readFileSync(arquivo, 'utf8'));
  } catch (e) {
    throw new Error(`${arquivo}: ${(e as Error).message}`);
  }
};

export function lerBase(): BaseDeAlimentos {
  const ler = (f: string) => readFileSync(f, 'utf8');
  return montarBase({
    taco: ler('seeds/taco-4ed.csv'),
    usda: ler('seeds/usda-alimentos.csv'),
    medidas: ler('seeds/medidas-ibge.csv'),
    alergenicos: json(`${PASTA}/alergenicos.json`) as Record<string, string[]>,
  });
}

/** As migrations do Drizzle, para saber se já houve carga. */
export const lerMigrations = () =>
  readdirSync('drizzle')
    .filter((f) => f.endsWith('.sql'))
    .map((f) => ({ arquivo: `drizzle/${f}`, conteudo: readFileSync(`drizzle/${f}`, 'utf8') }));

/** O nome do arquivo é o código do plano ou o tipo da ficha. */

function lerPasta<T>(pasta: string, schema: typeof schemaPlano | typeof schemaFicha, campo: 'codigo' | 'tipo'): Arquivo<T>[] {
  const dir = `${PASTA}/${pasta}`;
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const arquivo = `${dir}/${f}`;
      const bruto = json(arquivo) as Record<string, unknown>;
      const erros = errosDeFormato(schema.safeParse(bruto));
      if (!erros.length && `${bruto[campo]}.json` !== f) erros.push(`O nome do arquivo deve ser ${bruto[campo]}.json`);
      return { arquivo, conteudo: erros.length ? null : (bruto as T), erros };
    });
}

export const lerPlanos = () => lerPasta<PlanoConteudo>('planos', schemaPlano, 'codigo');
export const lerFichas = () => lerPasta<FichaDeCriterios>('criterios', schemaFicha, 'tipo');
