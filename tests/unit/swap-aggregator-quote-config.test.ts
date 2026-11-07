import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pinnedQuoteConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-config-schema';
import { assertAdapterConfig, installQuoteConfig, rejectAdapterConfig, resetQuoteConfigForTests, validateQuoteConfig, waitForQuoteConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/adapter-config';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { getMarketConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/market-config';
import { startPageQuoteConfig } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/page-quote-config';
import { describeError } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator';

beforeEach(() => resetQuoteConfigForTests());
afterEach(() => resetQuoteConfigForTests());
it('one page request is shared by callers and chains; helpers wait for the same snapshot', async () => {
  let resolve!:(r:Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>((r) => { resolve = r; }));
  const first = startPageQuoteConfig(fetcher), second = startPageQuoteConfig(fetcher);
  const prepared = vi.fn();const helper = waitForQuoteConfig(56).then(prepared);
  expect(first).toBe(second);expect(prepared).not.toHaveBeenCalled();expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0]).toEqual(['https://api.muskswap.ai/quote/config', expect.objectContaining({ cache: 'no-store' })]);
  resolve(Response.json(pinnedQuoteConfig()));await Promise.all([first, helper]);
  await waitForQuoteConfig(1);await startPageQuoteConfig(fetcher);expect(fetcher).toHaveBeenCalledOnce();
});
it('moves protocol, factory, metadata and internal adapter mappings together, retaining executor and helper addresses', () => {
  const config = pinnedQuoteConfig(), before = getAggregatorDeployment(56)!, market = getMarketConfig(56)!;
  const next = '0x1111111111111111111111111111111111111111', internal = '0x2222222222222222222222222222222222222222';
  config.chains[56].adapters.FstSwapV2Adapter = next;config.chains[56].adapters.FlapCurveAdapter = internal;
  installQuoteConfig(validateQuoteConfig(config, pinnedQuoteConfig()));
  const after = getAggregatorDeployment(56)!;
  expect(after.contracts.FstSwapV2Adapter).toBe(next);expect(after.contracts.FlapCurveAdapter).toBe(internal);
  expect(getMarketConfig(56)!.deployment.contracts.FlapCurveAdapter).toBe(internal);
  for (const [factory, adapter] of Object.entries(before.sourceAdapters!)) if (adapter.toLowerCase() === before.contracts.FstSwapV2Adapter!.toLowerCase()) expect(after.sourceAdapters![factory]).toBe(next);
  if (before.adapterMetadata?.[before.contracts.FstSwapV2Adapter!.toLowerCase()]) expect(after.adapterMetadata![next]).toEqual(before.adapterMetadata[before.contracts.FstSwapV2Adapter!.toLowerCase()]);
  expect(after.revision).not.toBe(before.revision);expect(after.contracts.SwapExecutor).toBe(before.contracts.SwapExecutor);
  expect(after.contracts.FixedRouteQuoter).toBe(before.contracts.FixedRouteQuoter);expect(getMarketConfig(56)!.deployment.contracts.MarketLens).toBe(market.deployment.contracts.MarketLens);
  expect(after.contracts.GeniusCurveAdapter).toBe(getMarketConfig(56)!.deployment.contracts.GeniusCurveAdapter);
});
it('rejects missing roles, zero adapters and an attempted executor replacement', () => {
  const pinned = pinnedQuoteConfig();
  for (const mutate of [
    (c:typeof pinned) => { delete c.chains[56].adapters.PancakeV2Adapter; },
    (c:typeof pinned) => { c.chains[56].adapters.PancakeV2Adapter = `0x${'0'.repeat(40)}`; },
    (c:typeof pinned) => { c.chains[56].executor = '0x1111111111111111111111111111111111111111'; },
  ]) { const config = structuredClone(pinned);mutate(config);expect(() => validateQuoteConfig(config, pinned)).toThrow('QUOTE_CONFIG_INVALID'); }
});
it('failed configuration never uses bundled addresses or retries in the same page', async () => {
  const fetcher = vi.fn(async () => new Response('', { status: 503 }));
  await expect(startPageQuoteConfig(fetcher)).rejects.toThrow('QUOTE_CONFIG_UNAVAILABLE');
  await expect(waitForQuoteConfig(56)).rejects.toThrow('QUOTE_CONFIG_UNAVAILABLE');
  await expect(startPageQuoteConfig(fetcher)).rejects.toThrow();expect(fetcher).toHaveBeenCalledOnce();
  expect(() => assertAdapterConfig(56)).toThrow('QUOTE_CONFIG_UNAVAILABLE');
});
it('a mismatch blocks only the affected chain with the requested refresh message', async () => {
  let failure:unknown;try { rejectAdapterConfig(56); } catch (error) { failure = error; }
  expect(describeError(failure).message).toBe('报价功能已更新，麻烦进行页面刷新，再重新报价。');
  await expect(waitForQuoteConfig(56)).rejects.toThrow('QUOTE_ADAPTER_CONFIG_CHANGED');
  await expect(waitForQuoteConfig(1)).resolves.toBeUndefined();
});

it('a frontend-first Genius release leaves old backend behavior unchanged and activates only from the page config', () => {
  const old = pinnedQuoteConfig();installQuoteConfig(validateQuoteConfig(old, pinnedQuoteConfig()));
  const before = getMarketConfig(56)!;
  expect(before.sources).toHaveLength(6);
  const next = structuredClone(old), reader = '0x3333333333333333333333333333333333333333';
  next.chains[56].genius = { generation: 5, reader };
  next.chains[56].adapters.GeniusCurveAdapter = '0x4444444444444444444444444444444444444444';
  installQuoteConfig(validateQuoteConfig(next, pinnedQuoteConfig()));
  const after = getMarketConfig(56)!;
  expect(after.sources).toHaveLength(7);
  expect(after.sources.slice(-3).every((s) => s.reader === reader)).toBe(true);
  expect(after.sources[after.sources.length - 1].registry).toBe('0x52609d5dc0f34b4d077dc6f568b17beb0878ab67');
  expect(after.deployment.contracts.GeniusCurveAdapter).toBe(next.chains[56].adapters.GeniusCurveAdapter);
  expect(after.deployment.executor).toBe(before.deployment.executor);
  expect(after.deployment.contracts.TokenPriceLens).toBe(before.deployment.contracts.TokenPriceLens);
  expect(after.deployment.revision).not.toBe(before.deployment.revision);
  installQuoteConfig(validateQuoteConfig(old, pinnedQuoteConfig()));
  expect(getMarketConfig(56)!.sources).toEqual(before.sources);
});

it('rejects invalid Genius activation without broadening chain or helper configuration', () => {
  for (const [chain, genius] of [[1, { generation: 5, reader: '0x3333333333333333333333333333333333333333' }],
    [56, { generation: 6, reader: '0x3333333333333333333333333333333333333333' }], [56, { generation: 5, reader: `0x${'0'.repeat(40)}` }]]) {
    const config = pinnedQuoteConfig();(config.chains[chain as number] as any).genius = genius;
    expect(() => validateQuoteConfig(config, pinnedQuoteConfig())).toThrow('QUOTE_CONFIG_INVALID');
  }
});
