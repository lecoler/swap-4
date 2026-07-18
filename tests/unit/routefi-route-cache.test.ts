import { afterEach, describe, expect, it } from 'vitest';
import type { RouteFiOnchainQuoteResult } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import {
  buildRouteFiRouteCacheKey,
  claimRouteFiRoute,
  clearRouteFiRouteCacheForTests,
  getRouteFiRouteCacheEntry,
  requestRouteFiBestRefreshBand,
  setRouteFiRouteCacheEntry,
  type RouteFiRouteCacheContext,
} from '../../src/ecosystems/evm/features/swap/quote/routefi-route-cache';

const exactIn: RouteFiRouteCacheContext = {
  chainId: 56,
  tokenIn: '0x0000000000000000000000000000000000000000',
  tokenOut: '0x1111111111111111111111111111111111111111',
  quoteSide: 'exactIn',
  feeMode: 'FROM_INPUT',
  slippageBps: 100,
  quoteEngineId: '0x4444444444444444444444444444444444444444',
  feeConfigVersion: '7',
};

function quote(routeHash: `0x${string}`, amountOut = 100n): RouteFiOnchainQuoteResult {
  return {
    ok: true,
    route: {
      legs: [{
        protocolType: 0,
        venueKey: `0x${'0'.repeat(64)}`,
        adapter: '0x2222222222222222222222222222222222222222',
        tokenIn: exactIn.tokenIn as `0x${string}`,
        tokenOut: exactIn.tokenOut as `0x${string}`,
        pool: '0x3333333333333333333333333333333333333333',
        fee: 2500,
        adapterData: '0x',
        poolHops: 1,
      }],
      poolHopCount: 1,
      routeHash,
    },
    amountIn: 10n,
    amountOut,
    amountOutMin: amountOut,
    requiredAmountIn: 10n,
    maxAmountIn: 10n,
    feeAmount: 0n,
    feeToken: exactIn.tokenIn as `0x${string}`,
    candidateCount: 1n,
    failedCandidateCount: 0n,
    reason: `0x${'0'.repeat(64)}`,
  };
}

describe('RouteFi route cache', () => {
  afterEach(async () => clearRouteFiRouteCacheForTests());

  it('isolates exact input and exact output routes', () => {
    expect(buildRouteFiRouteCacheKey(exactIn)).not.toBe(buildRouteFiRouteCacheKey({
      ...exactIn,
      quoteSide: 'exactOut',
    }));
  });

  it('keeps a route without time expiry and freezes a claimed submission route', async () => {
    const first = quote(`0x${'a'.repeat(64)}`);
    const second = quote(`0x${'b'.repeat(64)}`);
    await setRouteFiRouteCacheEntry({ context: exactIn, quote: first, now: 1_000 });
    const release = claimRouteFiRoute(exactIn, first.route);
    await setRouteFiRouteCacheEntry({ context: exactIn, quote: second, now: 40 * 24 * 60 * 60 * 1_000 });

    expect((await getRouteFiRouteCacheEntry(exactIn))?.route.routeHash).toBe(first.route.routeHash);
    release();
    expect((await getRouteFiRouteCacheEntry(exactIn))?.route.routeHash).toBe(second.route.routeHash);
  });

  it('requests quoteBest only after crossing a new one-percent execution band', async () => {
    const baseline = quote(`0x${'a'.repeat(64)}`);
    const entry = await setRouteFiRouteCacheEntry({ context: exactIn, quote: baseline, now: 1_000 });
    expect(entry).toBeDefined();
    expect(requestRouteFiBestRefreshBand(entry!, quote(baseline.route.routeHash, 100n), 20_000)).toBeUndefined();
    expect(requestRouteFiBestRefreshBand(entry!, quote(baseline.route.routeHash, 98n), 20_000)).toBe(2);
    expect(requestRouteFiBestRefreshBand(entry!, quote(baseline.route.routeHash, 98n), 31_000)).toBeUndefined();
  });
});
