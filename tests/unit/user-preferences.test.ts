import { describe, expect, it } from 'vitest';
import {
  readUserPreferences,
  updateUserPreferences,
  USER_PREFERENCES_STORAGE_KEY,
} from '../../src/shared/preferences/user-preferences';
import { migrateLegacyUserPreferences } from '../../src/shared/preferences/user-preferences-migration';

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
  it('migrates legacy settings into one validated record and removes old keys', () => {
    const storage = memoryStorage();
    storage.setItem('w.theme', 'dark');
    storage.setItem('w.locale', 'zh-CN');
    storage.setItem('w.selectedChain.v1', '56');
    storage.setItem('w:slippage-bps:v1', '100');
    storage.setItem('w.gasSpeed.v1:56', 'fast');
    storage.setItem('w:last-wallet-id', 'metamask');

    expect(migrateLegacyUserPreferences(storage)).toBe(true);
    expect(readUserPreferences(storage)).toMatchObject({
      appearance: { theme: 'dark', locale: 'zh-CN' },
      navigation: { selectedEvmChainId: 56 },
      swap: { slippageBps: 100 },
      chainSettings: { '56': { gasSpeed: 'fast' } },
      walletHints: { lastEvmWalletId: 'metamask' },
    });
    expect(storage.getItem('w.theme')).toBeNull();
    expect(storage.getItem('w.gasSpeed.v1:56')).toBeNull();
  });

  it('keeps current fields when legacy values also exist', () => {
    const storage = memoryStorage();
    storage.setItem(USER_PREFERENCES_STORAGE_KEY, JSON.stringify({
      schemaVersion: 2,
      appearance: { theme: 'dark' },
      navigation: {},
      swap: {},
      ui: {},
      chainSettings: {},
      walletHints: {},
    }));
    storage.setItem('w.theme', 'light');

    migrateLegacyUserPreferences(storage);

    expect(readUserPreferences(storage).appearance.theme).toBe('dark');
  });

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
});
