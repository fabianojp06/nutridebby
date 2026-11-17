/**
 * Plano 21 (AF-D65, RNF-335): semáforo do processo com espera limitada — no máximo `max` ao mesmo tempo; quem chega depois
 * espera na fila, na ordem de chegada, até `esperaMs`. `entrar` devolve a função de sair (idempotente: chamar duas vezes não
 * abre uma vaga a mais) ou `null` quando a espera passou do prazo. Quem sai passa a vaga direto para o primeiro da fila, sem
 * que um recém-chegado a tome no meio. Sem estado fora do processo: cada instância do Node conta as suas.
 */
export function criarSemaforo(max: number): { entrar(esperaMs: number): Promise<(() => void) | null> } {
  let ocupadas = 0;
  const fila: ((sair: () => void) => void)[] = [];

  const saida = (): (() => void) => {
    let saiu = false;
    return () => {
      if (saiu) return;
      saiu = true;
      const proximo = fila.shift();
      if (proximo) proximo(saida());
      else ocupadas--;
    };
  };

  return {
    entrar(esperaMs: number) {
      if (ocupadas < max) {
        ocupadas++;
        return Promise.resolve(saida());
      }
      return new Promise((resolve) => {
        const naFila = (sair: () => void) => {
          clearTimeout(prazo);
          resolve(sair);
        };
        const prazo = setTimeout(() => {
          const i = fila.indexOf(naFila);
          if (i >= 0) fila.splice(i, 1);
          resolve(null);
        }, esperaMs);
        fila.push(naFila);
      });
    },
  };
}
