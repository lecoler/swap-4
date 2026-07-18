import { describe, expect, it } from 'vitest';
import {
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
});
