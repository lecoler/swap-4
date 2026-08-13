import { describe, expect, it } from 'vitest';
import { writeLocalStorageValue } from '../../src/shared/storage/local-storage-cache-recovery';

const ACCOUNT = '0x1111111111111111111111111111111111111111';

function quotaStorage(initial: Record<string, string>, limit: number): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => Array.from(values.keys())[index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => {
      const size = Array.from(values.entries()).reduce(
        (total, [storedKey, storedValue]) => total + (storedKey === key ? 0 : storedValue.length),
        value.length,
      );
      if (size > limit) throw new DOMException('quota', 'QuotaExceededError');
      values.set(key, value);
    },
  };
}

describe('localStorage cache recovery', () => {
  it('clears unknown keys first and preserves protected project data', () => {
    const storage = quotaStorage({
      'legacy.project.cache': 'x'.repeat(120),
      'w.customTokens.v1': '{}',
      [`w:tx-history:56:${ACCOUNT}`]: '[]',
    }, 20);

    const result = writeLocalStorageValue(storage, 'w.userPreferences.v2', '{}');

    expect(result).toEqual({ ok: true, recovered: true });
    expect(storage.getItem('legacy.project.cache')).toBeNull();
    expect(storage.getItem('w.customTokens.v1')).toBe('{}');
    expect(storage.getItem(`w:tx-history:56:${ACCOUNT}`)).toBe('[]');
  });

  it('reclaims migration/static caches in priority order when unknown cleanup is insufficient', () => {
    const storage = quotaStorage({
      'w.userPreferences.v2': '{}',
      'w.customTokens.v1': '{}',
      'w.staticData.tokenRanking.v2:56': 'x'.repeat(100),
      'w.staticData.banners.v2': 'x'.repeat(80),
      'w.tokenMetadata.v2:56': 'x'.repeat(60),
    }, 165);

    const result = writeLocalStorageValue(storage, 'w.userPreferences.v2', '{"schemaVersion":2}');

    expect(result).toEqual({ ok: true, recovered: true });
    expect(storage.getItem('w.staticData.tokenRanking.v2:56')).toBeNull();
    expect(storage.getItem('w.customTokens.v1')).toBe('{}');
    expect(storage.getItem('w.staticData.banners.v2')).not.toBeNull();
  });
});
