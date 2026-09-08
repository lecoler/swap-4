import { afterEach, describe, expect, it } from 'vitest';
import {
  beginUnifiedRouteCacheRequest,
  clearUnifiedRouteCacheForTests,
  deleteUnifiedRouteCache,
  getUnifiedRouteCache,
  setUnifiedRouteCache,
  type UnifiedRouteCacheIdentity,
} from '../../src/ecosystems/evm/domains/unified/core/route-cache';
import type { UnifiedExecutionPlan } from '../../src/ecosystems/evm/domains/unified/core/types';

const identity: UnifiedRouteCacheIdentity = {
  chainId: 56,
  protocolVersion: 'single-plan-v7',
  quoteFacade: '0x1111111111111111111111111111111111111111',
  executor: '0x2222222222222222222222222222222222222222',
  tokenIn: '0x3333333333333333333333333333333333333333',
  tokenOut: '0x4444444444444444444444444444444444444444',
  quoteSide: 'exactIn',
  mode: 'standard',
  profileRevision: 'profile-v1',
  abiAdapterRevision: 'abi-v1',
};

function record(origin: 'trade' | 'price-lens', routeByte: string) {
  const routeHash = `0x${routeByte.repeat(64)}` as const;
  return {
    identity,
    plan: {
      mainRoute: { routeHash },
    } as UnifiedExecutionPlan,
    routeHash,
    origin,
    lastUsedAt: Date.now(),
  };
}

describe('Unified route cache writer authority', () => {
  afterEach(() => clearUnifiedRouteCacheForTests());

  it('never lets PriceLens overwrite a trade-owned route', async () => {
    await expect(setUnifiedRouteCache(record('trade', 'a'))).resolves.toBe('committed');
    await expect(setUnifiedRouteCache(record('price-lens', 'b'))).resolves.toBe('trade-protected');

    expect((await getUnifiedRouteCache(identity))?.routeHash).toBe(`0x${'a'.repeat(64)}`);
    expect((await getUnifiedRouteCache(identity))?.origin).toBe('trade');
  });

  it('allows PriceLens to seed and refresh only its own route', async () => {
    await expect(setUnifiedRouteCache(record('price-lens', 'a'))).resolves.toBe('committed');
    await expect(setUnifiedRouteCache(record('price-lens', 'b'))).resolves.toBe('committed');
    expect((await getUnifiedRouteCache(identity))?.routeHash).toBe(`0x${'b'.repeat(64)}`);

    await expect(setUnifiedRouteCache(record('trade', 'c'))).resolves.toBe('committed');
    expect((await getUnifiedRouteCache(identity))?.origin).toBe('trade');
  });

  it('isolates market discovery from trade routes without changing the existing trade key', async () => {
    const priceIdentity = { ...identity, purpose: 'market-price' as const };
    await setUnifiedRouteCache(record('trade', 'a'));
    await setUnifiedRouteCache({ ...record('price-lens', 'b'), identity: priceIdentity });
    expect((await getUnifiedRouteCache(identity))?.routeHash).toBe(`0x${'a'.repeat(64)}`);
    expect((await getUnifiedRouteCache(priceIdentity))?.routeHash).toBe(`0x${'b'.repeat(64)}`);

    await setUnifiedRouteCache(record('trade', 'c'));
    expect((await getUnifiedRouteCache(priceIdentity))?.routeHash).toBe(`0x${'b'.repeat(64)}`);
    await expect(setUnifiedRouteCache(record('price-lens', 'd'))).resolves.toBe('trade-protected');
    expect((await getUnifiedRouteCache(identity))?.routeHash).toBe(`0x${'c'.repeat(64)}`);
  });

  it('uses per-route generations so a late request cannot overwrite the latest quote', async () => {
    const staleRequest = beginUnifiedRouteCacheRequest(identity);
    const latestRequest = beginUnifiedRouteCacheRequest(identity);

    await expect(setUnifiedRouteCache(record('trade', 'a'), { request: staleRequest }))
      .resolves.toBe('superseded');
    await expect(setUnifiedRouteCache(record('trade', 'b'), { request: latestRequest }))
      .resolves.toBe('committed');
    expect((await getUnifiedRouteCache(identity))?.routeHash).toBe(`0x${'b'.repeat(64)}`);
  });

  it('does not let a stale request delete the latest route', async () => {
    const staleRequest = beginUnifiedRouteCacheRequest(identity);
    const latestRequest = beginUnifiedRouteCacheRequest(identity);
    await setUnifiedRouteCache(record('trade', 'b'), { request: latestRequest });

    await expect(deleteUnifiedRouteCache(identity, { request: staleRequest }))
      .resolves.toBe('superseded');
    expect((await getUnifiedRouteCache(identity))?.routeHash).toBe(`0x${'b'.repeat(64)}`);
  });
});
