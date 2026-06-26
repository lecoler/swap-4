import type { Token } from '../routefi/types';

const STORAGE_KEY = 'routefi.customTokens.v1';

type StoredTokens = Record<string, Token[]>;

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

function readAll(): StoredTokens {
  const raw = storage()?.getItem(STORAGE_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as StoredTokens;
  } catch {
    return {};
  }
}

function writeAll(tokens: StoredTokens): void {
  storage()?.setItem(STORAGE_KEY, JSON.stringify(tokens));
}

export function getCustomTokens(chainId: number): Token[] {
  return readAll()[String(chainId)] ?? [];
}

export function saveCustomToken(token: Token): Token[] {
  const all = readAll();
  const chainKey = String(token.chainId);
  const list = all[chainKey] ?? [];
  const without = list.filter((item) => item.address.toLowerCase() !== token.address.toLowerCase());
  all[chainKey] = [{ ...token, imported: true, importedAt: Date.now() }, ...without];
  writeAll(all);
  return all[chainKey];
}

export function removeCustomToken(chainId: number, address: string): Token[] {
  const all = readAll();
  const chainKey = String(chainId);
  all[chainKey] = (all[chainKey] ?? []).filter(
    (item) => item.address.toLowerCase() !== address.toLowerCase(),
  );
  writeAll(all);
  return all[chainKey];
}

export function clearCustomTokens(chainId: number): void {
  const all = readAll();
  all[String(chainId)] = [];
  writeAll(all);
}

export function mergeTokens(backendTokens: Token[], customTokens: Token[]): Token[] {
  const map = new Map<string, Token>();
  for (const token of backendTokens) map.set(token.address.toLowerCase(), token);
  for (const token of customTokens) {
    if (!map.has(token.address.toLowerCase())) map.set(token.address.toLowerCase(), token);
  }
  return [...map.values()];
}
