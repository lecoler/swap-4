import { describe, expect, it } from 'vitest';
import { resolveStoredTokenSelection, storeTokenSelection } from '../../src/ecosystems/evm/features/swap/core/token-selection';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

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

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

const usdc: Token = {
  chainId: 56,
  address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  symbol: 'USDC',
  decimals: 18,
};

describe('token selection persistence', () => {
  it('defaults to the first two tokens when nothing is stored', () => {
    const selected = resolveStoredTokenSelection(56, [bnb, usdt], memoryStorage());
    expect(selected.tokenIn?.symbol).toBe('BNB');
    expect(selected.tokenOut?.symbol).toBe('USDT');
  });

  it('prefers the fixed chain default pair even when the token list order is different', () => {
    const selected = resolveStoredTokenSelection(56, [usdc, usdt, bnb], memoryStorage());
    expect(selected.tokenIn?.symbol).toBe('BNB');
    expect(selected.tokenOut?.symbol).toBe('USDT');
  });

  it('restores the last selected pair for the current chain', () => {
    const storage = memoryStorage();
    storeTokenSelection(56, usdc, usdt, storage);

    const selected = resolveStoredTokenSelection(56, [bnb, usdt, usdc], storage);

    expect(selected.tokenIn?.symbol).toBe('USDC');
    expect(selected.tokenOut?.symbol).toBe('USDT');
  });

  it('falls back when a stored token no longer exists', () => {
    const storage = memoryStorage();
    storeTokenSelection(56, usdc, usdt, storage);

    const selected = resolveStoredTokenSelection(56, [bnb, usdt], storage);

    expect(selected.tokenIn?.symbol).toBe('BNB');
    expect(selected.tokenOut?.symbol).toBe('USDT');
  });
});
