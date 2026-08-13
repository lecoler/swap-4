import type { Token } from '../routefi/types';
import { LOCAL_STORAGE_KEYS } from '../../../../shared/storage/local-storage-keys';
import {
  writeLocalStorageValue,
  type StorageWriteFailureReason,
} from '../../../../shared/storage/local-storage-cache-recovery';

const STORAGE_KEY = LOCAL_STORAGE_KEYS.evmCustomTokens;

type StoredTokens = Record<string, Token[]>;

export type CustomTokenWriteResult =
  | { ok: true; recovered: boolean; tokens: Token[] }
  | { ok: false; reason: StorageWriteFailureReason; tokens: Token[] };

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

function readAll(target = storage()): StoredTokens {
  try {
    const raw = target?.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as StoredTokens;
  } catch {
    return {};
  }
}

function writeAll(
  target: Storage | null,
  tokens: StoredTokens,
  chainKey: string,
  current: Token[],
): CustomTokenWriteResult {
  if (!target) return { ok: false, reason: 'unavailable', tokens: current };
  const result = writeLocalStorageValue(target, STORAGE_KEY, JSON.stringify(tokens));
  return result.ok
    ? { ...result, tokens: tokens[chainKey] ?? [] }
    : { ...result, tokens: current };
}

export function getCustomTokens(chainId: number): Token[] {
  return readAll()[String(chainId)] ?? [];
}

export function saveCustomToken(token: Token, target = storage()): CustomTokenWriteResult {
  const all = readAll(target);
  const chainKey = String(token.chainId);
  const list = all[chainKey] ?? [];
  const without = list.filter((item) => item.address.toLowerCase() !== token.address.toLowerCase());
  all[chainKey] = [{ ...token, imported: true, importedAt: Date.now() }, ...without];
  if (!target) return { ok: false, reason: 'unavailable', tokens: list };
  const result = writeLocalStorageValue(target, STORAGE_KEY, JSON.stringify(all));
  return result.ok ? { ...result, tokens: all[chainKey] } : { ...result, tokens: list };
}

export function removeCustomToken(chainId: number, address: string, target = storage()): CustomTokenWriteResult {
  const all = readAll(target);
  const chainKey = String(chainId);
  const current = all[chainKey] ?? [];
  all[chainKey] = current.filter(
    (item) => item.address.toLowerCase() !== address.toLowerCase(),
  );
  if (!target) return { ok: false, reason: 'unavailable', tokens: current };
  const result = writeLocalStorageValue(target, STORAGE_KEY, JSON.stringify(all));
  return result.ok ? { ...result, tokens: all[chainKey] } : { ...result, tokens: current };
}

export function clearCustomTokens(chainId: number, target = storage()): CustomTokenWriteResult {
  const all = readAll(target);
  const chainKey = String(chainId);
  const current = all[chainKey] ?? [];
  all[chainKey] = [];
  return writeAll(target, all, chainKey, current);
}

export function mergeTokens(baseTokens: Token[], customTokens: Token[]): Token[] {
  const map = new Map<string, Token>();
  for (const token of baseTokens) map.set(token.address.toLowerCase(), token);
  for (const token of customTokens) {
    if (!map.has(token.address.toLowerCase())) map.set(token.address.toLowerCase(), token);
  }
  return [...map.values()];
}
