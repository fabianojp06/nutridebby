/** Um bloco da grade de horas (consulta ou bloqueio), em minutos do dia. */
export type Bloco = { id: string; de: number; ate: number };
export type Posicao = { coluna: number; colunas: number };

/** Abaixo disto o bloco fica com a altura mínima da tela (24 px): o encontro entre blocos é medido com ela. */
export const MINUTOS_MINIMOS = 15;

/**
 * Lado a lado o que se encontra no horário (uma consulta e um bloqueio, um pedido e outro): cada bloco fica na primeira
 * coluna livre, e o grupo inteiro divide a largura pelo mesmo número de colunas. O que não encontra nada ocupa tudo.
 */
export function posicoes(blocos: Bloco[]): Map<string, Posicao> {
  const r = new Map<string, Posicao>();
  let grupo: { id: string; coluna: number }[] = [];
  let livres: number[] = []; // o fim do último bloco de cada coluna do grupo
  const fechar = () => {
    for (const g of grupo) r.set(g.id, { coluna: g.coluna, colunas: livres.length });
    grupo = [];
    livres = [];
  };
  for (const b of [...blocos].sort((x, y) => x.de - y.de || y.ate - x.ate)) {
    if (livres.length > 0 && livres.every((fim) => fim <= b.de)) fechar();
    const livre = livres.findIndex((fim) => fim <= b.de);
    const coluna = livre < 0 ? livres.length : livre;
    livres[coluna] = Math.max(b.ate, b.de + MINUTOS_MINIMOS);
    grupo.push({ id: b.id, coluna });
  }
  fechar();
  return r;
}
