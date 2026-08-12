import { describe, expect, it } from 'vitest';
import { removeObsoleteLocalStorageCaches } from '../../src/shared/storage/local-storage-cache-recovery';

function memoryStorage(initial: Record<string, string>): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => Array.from(values.keys())[index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value),
  };
}

describe('localStorage cache recovery', () => {
  it('removes obsolete cache generations while preserving current and user-owned data', () => {
    const storage = memoryStorage({
      'routefi.backendTokens.v1': '{}',
      'w.staticData.banners.v1:/old': '{}',
      'w.staticData.tokenList.v1:/old': '{}',
      'w.staticData.tokenRanking.v1:/old': '{}',
      'w.staticData.announcements.v1:/old': '{}',
      'w.tokenMetadata.v1:56:0xabc': '{}',
      'momoswap.tokenMetadata.v1:56:0xabc': '{}',
      'w.staticData.tokenList.v2:56': '{}',
      'w.userPreferences.v2': '{}',
      'w.customTokens.v1': '{}',
      'w:tx-history:56:0xabc': '[]',
    });

    expect(removeObsoleteLocalStorageCaches(storage)).toBe(7);
    expect(storage.getItem('routefi.backendTokens.v1')).toBeNull();
    expect(storage.getItem('w.staticData.tokenList.v2:56')).toBe('{}');
    expect(storage.getItem('w.userPreferences.v2')).toBe('{}');
    expect(storage.getItem('w.customTokens.v1')).toBe('{}');
    expect(storage.getItem('w:tx-history:56:0xabc')).toBe('[]');
  });
});
