import { writeFileSync } from 'node:fs';
import { sqlSeedBiblioteca } from '../../src/modules/biblioteca/conferencia';
import { selecionarParaCarga, temCargaAnterior } from '../../src/modules/biblioteca/selecao';
import { lerBase, lerFichas, lerMigrations, lerPlanos } from './arquivos';

// Uso: pnpm seed:biblioteca <arquivo-da-migration> [--primeira]
// A migration é criada antes com `pnpm drizzle-kit generate --custom --name seed_biblioteca`.
// Sem carga anterior em drizzle/ (ou com `--primeira`), exige pelo menos 10 planos aprovados.
const argumentos = process.argv.slice(2);
const destino = argumentos.find((a) => !a.startsWith('--'));
if (!destino) throw new Error('Informe o arquivo da migration custom seed_biblioteca');

const { aprovados, fora } = selecionarParaCarga(lerPlanos(), lerFichas(), lerBase(), {
  primeira: argumentos.includes('--primeira'),
  temCargaAnterior: temCargaAnterior(lerMigrations(), destino),
});
for (const codigo of fora) console.log(`${codigo}: fora da carga (sem aprovação válida)`);
writeFileSync(destino, sqlSeedBiblioteca(aprovados));
console.log(`${aprovados.length} plano(s) da biblioteca em ${destino}`);
