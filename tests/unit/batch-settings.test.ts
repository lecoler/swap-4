import { describe, expect, it } from 'vitest';
import { getStoredGasSavingBatchEnabled, storeGasSavingBatchEnabled } from '../../src/ecosystems/evm/domains/wallet/batch-settings';

function createStorage(initial: Record<string, string> = {}) {
  const store = { ...initial };
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
  };
}

describe('batch settings', () => {
  it('defaults gas saving batch preference to disabled', () => {
    expect(getStoredGasSavingBatchEnabled(createStorage())).toBe(false);
  });

  it('persists enabled and disabled gas saving batch preference', () => {
    const storage = createStorage();

    storeGasSavingBatchEnabled(true, storage);
    expect(getStoredGasSavingBatchEnabled(storage)).toBe(true);

    storeGasSavingBatchEnabled(false, storage);
    expect(getStoredGasSavingBatchEnabled(storage)).toBe(false);
  });

  it('falls back to disabled for invalid stored values', () => {
    expect(getStoredGasSavingBatchEnabled(createStorage({ 'w.gasSavingBatch.v1': '1' }))).toBe(false);
  });
});
