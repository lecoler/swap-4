import { describe, expect, it } from 'vitest';
import {
  createHandlerTaxReverseRouteCache,
  getCachedHandlerTaxReverseRoute,
  setCachedHandlerTaxReverseRoute,
} from '../../src/ecosystems/evm/domains/handler/handler-tax-route-cache';
import type { HandlerTaxReverseRouteHashEntry } from '../../src/ecosystems/evm/domains/handler/handler-types';

const token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111' as const,
  symbol: 'TOKEN',
  decimals: 18,
};

function entry(routeHash: `0x${string}`, amountOut: bigint): HandlerTaxReverseRouteHashEntry {
  const buyHash = `0x${'2'.repeat(64)}` as const;
  const leg = {
    protocolType: 0,
    venueKey: `0x${'3'.repeat(64)}` as const,
    adapter: '0x4444444444444444444444444444444444444444' as const,
    tokenIn: '0x1111111111111111111111111111111111111111' as const,
    tokenOut: '0x5555555555555555555555555555555555555555' as const,
    pool: '0x6666666666666666666666666666666666666666' as const,
    fee: 25,
    adapterData: '0x' as const,
    poolHops: 1,
  };
  return {
    token,
    buyQuote: {
      ok: true,
      route: { legs: [{ ...leg, tokenIn: leg.tokenOut, tokenOut: leg.tokenIn }], poolHopCount: 1, routeHash: buyHash },
      amountIn: 1n,
      amountOut,
      amountOutMin: 1n,
      requiredAmountIn: 0n,
      maxAmountIn: 0n,
      feeAmount: 0n,
      feeToken: '0x0000000000000000000000000000000000000000',
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: `0x${'0'.repeat(64)}`,
    },
    reverseRoute: { legs: [leg], poolHopCount: 1, routeHash },
    routeHash,
  };
}

describe('handler tax reverse route cache', () => {
  it('reuses the route hash by chain and buy route hash while refreshing quote amounts', () => {
    const cache = createHandlerTaxReverseRouteCache();
    const cached = entry(`0x${'a'.repeat(64)}`, 1_000n);
    setCachedHandlerTaxReverseRoute(cache, 56, cached);

    const current = entry(cached.routeHash, 2_000n);
    const hit = getCachedHandlerTaxReverseRoute(cache, 56, token, current.buyQuote);
    expect(hit).toMatchObject({ routeHash: cached.routeHash, buyQuote: { amountOut: 2_000n } });
    expect(getCachedHandlerTaxReverseRoute(cache, 1, token, current.buyQuote)).toBeUndefined();
    expect(getCachedHandlerTaxReverseRoute(cache, 56, token, {
      ...current.buyQuote,
      route: { ...current.buyQuote.route, routeHash: `0x${'9'.repeat(64)}` },
    })).toBeUndefined();
  });

  it('does not cache a zero reverse hash', () => {
    const cache = createHandlerTaxReverseRouteCache();
    setCachedHandlerTaxReverseRoute(cache, 56, entry(`0x${'0'.repeat(64)}`, 1_000n));
    expect(cache.size).toBe(0);
  });
});
