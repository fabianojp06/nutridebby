import { readFileSync, writeFileSync } from 'node:fs';
import { lerCsv } from '../../src/lib/csv';
import { deCsvAlimento, sqlSeedUsda, USDA_FONTE } from '../../src/modules/alimentos/usda';

// Uso: pnpm seed:usda <migration> [<migration da parte 2> …] — as migrations custom `seed_usda` criadas antes com
// `pnpm drizzle-kit generate --custom --name seed_usda` (uma por parte, RNF-231: cada parte abaixo de 10 MB).
const destinos = process.argv.slice(2);
if (!destinos.length) throw new Error('Informe o arquivo da migration custom seed_usda');
const registros = lerCsv(readFileSync(USDA_FONTE.alimentos, 'utf8')).map(deCsvAlimento);
const partes = sqlSeedUsda(registros);
if (partes.length !== destinos.length) throw new Error(`O seed tem ${partes.length} parte(s); informe ${partes.length} migration(s)`);
partes.forEach((p, i) => writeFileSync(destinos[i], p));
console.log(`${registros.length} alimentos da USDA em ${destinos.join(', ')} (${partes.map((p) => `${(Buffer.byteLength(p) / 1048576).toFixed(1)} MB`).join(', ')})`);
