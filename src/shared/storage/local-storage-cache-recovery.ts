import {
  listReclaimableLocalStorageKeys,
  removeNonProjectLocalStorageKeys,
  type MutableStorage,
} from './local-storage-startup';
import { LOCAL_STORAGE_KEYS } from './local-storage-keys';
import { compactSerializedUserPreferences } from '../preferences/user-preferences-compaction';

export type StorageWriteFailureReason = 'quota' | 'unavailable' | 'security' | 'unknown';

export type StorageWriteResult =
  | { ok: true; recovered: boolean }
  | { ok: false; reason: StorageWriteFailureReason };

export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; name?: unknown };
  return candidate.name === 'QuotaExceededError'
    || candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || candidate.code === 22
    || candidate.code === 1014;
}

function failureReason(error: unknown): StorageWriteFailureReason {
  if (isQuotaExceededError(error)) return 'quota';
  if (!error || typeof error !== 'object') return 'unknown';
  const name = (error as { name?: unknown }).name;
  if (name === 'SecurityError') return 'security';
  if (name === 'InvalidStateError' || name === 'NotSupportedError') return 'unavailable';
  return 'unknown';
}

function tryWrite(storage: MutableStorage, key: string, value: string): StorageWriteResult {
  try {
    storage.setItem(key, value);
    return { ok: true, recovered: false };
  } catch (error) {
    return { ok: false, reason: failureReason(error) };
  }
}

export function writeLocalStorageValue(
  storage: MutableStorage,
  key: string,
  value: string,
): StorageWriteResult {
  const initial = tryWrite(storage, key, value);
  if (initial.ok || initial.reason !== 'quota') return initial;

  removeNonProjectLocalStorageKeys(storage);
  const afterUnknownCleanup = tryWrite(storage, key, value);
  if (afterUnknownCleanup.ok) return { ok: true, recovered: true };
  if (afterUnknownCleanup.reason !== 'quota') return afterUnknownCleanup;

  for (const candidate of listReclaimableLocalStorageKeys(storage, key)) {
    try {
      storage.removeItem(candidate);
    } catch {
      continue;
    }
    const retry = tryWrite(storage, key, value);
    if (retry.ok) return { ok: true, recovered: true };
    if (retry.reason !== 'quota') return retry;
  }
  return { ok: false, reason: 'quota' };
}

export function retryLocalStorageWriteAfterCacheCleanup(
  storage: MutableStorage,
  key: string,
  value: string,
): boolean {
  return writeLocalStorageValue(storage, key, value).ok;
}

export function recoverUserPreferencesWrite(
  storage: MutableStorage,
  serializedPreferences: string,
  error: unknown,
): StorageWriteResult {
  if (!isQuotaExceededError(error)) return { ok: false, reason: failureReason(error) };
  return writeLocalStorageValue(
    storage,
    LOCAL_STORAGE_KEYS.userPreferences,
    compactSerializedUserPreferences(serializedPreferences),
  );
}
