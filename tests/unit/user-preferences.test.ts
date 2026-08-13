import { describe, expect, it, vi } from 'vitest';
import {
  USER_PREFERENCES_STORAGE_KEY,
  readUserPreferences,
  updateUserPreferences,
} from '../../src/shared/preferences/user-preferences';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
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

describe('user preferences', () => {
  it('merges independent preference updates without replacing sibling sections', () => {
    const storage = memoryStorage();
    updateUserPreferences((preferences) => {
      preferences.appearance.theme = 'dark';
    }, storage);
    updateUserPreferences((preferences) => {
      preferences.swap.autoSlippageEnabled = false;
    }, storage);

    expect(readUserPreferences(storage)).toMatchObject({
      appearance: { theme: 'dark' },
      swap: { autoSlippageEnabled: false },
    });
    expect(storage.length).toBe(1);
  });

  it('removes disposable caches and retries after a quota error without deleting user data', async () => {
    const values = new Map<string, string>([
      [USER_PREFERENCES_STORAGE_KEY, JSON.stringify({
        schemaVersion: 2,
        appearance: { unexpected: 'x'.repeat(10_000) },
        navigation: {},
        swap: {},
        ui: {},
        chainSettings: {},
        walletHints: {},
        unexpectedRoot: 'x'.repeat(10_000),
      })],
      ['w.staticData.tokenRanking.v2:56', 'x'.repeat(1_000)],
      ['w.staticData.tokenList.v2:56', 'x'.repeat(500)],
      ['w.customTokens.v1', '{"56":[]}'],
      ['w:tx-history:56:0x1111111111111111111111111111111111111111', '[]'],
    ]);
    const quotaLimit = 300;
    const storage: Storage = {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: (key) => values.get(key) ?? null,
      key: (index) => Array.from(values.keys())[index] ?? null,
      removeItem: (key) => void values.delete(key),
      setItem: vi.fn((key: string, value: string) => {
        const size = Array.from(values.entries()).reduce(
          (total, [storedKey, storedValue]) => total + (storedKey === key ? 0 : storedValue.length),
          value.length,
        );
        if (size > quotaLimit) throw new DOMException('quota', 'QuotaExceededError');
        values.set(key, value);
      }),
    };

    expect(() => updateUserPreferences((preferences) => {
      preferences.appearance.theme = 'dark';
    }, storage)).not.toThrow();
    expect(readUserPreferences(storage).appearance.theme).toBe('dark');

    await vi.waitFor(() => {
      const raw = values.get(USER_PREFERENCES_STORAGE_KEY) ?? '';
      expect(raw).not.toContain('unexpected');
      expect(JSON.parse(raw)).toMatchObject({
        appearance: { theme: 'dark' },
      });
    });
    expect(values.has('w.staticData.tokenRanking.v2:56')).toBe(false);
    expect(values.has('w.customTokens.v1')).toBe(true);
    expect(values.has('w:tx-history:56:0x1111111111111111111111111111111111111111')).toBe(true);
  });

  it('keeps the newest preference state in memory when storage remains unavailable', async () => {
    const storage: Storage = {
      get length() {
        return 0;
      },
      clear: () => undefined,
      getItem: () => null,
      key: () => null,
      removeItem: () => undefined,
      setItem: () => {
        throw new DOMException('quota', 'QuotaExceededError');
      },
    };

    expect(() => updateUserPreferences((preferences) => {
      preferences.appearance.theme = 'dark';
    }, storage)).not.toThrow();
    updateUserPreferences((preferences) => {
      preferences.appearance.locale = 'ja-JP';
    }, storage);

    expect(readUserPreferences(storage).appearance).toEqual({ theme: 'dark', locale: 'ja-JP' });
    await Promise.resolve();
  });
});
