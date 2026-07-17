import { describe, expect, it } from 'vitest';
import {
  readTokenRankingVisibility,
  writeTokenRankingVisibility,
} from '../../src/shared/token-ranking/visibility';

function storageAdapter() {
  const values = new Map<string, string>();
  return {
    values,
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  };
}

describe('token ranking visibility', () => {
  it('defaults to visible and persists explicit boolean values', () => {
    const { values, storage } = storageAdapter();
    expect(readTokenRankingVisibility(storage)).toBe(true);
    writeTokenRankingVisibility(false, storage);
    expect(values.get('w.userPreferences.v2')).toContain('"tokenRankingVisible":false');
    expect(readTokenRankingVisibility(storage)).toBe(false);
  });

  it('falls back to visible for corrupted values', () => {
    const { values, storage } = storageAdapter();
    values.set('w.userPreferences.v2', 'broken');
    expect(readTokenRankingVisibility(storage)).toBe(true);
  });
});
