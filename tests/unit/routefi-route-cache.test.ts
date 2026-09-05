import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RouteFiOnchainQuoteResult } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import {
  buildRouteFiRouteCacheKey,
  claimRouteFiRoute,
  clearRouteFiRouteCacheForTests,
  consumeRouteFiBestRefreshQuote,
  consumeRouteFiRouteChange,
  getRouteFiDisplayRateCacheEntry,
  getRouteFiRouteCacheEntry,
  requestRouteFiBestRefresh,
  requestRouteFiBestRefreshBand,
  setRouteFiRouteCacheEntry,
  type RouteFiRouteCacheContext,
} from '../../src/ecosystems/evm/domains/quotes/cache/routefi-route-cache';

const exactIn: RouteFiRouteCacheContext = {
  chainId: 56,
  tokenIn: '0x0000000000000000000000000000000000000000',
  tokenOut: '0x1111111111111111111111111111111111111111',
  quoteSide: 'exactIn',
  feeMode: 'FROM_INPUT',
  slippageBps: 100,
  quoteEngineId: '0x4444444444444444444444444444444444444444',
  feeConfigVersion: '8',
};

function quote(routeHash: `0x${string}`, amountOut = 100n, amountIn = 10n): RouteFiOnchainQuoteResult {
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
    amountIn,
    amountOut,
    amountOutMin: amountOut,
    requiredAmountIn: amountIn,
    maxAmountIn: amountIn,
    feeAmount: 0n,
    feeToken: exactIn.tokenIn as `0x${string}`,
    candidateCount: 1n,
    failedCandidateCount: 0n,
    reason: `0x${'0'.repeat(64)}`,
  };
}

function deferredQuote() {
  let resolve!: (value: RouteFiOnchainQuoteResult) => void;
  const promise = new Promise<RouteFiOnchainQuoteResult>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

describe('RouteFi route cache', () => {
  afterEach(async () => clearRouteFiRouteCacheForTests());

  it('isolates exact input and exact output routes', () => {
    expect(buildRouteFiRouteCacheKey(exactIn)).not.toBe(buildRouteFiRouteCacheKey({
      ...exactIn,
      quoteSide: 'exactOut',
    }));
  });

  it('isolates compensated Exact Output routes by trusted tax and market buffer', () => {
    const exactOutput = { ...exactIn, quoteSide: 'exactOut' as const };
    const compensated = {
      ...exactOutput,
      exactOutTaxBps: 280,
    };

    expect(buildRouteFiRouteCacheKey(compensated)).not.toBe(buildRouteFiRouteCacheKey(exactOutput));
    expect(buildRouteFiRouteCacheKey({ ...compensated, exactOutTaxBps: 300 }))
      .not.toBe(buildRouteFiRouteCacheKey(compensated));
    expect(buildRouteFiRouteCacheKey({ ...compensated, slippageBps: 75 }))
      .not.toBe(buildRouteFiRouteCacheKey(compensated));
  });

  it('isolates X Layer routes from otherwise identical BSC routes', () => {
    expect(buildRouteFiRouteCacheKey(exactIn)).not.toBe(buildRouteFiRouteCacheKey({
      ...exactIn,
      chainId: 196,
    }));
  });

  it('reuses a compatible display rate across slippage while keeping execution routes isolated', async () => {
    await setRouteFiRouteCacheEntry({
      context: exactIn,
      quote: quote(`0x${'a'.repeat(64)}`),
      now: 1_000,
    });
    const changedSlippage = { ...exactIn, slippageBps: exactIn.slippageBps + 350 };

    expect(await getRouteFiRouteCacheEntry(changedSlippage)).toBeUndefined();
    expect((await getRouteFiDisplayRateCacheEntry(changedSlippage))?.baselineAmountOut).toBe(100n);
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

  it('keeps one quoteBest in flight and only runs the latest pending amount', async () => {
    let resolveFirst!: (value: RouteFiOnchainQuoteResult) => void;
    let resolveLatest!: (value: RouteFiOnchainQuoteResult) => void;
    const firstTask = () => new Promise<RouteFiOnchainQuoteResult>((resolve) => {
      resolveFirst = resolve;
    });
    const skippedTask = () => Promise.resolve(quote(`0x${'b'.repeat(64)}`, 200n, 20n));
    const latestTask = () => new Promise<RouteFiOnchainQuoteResult>((resolve) => {
      resolveLatest = resolve;
    });

    const first = requestRouteFiBestRefresh({ context: exactIn, amountKey: 'exactIn:10', priority: 'user', task: firstTask });
    const skipped = requestRouteFiBestRefresh({ context: exactIn, amountKey: 'exactIn:20', priority: 'user', task: skippedTask });
    const latest = requestRouteFiBestRefresh({ context: exactIn, amountKey: 'exactIn:30', priority: 'user', task: latestTask });

    await expect(skipped).resolves.toEqual({ status: 'superseded' });
    resolveFirst(quote(`0x${'a'.repeat(64)}`, 100n, 10n));
    await expect(first).resolves.toEqual({ status: 'superseded' });
    await Promise.resolve();
    resolveLatest(quote(`0x${'c'.repeat(64)}`, 300n, 30n));
    await expect(latest).resolves.toMatchObject({ status: 'completed' });

    const cached = await getRouteFiRouteCacheEntry(exactIn);
    expect(cached?.route.routeHash).toBe(`0x${'c'.repeat(64)}`);
    expect(cached?.baselineAmountIn).toBe(30n);
  });

  it('starts a user amount immediately while a seed is active and ignores the late seed', async () => {
    const seedDeferred = deferredQuote();
    const userDeferred = deferredQuote();
    const seedTask = vi.fn(() => seedDeferred.promise);
    const userTask = vi.fn(() => userDeferred.promise);

    const seed = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:10',
      priority: 'seed',
      task: seedTask,
    });
    const user = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:20',
      priority: 'user',
      task: userTask,
    });

    expect(seedTask).toHaveBeenCalledOnce();
    expect(userTask).toHaveBeenCalledOnce();
    userDeferred.resolve(quote(`0x${'b'.repeat(64)}`, 200n, 20n));
    await expect(user).resolves.toMatchObject({ status: 'completed' });
    seedDeferred.resolve(quote(`0x${'a'.repeat(64)}`, 100n, 10n));
    await expect(seed).resolves.toEqual({ status: 'superseded' });

    expect((await getRouteFiRouteCacheEntry(exactIn))?.baselineAmountIn).toBe(20n);
  });

  it('stages the latest successful user quote once for the amount refresh consumer', async () => {
    const completed = quote(`0x${'d'.repeat(64)}`, 200n, 20n);
    await requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:20',
      priority: 'user',
      task: () => Promise.resolve(completed),
    });

    expect(consumeRouteFiBestRefreshQuote(exactIn, 'exactIn:20')).toBe(completed);
    expect(consumeRouteFiBestRefreshQuote(exactIn, 'exactIn:20')).toBeUndefined();
  });

  it('shares an active request and restores it as latest when the amount returns', async () => {
    const firstDeferred = deferredQuote();
    const firstTask = vi.fn(() => firstDeferred.promise);
    const pendingTask = vi.fn(() => Promise.resolve(quote(`0x${'b'.repeat(64)}`, 200n, 20n)));
    const duplicateTask = vi.fn(() => Promise.resolve(quote(`0x${'c'.repeat(64)}`, 300n, 10n)));
    const first = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:10',
      priority: 'user',
      task: firstTask,
    });
    const pending = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:20',
      priority: 'user',
      task: pendingTask,
    });
    const restored = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:10',
      priority: 'user',
      task: duplicateTask,
    });

    expect(restored).toBe(first);
    await expect(pending).resolves.toEqual({ status: 'superseded' });
    expect(firstTask).toHaveBeenCalledOnce();
    expect(pendingTask).not.toHaveBeenCalled();
    expect(duplicateTask).not.toHaveBeenCalled();
    firstDeferred.resolve(quote(`0x${'a'.repeat(64)}`, 100n, 10n));
    await expect(first).resolves.toMatchObject({ status: 'completed' });
  });

  it('does not run seed work while a user request is active', async () => {
    const userDeferred = deferredQuote();
    const seedTask = vi.fn(() => Promise.resolve(quote(`0x${'a'.repeat(64)}`)));
    const user = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:20',
      priority: 'user',
      task: () => userDeferred.promise,
    });
    const seed = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:10',
      priority: 'seed',
      task: seedTask,
    });

    await expect(seed).resolves.toEqual({ status: 'superseded' });
    expect(seedTask).not.toHaveBeenCalled();
    userDeferred.resolve(quote(`0x${'b'.repeat(64)}`, 200n, 20n));
    await expect(user).resolves.toMatchObject({ status: 'completed' });
  });

  it('supersedes a pending seed when a user request arrives', async () => {
    const activeSeedDeferred = deferredQuote();
    const userDeferred = deferredQuote();
    const pendingSeedTask = vi.fn(() => Promise.resolve(quote(`0x${'b'.repeat(64)}`, 200n, 20n)));
    const activeSeed = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:10',
      priority: 'seed',
      task: () => activeSeedDeferred.promise,
    });
    const pendingSeed = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:20',
      priority: 'seed',
      task: pendingSeedTask,
    });
    const user = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:30',
      priority: 'user',
      task: () => userDeferred.promise,
    });

    await expect(pendingSeed).resolves.toEqual({ status: 'superseded' });
    expect(pendingSeedTask).not.toHaveBeenCalled();
    userDeferred.resolve(quote(`0x${'c'.repeat(64)}`, 300n, 30n));
    await expect(user).resolves.toMatchObject({ status: 'completed' });
    activeSeedDeferred.resolve(quote(`0x${'a'.repeat(64)}`, 100n, 10n));
    await expect(activeSeed).resolves.toEqual({ status: 'superseded' });
    expect(pendingSeedTask).not.toHaveBeenCalled();
  });

  it('keeps seed and user requests separate even when their amount keys match', async () => {
    const seedDeferred = deferredQuote();
    const userDeferred = deferredQuote();
    const userTask = vi.fn(() => userDeferred.promise);
    const seed = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:10',
      priority: 'seed',
      task: () => seedDeferred.promise,
    });
    const user = requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:10',
      priority: 'user',
      task: userTask,
    });

    expect(user).not.toBe(seed);
    expect(userTask).toHaveBeenCalledOnce();
    userDeferred.resolve(quote(`0x${'b'.repeat(64)}`, 200n, 10n));
    await expect(user).resolves.toMatchObject({ status: 'completed' });
    seedDeferred.resolve(quote(`0x${'a'.repeat(64)}`, 100n, 10n));
    await expect(seed).resolves.toEqual({ status: 'superseded' });
  });

  it('exposes one consumable signal only when an existing route hash changes', async () => {
    await setRouteFiRouteCacheEntry({ context: exactIn, quote: quote(`0x${'a'.repeat(64)}`) });
    expect(consumeRouteFiRouteChange(exactIn)).toBe(false);
    await requestRouteFiBestRefresh({
      context: exactIn,
      amountKey: 'exactIn:10',
      priority: 'user',
      task: () => Promise.resolve(quote(`0x${'b'.repeat(64)}`)),
    });
    expect(consumeRouteFiRouteChange(exactIn)).toBe(true);
    expect(consumeRouteFiRouteChange(exactIn)).toBe(false);
  });
});
