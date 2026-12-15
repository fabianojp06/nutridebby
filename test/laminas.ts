import { LIMITE_DO_TEXTO, LIMITES_LAMINA, maxItensDe, maxLinhasDe, valoresPadrao, type ModeloDeLamina } from '@/modules/conteudo/lamina-modelos';
import { validarLamina } from '@/modules/conteudo/lamina-validacao';

/** Texto de exatamente `n` caracteres, com palavras de verdade (acentos inclusive), sem espaço nas pontas. */
export function frase(n: number, base = 'Prefira alimentação variada, com legumes, verduras, frutas da estação e água ao longo do dia; coma com calma e atenção. '): string {
  let t = '';
  while (t.length < n) t += base;
  t = t.slice(0, n);
  return t.trimEnd().padEnd(n, 'a').replace(/^\s/, 'A');
}

/** Texto de `n` caracteres só com a letra mais larga da Helvetica, em palavras (o pior caso que não é texto de verdade). */
export const larga = (n: number) => frase(n, 'WWWWWWWWWW ');

/** Os valores do formulário do modelo com TODO campo no limite (itens e linhas no máximo), com o gerador de texto dado. */
export function valoresNoLimite(m: ModeloDeLamina, t: (n: number) => string = frase): Record<string, unknown> {
  const v: Record<string, unknown> = {};
  for (const b of m.blocos) {
    if (b.tipo === 'titulo' || b.tipo === 'subtitulo' || b.tipo === 'paragrafo' || b.tipo === 'rodape') v[b.id] = { texto: t(LIMITE_DO_TEXTO[b.tipo]) };
    else if (b.tipo === 'lista') v[b.id] = { titulo: t(LIMITES_LAMINA.listaTitulo), itens: Array.from({ length: maxItensDe(b) }, () => t(LIMITES_LAMINA.item)) };
    else if (b.tipo === 'destaque') v[b.id] = { titulo: t(LIMITES_LAMINA.destaqueTitulo), texto: t(LIMITES_LAMINA.destaqueTexto) };
    else if (b.tipo === 'tabela')
      v[b.id] = { cabecalho: b.padrao.cabecalho.map(() => t(LIMITES_LAMINA.cabecalho)), linhas: Array.from({ length: maxLinhasDe(b) }, () => b.padrao.cabecalho.map(() => t(LIMITES_LAMINA.celula))) };
    else if (b.tipo === 'grade') v[b.id] = { colunas: b.padrao.colunas, linhas: Array.from({ length: maxLinhasDe(b) }, () => ({ rotulo: t(LIMITES_LAMINA.rotuloGrade), celulas: b.padrao.colunas.map(() => t(LIMITES_LAMINA.celulaGrade)) })) };
    else if (b.tipo === 'quadro') v[b.id] = { cabecalho: b.padrao.cabecalho.map(() => t(LIMITES_LAMINA.cabecalho)), linhas: b.padrao.linhas };
    else if (b.tipo === 'anotacoes') v[b.id] = { titulo: t(LIMITES_LAMINA.listaTitulo), linhas: b.padrao.linhas };
  }
  return v;
}

/** A lâmina validada (lança se não validar: é para montar cenários). */
export function laminaDe(m: ModeloDeLamina, blocos: Record<string, unknown> = valoresPadrao(m)) {
  const r = validarLamina(m, { blocos });
  if (!r.ok) throw new Error(`lâmina inválida: ${JSON.stringify(r.erros)}`);
  return r.lamina;
}

export const marcaDeTeste = (o: Partial<{ nome: string; nutricionista: string | null; crn: string | null; cor: string; logo: Buffer | null }> = {}) => ({
  nome: 'Consultório Debby',
  nutricionista: 'Débora Silva',
  crn: 'CRN-4 12345',
  cor: '#1d6b5a',
  logo: null,
  ...o,
});
