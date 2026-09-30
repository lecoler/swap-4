/** Bound display labels without changing the token's original metadata. */
export function formatTokenSymbol(symbol: string): string {
  const characters = Array.from(symbol);
  return characters.length > 10 ? `${characters.slice(0, 9).join('')}…` : symbol;
}
