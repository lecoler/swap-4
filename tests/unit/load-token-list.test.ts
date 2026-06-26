import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/domains/routefi/types';
import { saveCustomToken } from '../../src/domains/tokens/custom-tokens';
import { loadTokenList } from '../../src/domains/tokens/load-token-list';

const bscBackendToken: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'BACK',
  name: 'Backend Token',
  decimals: 18,
};

const customToken: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'CUS',
  name: 'Custom Token',
  decimals: 18,
};

describe('loadTokenList', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('uses cached backend tokens when the backend token list fails', async () => {
    await loadTokenList(56, async () => [bscBackendToken]);

    const tokens = await loadTokenList(
      56,
      vi.fn(async () => {
        throw new Error('backend unavailable');
      }),
    );

    expect(tokens.some((token) => token.symbol === 'BACK')).toBe(true);
  });

  it('keeps custom tokens visible when the backend token list fails', async () => {
    saveCustomToken(customToken);

    const tokens = await loadTokenList(
      56,
      vi.fn(async () => {
        throw new Error('backend unavailable');
      }),
    );

    expect(tokens.some((token) => token.symbol === 'CUS')).toBe(true);
  });

  it('can load common and custom tokens without a backend loader', async () => {
    saveCustomToken(customToken);

    const tokens = await loadTokenList(56);

    expect(tokens.some((token) => token.symbol === 'BNB')).toBe(true);
    expect(tokens.some((token) => token.symbol === 'USDT')).toBe(true);
    expect(tokens.some((token) => token.symbol === 'CUS')).toBe(true);
  });

  it('ignores cached backend tokens when no backend loader is configured', async () => {
    await loadTokenList(56, async () => [bscBackendToken]);

    const tokens = await loadTokenList(56);

    expect(tokens.some((token) => token.symbol === 'BACK')).toBe(false);
    expect(tokens.some((token) => token.symbol === 'BNB')).toBe(true);
  });
});
