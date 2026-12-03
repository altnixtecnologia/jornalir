/**
 * Executa `fn` sobre `items` com no máximo `limit` chamadas simultâneas, devolvendo os resultados NA ORDEM dos itens
 * (a posição do resultado é a do item, nunca a ordem de término). `shouldStart` é consultado antes de iniciar cada item:
 * devolvendo false (falha anterior, tempo da etapa esgotado), nenhum item novo começa e os já iniciados terminam; os
 * não iniciados ficam `undefined`.
 */
export async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  shouldStart: () => boolean = () => true,
): Promise<Array<R | undefined>> {
  const out: Array<R | undefined> = new Array(items.length).fill(undefined);
  let next = 0;
  const workers = Math.max(1, Math.min(Math.floor(limit) || 1, items.length));
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < items.length && shouldStart()) {
      const index = next++;
      out[index] = await fn(items[index], index);
    }
  }));
  return out;
}
