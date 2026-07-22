import { describe, expect, it } from 'vitest';
import { hasStoredChainId, readStoredChainId, storeChainId } from '../../src/ecosystems/evm/chain-persistence';
import type { AppChain } from '../../src/ecosystems/evm/config/chains';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => Array.from(values.keys())[index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
}

const chains = [{ id: 56 }, { id: 8453 }] as AppChain[];

describe('chain persistence', () => {
  it('defaults to BSC when no valid chain was stored', () => {
    const storage = memoryStorage();
    expect(readStoredChainId(chains, storage)).toBe(56);
    storage.setItem('w.selectedChain.v1', '999');
    expect(readStoredChainId(chains, storage)).toBe(56);
  });

  it('stores and restores a supported chain', () => {
    const storage = memoryStorage();
    storeChainId(8453, storage);
    expect(readStoredChainId(chains, storage)).toBe(8453);
    expect(hasStoredChainId(chains, storage)).toBe(true);
  });

  it('does not treat unsupported stored chains as a user selection', () => {
    const storage = memoryStorage();
    storage.setItem('w.selectedChain.v1', '999');
    expect(hasStoredChainId(chains, storage)).toBe(false);
  });
});
