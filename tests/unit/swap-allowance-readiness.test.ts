import { describe, expect, it } from 'vitest';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  buildSwapAllowanceReadinessKey,
  resolveSwapAllowanceReadinessKey,
} from '../../src/ecosystems/evm/features/swap/page/swap-allowance-readiness';

const owner = '0x1111111111111111111111111111111111111111' as const;
const token: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'TEST',
  decimals: 18,
};
const spender = '0x3333333333333333333333333333333333333333' as const;

function quote(requestKey: string): QuoteResult {
  return {
    sourceId: 'routefi',
    requestKey,
    inputAmount: requestKey,
    outputAmount: '1',
    raw: {
      config: { enabled: true, contracts: { swapExecutor: spender } },
    },
  } as QuoteResult;
}

describe('swap allowance readiness key', () => {
  it('stays stable when only the quote amount and request key change', () => {
    const first = buildSwapAllowanceReadinessKey({ chainId: 56, owner, token, quote: quote('1') });
    const second = buildSwapAllowanceReadinessKey({ chainId: 56, owner, token, quote: quote('2') });

    expect(second).toBe(first);
    expect(first).toBe(`56:${owner}:${token.address}:${spender}`);
  });

  it('keeps the ready key while the next amount quote is loading for the same token context', () => {
    const readyKey = buildSwapAllowanceReadinessKey({ chainId: 56, owner, token, quote: quote('1') });

    expect(resolveSwapAllowanceReadinessKey({
      chainId: 56,
      owner,
      token,
      previousReadyKey: readyKey,
    })).toBe(readyKey);
    expect(resolveSwapAllowanceReadinessKey({
      chainId: 56,
      owner,
      token: { ...token, address: '0x4444444444444444444444444444444444444444' },
      previousReadyKey: readyKey,
    })).toBe('');
  });
});
