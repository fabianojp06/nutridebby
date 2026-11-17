/**
 * Plano 21 (AF-D34, CS-331): o único jeito de ligar `validada` ou trocar `versao` de uma fórmula nos testes (T2, T3, T4, T10).
 * Troca os campos do item da lista (`Object.assign`) e restaura os valores de antes num `finally`, também quando `fn` lança.
 * As listas (`PROTOCOLOS`, `[WELTMAN]`, `[FRACIONAMENTO]`, `FORMULAS`…) são `readonly` só no tipo — nunca `Object.freeze`.
 * Item inexistente lança (um teste que liga um id errado não passa em silêncio). Item sem `id` (os motivos de `FATORES_INJURIA`,
 * T9) é achado pelo `codigo`.
 */
export async function comItem<T extends { validada: boolean; versao?: number } & ({ id: string } | { codigo: string })>(
  lista: readonly T[],
  id: string,
  troca: Partial<T>,
  fn: () => Promise<void> | void,
): Promise<void> {
  const item = lista.find((i) => ('id' in i ? i.id : i.codigo) === id);
  if (!item) throw new Error(`comItem: item ${id} não existe na lista`);
  const antes = Object.fromEntries(Object.keys(troca).map((k) => [k, item[k as keyof T]])) as Partial<T>;
  Object.assign(item, troca);
  try {
    await fn();
  } finally {
    Object.assign(item, antes);
  }
}
