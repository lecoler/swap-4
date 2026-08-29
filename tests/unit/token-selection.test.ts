import { describe, expect, it } from 'vitest';
import {
  hasUnresolvedStoredTokenSelection,
  resolveStoredTokenSelection,
  storeTokenSelection,
} from '../../src/ecosystems/evm/features/swap/core/token-selection';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { initialTokenList } from '../../src/ecosystems/evm/features/swap/page/swap-selection-helpers';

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

const usd1: Token = {
  chainId: 56,
  address: '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d',
  symbol: 'USD1',
  decimals: 18,
};

const fist: Token = {
  chainId: 56,
  address: '0xc9882def23bc42d53895b8361d0b1edc7570bc6a',
  symbol: 'FIST',
  decimals: 6,
};

const tokenA: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'A',
  decimals: 18,
};

const tokenB: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'B',
  decimals: 18,
};

const v2Base: Token = {
  chainId: 56,
  address: '0xbb73bb2505ac4643d5c0a99c2a1f34b3dfd09d11',
  symbol: 'BASE',
  decimals: 18,
};

const v2Child: Token = {
  chainId: 56,
  address: '0x64e4fea6e4f3637025c7bcd878e2b238b01f7d4e',
  symbol: 'CHILD',
  decimals: 18,
  v2Routing: {
    routerAddress: '0xc0e6eef914d7bb0d4e6f72bc64ed69383fdb06e4',
    additionalBaseAddresses: [v2Base.address],
  },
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

  it('defaults Base to ETH and USDC', () => {
    const selected = resolveStoredTokenSelection(8453, initialTokenList(8453), memoryStorage());

    expect(selected.tokenIn?.symbol).toBe('ETH');
    expect(selected.tokenOut?.symbol).toBe('USDC');
  });

  it('defers persistence while a stored token is still waiting for the cached token list', () => {
    const storage = memoryStorage();
    storeTokenSelection(56, tokenA, usdt, storage);

    expect(hasUnresolvedStoredTokenSelection(56, [bnb, usdt], storage)).toBe(true);
    expect(hasUnresolvedStoredTokenSelection(56, [bnb, usdt, tokenA], storage)).toBe(false);
  });

  it('falls back when a stored token no longer exists', () => {
    const storage = memoryStorage();
    storeTokenSelection(56, usdc, usdt, storage);

    const selected = resolveStoredTokenSelection(56, [bnb, usdt], storage);

    expect(selected.tokenIn?.symbol).toBe('BNB');
    expect(selected.tokenOut?.symbol).toBe('USDT');
  });

  it('restores a stored BSC pair with two arbitrary tokens while the restriction is disabled', () => {
    const storage = memoryStorage();
    storeTokenSelection(56, tokenA, tokenB, storage);

    const selected = resolveStoredTokenSelection(56, [bnb, usdt, tokenA, tokenB], storage);

    expect(selected).toEqual({ tokenIn: tokenA, tokenOut: tokenB });
  });

  it('restores a V2 child pair anchored by its configured non-common base token', () => {
    const storage = memoryStorage();
    storeTokenSelection(56, v2Base, v2Child, storage);

    expect(resolveStoredTokenSelection(56, [bnb, usdt, v2Base, v2Child], storage)).toEqual({
      tokenIn: v2Base,
      tokenOut: v2Child,
    });
  });

  it('restores pairs anchored by FIST or USD1', () => {
    const fistStorage = memoryStorage();
    storeTokenSelection(56, tokenA, fist, fistStorage);
    expect(resolveStoredTokenSelection(56, [bnb, usdt, fist, tokenA], fistStorage)).toEqual({
      tokenIn: tokenA,
      tokenOut: fist,
    });

    const usd1Storage = memoryStorage();
    storeTokenSelection(56, usd1, tokenA, usd1Storage);
    expect(resolveStoredTokenSelection(56, [bnb, usdt, usd1, tokenA], usd1Storage)).toEqual({
      tokenIn: usd1,
      tokenOut: tokenA,
    });
  });

  it('keeps non-common pairs on chains where RouteFi is disabled', () => {
    const storage = memoryStorage();
    const ethA = { ...tokenA, chainId: 1 };
    const ethB = { ...tokenB, chainId: 1 };
    storeTokenSelection(1, ethA, ethB, storage);

    expect(resolveStoredTokenSelection(1, [ethA, ethB], storage)).toEqual({ tokenIn: ethA, tokenOut: ethB });
  });

  it('falls back to the default pair when stored JSON is malformed', () => {
    const storage = memoryStorage();
    storage.setItem('w.swapTokens.v1:56', '{bad json');

    expect(resolveStoredTokenSelection(56, [bnb, usdt], storage)).toEqual({ tokenIn: bnb, tokenOut: usdt });
  });
});
