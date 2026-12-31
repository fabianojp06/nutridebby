import { mkdirSync, writeFileSync } from 'node:fs';
import { htmlDaFicha, htmlDoPlano } from '../../src/modules/biblioteca/folha';
import { lerBase, lerFichas, lerPlanos } from './arquivos';

// Uso: pnpm biblioteca:folha [pasta-de-saida]
const destino = process.argv[2] ?? '.superpowers/folhas-biblioteca';
const base = lerBase();
const fichas = lerFichas();
const planos = lerPlanos();
mkdirSync(destino, { recursive: true });

let escritas = 0;
const escrever = (nome: string, html: string) => {
  writeFileSync(`${destino}/${nome}.html`, html);
  escritas++;
};
const pular = (arquivo: string, motivo: string) => {
  console.error(`${arquivo}: sem folha (${motivo})`);
  process.exitCode = 1;
};

for (const { arquivo, conteudo: f, erros } of fichas) {
  if (f) escrever(`ficha-${f.tipo}`, htmlDaFicha(f));
  else pular(arquivo, erros.join('; '));
}
for (const { arquivo, conteudo: p, erros } of planos) {
  const ficha = p && fichas.find((f) => f.conteudo?.tipo === p.tipo)?.conteudo;
  if (p && ficha) escrever(p.codigo, htmlDoPlano(p, ficha, base));
  else pular(arquivo, p ? `sem ficha de critérios para "${p.tipo}"` : erros.join('; '));
}
console.log(`${escritas} folha(s) em ${destino}`);
