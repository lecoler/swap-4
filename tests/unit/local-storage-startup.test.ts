import { describe, expect, it, vi } from 'vitest';
import { listReclaimableLocalStorageKeys, runLocalStorageStartupMaintenance } from '../../src/shared/storage/local-storage-startup';

function memoryStorage(initial: Record<string, string>, probeLimit = Number.POSITIVE_INFINITY): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    clear: vi.fn(() => values.clear()),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => Array.from(values.keys())[index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => {
      const currentSize = Array.from(values.entries()).reduce(
        (total, [storedKey, storedValue]) => total + (storedKey === key ? 0 : storedValue.length),
        value.length,
      );
      if (currentSize > probeLimit) throw new DOMException('quota', 'QuotaExceededError');
      values.set(key, value);
    },
  };
}

describe('startup localStorage maintenance', () => {
  it('cleans retired static keys without reading their contents or protected records', () => {
    const storage = memoryStorage({
      'w.staticData.announcements.v1': '{broken',
      'w.staticData.tokenList.v2:56': 'x'.repeat(100_000),
      'w.staticData.tokenRanking.v2:-1': '{broken',
      'w.customTokens.v1': 'personal tokens',
      'w.solana.customTokens.v1': 'personal mints',
      'w:tx-history:56:0x1111111111111111111111111111111111111111': 'history',
      'w.unifiedSubmission.v1:56:0x1111111111111111111111111111111111111111': 'pending',
      'w.staticData.banners.v2': 'banner cache',
    });
    const read = vi.spyOn(storage, 'getItem');
    expect(runLocalStorageStartupMaintenance(storage).removedUnknownKeys).toBe(3);
    expect(listReclaimableLocalStorageKeys(storage)).toEqual(['w.staticData.banners.v2']);
    expect(read.mock.calls.map(([key]) => key)).toEqual(['w.userPreferences.v2', 'w.staticData.banners.v2']);
    expect(storage.length).toBe(5);
    expect(storage.clear).not.toHaveBeenCalled();
  });

  it('uses the current-project allowlist without calling clear()', () => {
    const storage = memoryStorage({
      'w.userPreferences.v2': '{}',
      'w.customTokens.v1': '{}',
      'old-app-cache': 'large',
      'w.oldProjectKey.v9': 'large',
    });

    const result = runLocalStorageStartupMaintenance(storage);

    expect(result).toEqual({ removedUnknownKeys: 2, removedReclaimableKeys: 0, writable: true });
    expect(JSON.parse(storage.getItem('w.userPreferences.v2') ?? '')).toEqual({
      schemaVersion: 2,
      appearance: {},
      navigation: {},
      swap: {},
      ui: {},
      chainSettings: {},
      walletHints: {},
    });
    expect(storage.getItem('w.customTokens.v1')).toBe('{}');
    expect(storage.getItem('old-app-cache')).toBeNull();
    expect(storage.clear).not.toHaveBeenCalled();
  });

  it('reclaims disposable caches until a write probe succeeds and preserves protected state', () => {
    const storage = memoryStorage({
      'w.userPreferences.v2': '{}',
      'w.customTokens.v1': '{}',
      'w.staticData.tokenRanking.v2:56': 'x'.repeat(100),
      'w.staticData.banners.v2': 'x'.repeat(80),
    }, 20);

    const result = runLocalStorageStartupMaintenance(storage);

    expect(result).toEqual({ removedUnknownKeys: 1, removedReclaimableKeys: 1, writable: true });
    expect(storage.getItem('w.userPreferences.v2')).toBe('{}');
    expect(storage.getItem('w.customTokens.v1')).toBe('{}');
  });
});
