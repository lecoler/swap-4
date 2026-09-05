import { afterEach, describe, expect, it, vi } from 'vitest';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';
import { buildBscInternalAggregatorIntent } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';
import { appendBscInternalMarketLeg } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-route';
import {
  buildBscInternalAggregatorRouteCacheContext,
  clearBscInternalAggregatorRouteCacheForTests,
  getBscInternalAggregatorRouteCacheEntry,
  requestBscInternalAggregatorSeed,
  runBscInternalAggregatorBackgroundSingleFlight,
  runBscInternalAggregatorUserSingleFlight,
  setBscInternalAggregatorRouteCacheEntry,
} from '../../src/ecosystems/evm/domains/quotes/cache/bsc-internal-aggregator-route-cache';

const raised = '0x2222222222222222222222222222222222222222' as const;
const main = '0x1111111111111111111111111111111111111111' as const;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function cacheFixture() {
  const intent = buildBscInternalAggregatorIntent({
    profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
    match: { kind: 'fourmeme' as const, mainTokenAddress: main, raisedTokenAddress: raised, isSell: false },
    inputToken: { chainId: 56, address: raised, symbol: 'R', name: 'R', decimals: 18 },
    outputToken: { chainId: 56, address: main, symbol: 'MAIN', name: 'MAIN', decimals: 18 },
    actualRaisedTokenAddress: raised,
    capabilityRevision: 'revision',
    quoteSide: 'exactIn',
  })!;
  const context = buildBscInternalAggregatorRouteCacheContext(intent);
  const route = {
    ...appendBscInternalMarketLeg({ intent }),
    routeHash: `0x${'56'.repeat(32)}` as const,
  };
  return { context, route };
}

describe('BSC 内盘聚合 Route cache', () => {
  afterEach(async () => clearBscInternalAggregatorRouteCacheForTests());

  it('key 不包含金额与滑点，cache 只保存 Route 和基线金额', async () => {
    const { context, route } = cacheFixture();
    await setBscInternalAggregatorRouteCacheEntry({
      context,
      route,
      amountIn: 1n,
      amountOut: 2n,
      settlementAmountIn: 3n,
    });
    const cached = await getBscInternalAggregatorRouteCacheEntry(context);

    expect(context.key).not.toContain('slippage');
    expect(cached).toMatchObject({
      route,
      baselineAmountIn: 1n,
      baselineAmountOut: 2n,
      baselineSettlementAmountIn: 3n,
      entrySchemaVersion: 3,
      approvalSpender: context.approvalSpender,
    });
    expect(cached).not.toHaveProperty('amountOutMin');
    expect(cached).not.toHaveProperty('recipient');
    expect(cached).not.toHaveProperty('calldata');
  });

  it('同一 context 的用户请求只运行 active 和最后一个 pending identity', async () => {
    const { context } = cacheFixture();
    const active = deferred<string>();
    const latest = deferred<string>();
    const guards: Array<() => boolean> = [];
    const first = runBscInternalAggregatorUserSingleFlight(context, 'first', async (isLatest) => {
      guards.push(isLatest);
      return active.promise;
    });
    await Promise.resolve();
    const superseded = runBscInternalAggregatorUserSingleFlight(context, 'second', async () => 'second');
    const supersededAssertion = expect(superseded).rejects.toThrow('REQUEST_SUPERSEDED');
    const third = runBscInternalAggregatorUserSingleFlight(context, 'third', async (isLatest) => {
      guards.push(isLatest);
      return latest.promise;
    });

    await supersededAssertion;
    expect(guards[0]?.()).toBe(false);
    active.resolve('first');
    await expect(first).resolves.toBe('first');
    await Promise.resolve();
    expect(guards[1]?.()).toBe(true);
    latest.resolve('third');
    await expect(third).resolves.toBe('third');
  });

  it('前台报价占用 lane 时跳过后台发现，不得 supersede 当前金额请求', async () => {
    const { context } = cacheFixture();
    const foregroundDone = deferred<string>();
    const foreground = runBscInternalAggregatorUserSingleFlight(
      context,
      'foreground:0.0065',
      async () => foregroundDone.promise,
    );
    await Promise.resolve();
    const backgroundTask = vi.fn(async () => 'background');

    await expect(runBscInternalAggregatorBackgroundSingleFlight(
      context,
      'background:best-route',
      backgroundTask,
    )).resolves.toBeUndefined();
    expect(backgroundTask).not.toHaveBeenCalled();

    foregroundDone.resolve('foreground');
    await expect(foreground).resolves.toBe('foreground');
  });

  it('后台发现先运行时，后续前台报价保留为 pending 且不会被第二个后台任务替换', async () => {
    const { context } = cacheFixture();
    const backgroundDone = deferred<string>();
    const background = runBscInternalAggregatorBackgroundSingleFlight(
      context,
      'background:first',
      async () => backgroundDone.promise,
    );
    await Promise.resolve();
    const foreground = runBscInternalAggregatorUserSingleFlight(
      context,
      'foreground:0.0065',
      async () => 'foreground',
    );
    const skippedTask = vi.fn(async () => 'background:second');

    await expect(runBscInternalAggregatorBackgroundSingleFlight(
      context,
      'background:second',
      skippedTask,
    )).resolves.toBeUndefined();
    expect(skippedTask).not.toHaveBeenCalled();
    backgroundDone.resolve('background:first');
    await expect(background).resolves.toBe('background:first');
    await expect(foreground).resolves.toBe('foreground');
  });

  it('新用户请求 supersede 已运行 seed，迟到 seed 不再具备写入资格', async () => {
    const { context, route } = cacheFixture();
    const entry = await setBscInternalAggregatorRouteCacheEntry({
      context,
      route,
      amountIn: 1n,
      amountOut: 2n,
      settlementAmountIn: 3n,
      now: 0,
    });
    const seedDone = deferred<void>();
    let seedIsLatest: (() => boolean) | undefined;
    const seed = requestBscInternalAggregatorSeed({
      context,
      entry: entry!,
      now: 30_001,
      task: async (isLatest) => {
        seedIsLatest = isLatest;
        await seedDone.promise;
      },
    });
    await Promise.resolve();
    expect(seedIsLatest?.()).toBe(true);

    await expect(runBscInternalAggregatorUserSingleFlight(
      context,
      'foreground',
      async (isLatest) => {
        expect(isLatest()).toBe(true);
        return 'foreground';
      },
    )).resolves.toBe('foreground');
    expect(seedIsLatest?.()).toBe(false);
    seedDone.resolve();
    await seed;
  });

  it('最新 seed 失败时记录退避，但后台错误不向调用方抛出', async () => {
    const { context, route } = cacheFixture();
    const entry = await setBscInternalAggregatorRouteCacheEntry({
      context,
      route,
      amountIn: 1n,
      amountOut: 2n,
      settlementAmountIn: 3n,
      now: 0,
    });
    const seed = requestBscInternalAggregatorSeed({
      context,
      entry: entry!,
      now: 30_001,
      task: async () => {
        throw new Error('temporary seed failure');
      },
    });

    await expect(seed).resolves.toBeUndefined();
    expect(entry?.refreshFailures).toBe(1);
    expect(entry?.refreshCooldownUntil).toBeGreaterThan(Date.now());
  });
});
