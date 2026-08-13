import type { StorageWriteFailureReason } from '../../../shared/storage/local-storage-cache-recovery';
import { writeLocalStorageValue } from '../../../shared/storage/local-storage-cache-recovery';
import { SOLANA_CHAIN_ID } from './config';
import type { SolanaToken } from './types';

const STORAGE_KEY = 'w.solana.customTokens.v1';
type StoredSolanaTokens = Record<string, SolanaToken[]>;

export type SolanaCustomTokenWriteResult =
  | { ok: true; recovered: boolean; tokens: SolanaToken[] }
  | { ok: false; reason: StorageWriteFailureReason; tokens: SolanaToken[] };

export function writeSolanaCustomTokens(
  storage: Storage,
  account: string,
  tokens: SolanaToken[],
): SolanaCustomTokenWriteResult {
  const key = `${SOLANA_CHAIN_ID}:${account}`;
  let all: StoredSolanaTokens = {};
  try {
    all = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}') as StoredSolanaTokens;
  } catch {
    // Corrupted custom-token data is replaced by the current account list.
  }
  const current = all[key] ?? [];
  all[key] = tokens.map((token) => ({ ...token, imported: true }));
  const result = writeLocalStorageValue(storage, STORAGE_KEY, JSON.stringify(all));
  return result.ok ? { ...result, tokens: all[key] } : { ...result, tokens: current };
}
