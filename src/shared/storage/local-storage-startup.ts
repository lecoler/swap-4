import { compactSerializedUserPreferences } from '../preferences/user-preferences-compaction';
import { classifyProjectLocalStorageKey } from './local-storage-key-registry';
import { LOCAL_STORAGE_KEYS } from './local-storage-keys';

export type MutableStorage = Pick<Storage, 'getItem' | 'key' | 'removeItem' | 'setItem'>
  & Pick<Storage, 'length'>;

const STORAGE_PROBE_KEY = 'w.storageProbe.v1';

function storageKeys(storage: MutableStorage): string[] {
  const keys: string[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null) keys.push(key);
    }
  } catch {
    return [];
  }
  return keys;
}

function removeKey(storage: MutableStorage, key: string): boolean {
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function removeNonProjectLocalStorageKeys(storage: MutableStorage): number {
  let removed = 0;
  for (const key of storageKeys(storage)) {
    if (classifyProjectLocalStorageKey(key) || !removeKey(storage, key)) continue;
    removed += 1;
  }
  return removed;
}

export function listReclaimableLocalStorageKeys(
  storage: MutableStorage,
  protectedKey?: string,
): string[] {
  return storageKeys(storage)
    .filter((key) => key !== protectedKey)
    .map((key) => ({
      key,
      info: classifyProjectLocalStorageKey(key),
    }))
    .filter((candidate) => candidate.info?.retention === 'reclaimable')
    .map((candidate) => ({
      ...candidate,
      size: (() => {
        try {
          return storage.getItem(candidate.key)?.length ?? 0;
        } catch {
          return 0;
        }
      })(),
    }))
    .sort((left, right) => (left.info?.reclaimPriority ?? Number.MAX_SAFE_INTEGER)
      - (right.info?.reclaimPriority ?? Number.MAX_SAFE_INTEGER)
      || right.size - left.size)
    .map((candidate) => candidate.key);
}

export function probeLocalStorageWrite(storage: MutableStorage): boolean {
  try {
    storage.removeItem(STORAGE_PROBE_KEY);
    storage.setItem(STORAGE_PROBE_KEY, '1');
    storage.removeItem(STORAGE_PROBE_KEY);
    return true;
  } catch {
    try {
      storage.removeItem(STORAGE_PROBE_KEY);
    } catch {
      // Storage may be completely unavailable.
    }
    return false;
  }
}

export interface LocalStorageStartupResult {
  removedUnknownKeys: number;
  removedReclaimableKeys: number;
  writable: boolean;
}

export function runLocalStorageStartupMaintenance(storage: MutableStorage): LocalStorageStartupResult {
  const removedUnknownKeys = removeNonProjectLocalStorageKeys(storage);
  try {
    const rawPreferences = storage.getItem(LOCAL_STORAGE_KEYS.userPreferences);
    if (rawPreferences) {
      const compactPreferences = compactSerializedUserPreferences(rawPreferences);
      if (compactPreferences !== rawPreferences) {
        storage.setItem(LOCAL_STORAGE_KEYS.userPreferences, compactPreferences);
      }
    }
  } catch {
    // Quota recovery below can still reclaim disposable data if compaction fails.
  }
  if (probeLocalStorageWrite(storage)) {
    return { removedUnknownKeys, removedReclaimableKeys: 0, writable: true };
  }

  let removedReclaimableKeys = 0;
  for (const key of listReclaimableLocalStorageKeys(storage)) {
    if (!removeKey(storage, key)) continue;
    removedReclaimableKeys += 1;
    if (probeLocalStorageWrite(storage)) {
      return { removedUnknownKeys, removedReclaimableKeys, writable: true };
    }
  }
  return { removedUnknownKeys, removedReclaimableKeys, writable: false };
}
