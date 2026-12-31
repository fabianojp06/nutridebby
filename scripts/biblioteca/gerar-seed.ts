import { writeFileSync } from 'node:fs';
import { aprovacaoValida, conferirPlano, sqlSeedBiblioteca } from '../../src/modules/biblioteca/conferencia';
import type { PlanoConteudo } from '../../src/modules/biblioteca/ficha';
import { lerBase, lerFichas, lerPlanos } from './arquivos';

// Uso: pnpm seed:biblioteca <arquivo-da-migration> [--primeira]
// A migration é criada antes com `pnpm drizzle-kit generate --custom --name seed_biblioteca`.
// `--primeira`: a biblioteca ainda não tem carga; exige pelo menos 10 planos aprovados.
const MINIMO_NA_PRIMEIRA_CARGA = 10;
const argumentos = process.argv.slice(2);
const primeira = argumentos.includes('--primeira');
const destino = argumentos.find((a) => !a.startsWith('--'));
if (!destino) throw new Error('Informe o arquivo da migration custom seed_biblioteca');

const base = lerBase();
const fichas = lerFichas();
const aprovados: PlanoConteudo[] = [];
const problemas: string[] = [];
for (const { arquivo, conteudo: p, erros } of lerPlanos()) {
  if (!p) problemas.push(`${arquivo}: ${erros.join('; ')}`);
  else if (!aprovacaoValida(p)) console.log(`${p.codigo}: fora da carga (sem aprovação válida)`);
  else {
    const ficha = fichas.find((f) => f.conteudo?.tipo === p.tipo)?.conteudo;
    if (!ficha || !aprovacaoValida(ficha)) problemas.push(`${p.codigo}: a ficha de critérios "${p.tipo}" não tem aprovação válida`);
    else {
      const r = conferirPlano(p, ficha, base);
      if (r.erros.length) problemas.push(`${p.codigo}: ${r.erros.join('; ')}`);
      else aprovados.push(p);
    }
  }
}
if (problemas.length) throw new Error(`Carga não gerada:\n${problemas.join('\n')}`);
if (primeira && aprovados.length < MINIMO_NA_PRIMEIRA_CARGA) {
  throw new Error(`A primeira carga precisa de ${MINIMO_NA_PRIMEIRA_CARGA} planos aprovados (há ${aprovados.length})`);
}
writeFileSync(destino, sqlSeedBiblioteca(aprovados));
console.log(`${aprovados.length} plano(s) da biblioteca em ${destino}`);
