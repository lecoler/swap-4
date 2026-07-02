import { SOLANA_CHAIN_ID } from './config';
import type { SolanaToken } from './types';

const STORAGE_KEY = 'w.solana.customTokens.v1';

type StoredSolanaTokens = Record<string, SolanaToken[]>;

function storageKey(account: string): string {
  return `${SOLANA_CHAIN_ID}:${account}`;
}

function readAll(storage: Pick<Storage, 'getItem'>): StoredSolanaTokens {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as StoredSolanaTokens;
  } catch {
    return {};
  }
}

export function readSolanaCustomTokens(storage: Pick<Storage, 'getItem'>, account: string): SolanaToken[] {
  return readAll(storage)[storageKey(account)] ?? [];
}

export function writeSolanaCustomTokens(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  account: string,
  tokens: SolanaToken[],
): SolanaToken[] {
  const all = readAll(storage);
  all[storageKey(account)] = tokens.map((token) => ({ ...token, imported: true }));
  storage.setItem(STORAGE_KEY, JSON.stringify(all));
  return all[storageKey(account)];
}
