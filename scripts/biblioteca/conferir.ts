import { chaveDoAlimento } from '../../src/modules/biblioteca/base';
import { aprovacaoValida, conferirPlano } from '../../src/modules/biblioteca/conferencia';
import { lerBase, lerFichas, lerPlanos } from './arquivos';

// Uso: pnpm biblioteca:conferir [--sem-medida]
const base = lerBase();
const fichas = lerFichas();
const planos = lerPlanos();
let falhou = false;

const relatar = (arquivo: string, aprovado: boolean, erros: string[], avisos: string[] = []) => {
  console.log(`${arquivo}: ${erros.length ? `${erros.length} erro(s)` : 'sem erros'}; aprovação ${aprovado ? 'válida' : 'pendente'}`);
  for (const e of erros) console.log(`  ERRO   ${e}`);
  for (const a of avisos) console.log(`  AVISO  ${a}`);
  if (erros.length) falhou = true;
};

for (const f of fichas) relatar(f.arquivo, !!f.conteudo && aprovacaoValida(f.conteudo), f.erros);
for (const { arquivo, conteudo: p, erros } of planos) {
  if (!p) {
    relatar(arquivo, false, erros);
    continue;
  }
  const ficha = fichas.find((f) => f.conteudo?.tipo === p.tipo)?.conteudo;
  const r = ficha ? conferirPlano(p, ficha, base) : { erros: [`Sem ficha de critérios válida para o tipo "${p.tipo}"`], avisos: [] };
  relatar(arquivo, aprovacaoValida(p), r.erros, r.avisos);
}
if (!planos.length) console.log('Nenhum plano em conteudo/biblioteca/planos.');

if (process.argv.includes('--sem-medida')) {
  const usados = new Set(
    planos.flatMap((p) => p.conteudo?.refeicoes.flatMap((r) => r.itens.flatMap((i) => [i, ...i.substituicoes].map((x) => chaveDoAlimento(x.alimento)))) ?? []),
  );
  const sem = [...usados].filter((c) => !base.get(c)?.medidas.length).sort();
  console.log(`Alimentos sem medida caseira: ${sem.length}`);
  for (const c of sem) console.log(`  ${c}  ${base.get(c)?.nome ?? '(desconhecido)'}`);
}

if (falhou) process.exitCode = 1;
