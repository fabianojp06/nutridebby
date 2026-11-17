import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { lerCsv } from '../../src/lib/csv';
import { sha256DoConjunto, USDA_FONTE, type Conjunto, type TabelasFdc } from '../../src/modules/alimentos/usda';

/** Pasta dos zips do FoodData Central (fora do repositório versionado): `USDA_FONTE_DIR` ou a padrão. */
export const pastaDaUsda = (): string => path.resolve(process.env.USDA_FONTE_DIR ?? USDA_FONTE.pasta);

export const zipsDaUsdaPresentes = (): boolean => USDA_FONTE.conjuntos.every((c) => existsSync(path.join(pastaDaUsda(), c.zip)));

const ARQUIVOS = { food: 'food.csv', foodNutrient: 'food_nutrient.csv', nutrient: 'nutrient.csv', foodCategory: 'food_category.csv' } as const;

/**
 * Lê os zips (dado de terceiro: só lido como texto, nada é executado) e confere o sha256 de cada um com
 * `FONTES.usda.sha256`. Devolve as tabelas de cada conjunto, prontas para `converterUsda`.
 */
export function lerConjuntosDaUsda(): { conjunto: Conjunto; dataType: string; tabelas: TabelasFdc; sha256: string }[] {
  return USDA_FONTE.conjuntos.map((c, i) => {
    const zip = readFileSync(path.join(pastaDaUsda(), c.zip));
    const sha256 = createHash('sha256').update(zip).digest('hex');
    if (sha256 !== sha256DoConjunto(i)) throw new Error(`Zip da USDA diferente do esperado: ${c.zip} (sha256 ${sha256})`);
    const nomes = new Set(Object.values(ARQUIVOS) as string[]);
    const dentro = unzipSync(new Uint8Array(zip), { filter: (f) => nomes.has(path.posix.basename(f.name)) });
    const tabela = (arquivo: string) => {
      const chave = Object.keys(dentro).find((k) => path.posix.basename(k) === arquivo);
      if (!chave) throw new Error(`${arquivo} não está em ${c.zip}`);
      return lerCsv(Buffer.from(dentro[chave]).toString('utf8'));
    };
    const tabelas = Object.fromEntries(Object.entries(ARQUIVOS).map(([k, arquivo]) => [k, tabela(arquivo)])) as TabelasFdc;
    return { conjunto: c.conjunto, dataType: c.dataType, tabelas, sha256 };
  });
}
