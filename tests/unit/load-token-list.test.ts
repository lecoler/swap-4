import { beforeEach, describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { saveCustomToken } from '../../src/ecosystems/evm/domains/tokens/custom-tokens';
import { loadTokenList } from '../../src/ecosystems/evm/domains/tokens/load-token-list';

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

  it('exposes a local-only token list loader API', () => {
    expect(loadTokenList).toHaveLength(1);
  });

  it('loads common and custom tokens from the local registry', async () => {
    saveCustomToken(customToken);

    const tokens = await loadTokenList(56);

    expect(tokens.some((token) => token.symbol === 'BNB')).toBe(true);
    expect(tokens.some((token) => token.symbol === 'USDT')).toBe(true);
    expect(tokens.some((token) => token.symbol === 'CUS')).toBe(true);
  });
});
