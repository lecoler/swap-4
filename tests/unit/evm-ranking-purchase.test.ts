import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { resolveEvmRankingPurchasePair } from '../../src/ecosystems/evm/features/swap/core/ranking-purchase';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const usd1: Token = {
  chainId: 56,
  address: '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d',
  symbol: 'USD1',
  decimals: 18,
};

describe('EVM ranking purchase pair', () => {
  it('uses the current chain native token as input', () => {
    expect(resolveEvmRankingPurchasePair({
      chainId: 56,
      address: `0x${usd1.address.slice(2).toUpperCase()}`,
      tokens: [bnb, usd1],
    }))
      .toEqual({ tokenIn: bnb, tokenOut: usd1 });
  });

  it('rejects unknown, native, and wrong-chain targets', () => {
    expect(resolveEvmRankingPurchasePair({ chainId: 56, address: ZERO_ADDRESS, tokens: [bnb, usd1] })).toBeUndefined();
    expect(resolveEvmRankingPurchasePair({ chainId: 56, address: '0x1111111111111111111111111111111111111111', tokens: [bnb, usd1] }))
      .toBeUndefined();
    expect(resolveEvmRankingPurchasePair({
      chainId: 56,
      address: usd1.address,
      tokens: [bnb, { ...usd1, chainId: 1 }],
    })).toBeUndefined();
  });
});
