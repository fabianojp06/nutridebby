import { readFileSync, writeFileSync } from 'node:fs';
import { lerCsv } from '../../src/lib/csv';
import { MEDIDAS_FONTE, sqlSeedMedidas } from '../../src/modules/alimentos/medidas';

// Uso: pnpm seed:medidas [arquivo-da-migration] (padrão: a das medidas da biblioteca; a 0042 nunca é regravada)
const destino = process.argv[2] ?? MEDIDAS_FONTE.migrationBiblioteca;
const todas = lerCsv(readFileSync(MEDIDAS_FONTE.csv, 'utf8')) as Parameters<typeof sqlSeedMedidas>[0];
const linhas = todas.slice(MEDIDAS_FONTE.linhasIniciais);
writeFileSync(destino, sqlSeedMedidas(linhas));
console.log(`${linhas.length} medidas de ${new Set(linhas.map((l) => `${l.taco_id}|${l.usda_id}`)).size} alimentos em ${destino}`);
