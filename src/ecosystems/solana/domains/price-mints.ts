import { normalizeSolanaMintForApi } from './address';

export function normalizeSolanaPriceMint(mint: string): string {
  return normalizeSolanaMintForApi(mint);
}

export function getSolanaPriceMints(mints: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const mint of mints) {
    const normalized = normalizeSolanaPriceMint(mint);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}
