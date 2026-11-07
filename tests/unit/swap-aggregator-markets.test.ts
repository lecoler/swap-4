import { describe, it, expect, vi, afterEach } from 'vitest';
import * as marketClients from '../../src/ecosystems/evm/domains/swap-aggregator/market-client';
import { AGGREGATOR_SELECTION_CAPABILITY, prepareMarketSelection, selectedMarkets } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/selection';
import { encodeFunctionResult, decodeFunctionResult, decodeFunctionData, decodeAbiParameters, parseAbiParameters, keccak256, toHex, type Address } from 'viem';
import { MULTICALL3_READ_ABI } from '../../src/ecosystems/evm/domains/rpc/read-multicall';
import { PONS_HOOK_FEES_ABI, marketFeeScope } from '../../src/ecosystems/evm/domains/swap-aggregator/market-fees';
import { MarketClient, marketSelection } from '../../src/ecosystems/evm/domains/swap-aggregator/market-client';
import { POOL_CLASSIFIER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/PoolClassifier';
import { MARKET_LENS_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/MarketLens';
import { TOKEN_PRICE_LENS_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/TokenPriceLens';
import { createRobinhoodMarketConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/market-config';
import { marketBoundary, marketPool, mapMarketDetails, marketPairTokens, marketDiscoveryTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/market-mapper';
import { createBscMarketConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/config/bsc-markets';
import { BSC_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/domains/swap-aggregator/config/bsc';
import { getPoolAsset } from '../../src/ecosystems/evm/assets/pool-asset-manifest';
import { rememberPricePools, pricePath } from '../../src/ecosystems/evm/domains/swap-aggregator/price-pools';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { computeV3PoolAddress, managerPoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { Classification, MarketDeployment, MarketInfo } from '../../src/ecosystems/evm/domains/swap-aggregator/market-types';
import type { Candidates, Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { selectMarketDetails } from '../../src/ecosystems/evm/domains/trading/market-details';
const a = (n:number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const hash = `0x${'0'.repeat(64)}` as const;
const deployment:MarketDeployment = { chainId: 4663, revision: 'test', executor: a(100), contracts: { PonsV1Reader: a(1), PonsV2Reader: a(2), FlapReader: a(3), DopplerReader: a(4), MarketLens: a(5), PoolClassifier: a(6), TokenPriceLens: a(7), PonsV2CurveAdapter: a(8), FlapCurveAdapter: a(9) } };
const config = createRobinhoodMarketConfig(deployment);
const classification = (token:Address, extra:Partial<Classification> = {}):Classification => ({ schemaVersion: 1, readStatus: 0, validFields: 1n, token, platformId: hash, launchStage: 0, rawStatus: 0n, executionProtocol: 0, quoteToken: a(0),
  pool: { protocol: 0, factory: a(0), pool: a(0), manager: a(0), stateView: a(0), key: EMPTY_BOUNDARY.pool.key }, marketRef: { chainId: 4663n, token, source: config.sources[0], sourceRevision: hash, marketId: hash, stage: 0, protocol: 0, market: a(0) }, canBuy: false, canSell: false, supportsRecipient: false, diagnostics: hash, ...extra });
const curve = (token = a(30)):Classification => classification(token, { readStatus: 1, validFields: 7n, launchStage: 1, executionProtocol: 4, quoteToken: a(31), canBuy: true, canSell: true, platformId: keccak256(toHex('flap-tax')) });
const info = (c:Classification):MarketInfo => ({ classification: c, raisedAmount: 0n, targetRaisedAmount: 0n, availableAmount: 0n, availableToken: c.token, progressBps: 0, progressBasis: hash, buyTaxBps: 0n, sellTaxBps: 0n, transferTaxBps: 0n, protocolFeeBps: 0n, creatorFeeBps: 0n, accountQuota: 0n, capabilityRevision: hash, quotePrice: { mantissa: 0n, exponent10: 0 } });
describe('market lifecycle and uniform helper ABI', () => {
  it.each([false, true])('enables Metric price pools only after a verified price-lens deployment (enabled=%s)', async (metricPrices) => {
    const call = vi.fn().mockResolvedValue({ data: encodeFunctionResult({ abi: TOKEN_PRICE_LENS_ABI, functionName: 'getTokenPrices', result: [] }) });
    const client = new MarketClient({ ...config, sources: [], deployment: { ...deployment, metricPrices } }, { call } as never);
    const pool = { ...classification(a(30)).pool, protocol: 7, factory: a(88), pool: a(89) };
    await client.prices([a(30)], new Map([[a(30), [pool]]]));
    expect(call).toHaveBeenCalledOnce();
    const request = call.mock.calls[0][0];
    expect(request.account).toBe(a(0));
    const decoded = decodeFunctionData({ abi: TOKEN_PRICE_LENS_ABI, data: request.data });
    expect(decoded.args?.[0][0].path).toHaveLength(metricPrices ? 1 : 0);
  });
  it('maps a verified Flap V3 graduation into ordinary discovery with its configured Pancake fee', () => {
    const bsc:MarketDeployment = { ...deployment, chainId: 56, contracts: { ...deployment.contracts,
      FourMemeReader: a(60), OpenFourReader: a(61), CheeseReader: a(62) } };
    const cfg = createBscMarketConfig(bsc), source = cfg.sources.find((s) => s.reader === bsc.contracts.FlapReader)!;
    const factory = '0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865', quoteToken = BSC_AGGREGATOR_PROFILE.wrappedNative;
    expect(decodeAbiParameters(parseAbiParameters('(uint8,address,address,address)'), source.config)[0]
      .map((v) => String(v).toLowerCase())).toEqual(['8', '0xca143ce32fe78f1f7019d7d551a6402fc5350c73', quoteToken.toLowerCase(), factory]);
    const token = '0xbab528425edb1e0e36d3719bc3307d9c8cce8888';
    const c = classification(token, { readStatus: 1, validFields: 7n, platformId: keccak256(toHex('flap')),
      launchStage: 3, executionProtocol: 2, quoteToken, canBuy: true, canSell: true,
      pool: { ...curve().pool, protocol: 2, factory, pool: '0x0459f493ae6ce91953012097ce24f7c851a697c9' } });
    const p = marketPool(c, { v3Sources: BSC_AGGREGATOR_PROFILE.sources.v3Sources, initCodeHashes: BSC_AGGREGATOR_PROFILE.initCodeHashes })!;
    expect(p).toMatchObject({ protocol: 1, source: factory, pool: c.pool.pool, key: { fee: 2500 } });
    expect(marketBoundary(c, false, bsc)).toBeUndefined();
    expect(marketDiscoveryTokens([c])).toEqual([quoteToken.toLowerCase()]);
    expect(mapMarketDetails([info(c)], [{ chainId: 56, address: token, decimals: 18, symbol: 'F' }], 'f', new Map()).details).toEqual([]);
  });
  it.each([false, true])('encodes legacy and optional configurable Genius boundaries without changing their ABI (v5=%s)', (v5) => {
    const bsc:MarketDeployment = { ...deployment, chainId: 56, contracts: { ...deployment.contracts,
      FourMemeReader: a(60), OpenFourReader: a(61), CheeseReader: a(62), GeniusReader: a(63), GeniusCurveAdapter: a(64) } };
    const cfg = createBscMarketConfig(bsc, v5);
    expect(cfg.sources).toHaveLength(v5 ? 7 : 6);
    expect(cfg.sources.slice(4, 6).map((s) => s.registry)).toEqual(['0x37ee8aee29c5efd3c1a7eda6df3f510779928a37', '0x78eae9537c0ef90dfe9b7ae964682fe8138afe31']);
    expect(createBscMarketConfig({ ...bsc, contracts: { ...bsc.contracts, GeniusCurveAdapter: undefined } }).sources).toHaveLength(4);
    for (const source of cfg.sources.slice(4)) {
      const c = { ...curve(), platformId: keccak256(toHex('genius-fun')), supportsRecipient: true,
        marketRef: { ...curve().marketRef, chainId: 56n, source, market: a(70) } };
      const buy = marketBoundary(c, false, bsc)!, sell = marketBoundary(c, true, bsc)!;
      expect(buy).toMatchObject({ internalMarket: true, adapter: a(64), tokenIn: c.quoteToken, tokenOut: c.token });
      expect(sell).toMatchObject({ tokenIn: c.token, tokenOut: c.quoteToken });
      expect(decodeAbiParameters(parseAbiParameters('(uint8,address,address,address,address)'), buy.data)[0].map((s) => String(s).toLowerCase()))
        .toEqual(['1', source.registry, a(70), c.token, c.quoteToken]);
    }
    expect(config.sources.some((s) => s.reader === a(63))).toBe(false);
  });
  it('preserves graduated Genius Infinity identity, quote currency, scoped taxes and icon without a raising card', () => {
    const base = curve();
    const c = { ...base, platformId: keccak256(toHex('genius-fun')), launchStage: 3, executionProtocol: 5,
      validFields: 7n | 128n | 256n, pool: { ...base.pool, protocol: 5, manager: a(60), parameters: toHex(200n << 16n | 128n, { size: 32 }),
        key: { currency0: base.token, currency1: base.quoteToken, hooks: a(61), fee: 0, tickSpacing: 200 } } };
    const p = marketPool(c)!;
    expect(p).toMatchObject({ protocol: 4, source: a(60), infinityKey: { poolManager: a(60), parameters: c.pool.parameters } });
    expect(marketBoundary(c, false, deployment)).toBeUndefined();
    expect(marketDiscoveryTokens([c])).toEqual([c.quoteToken]);
    const snapshot = mapMarketDetails([{ ...info(c), buyTaxBps: 200n, sellTaxBps: 900n }], [{ chainId: 56, address: c.token, decimals: 18, symbol: 'G' }], 'g', new Map());
    expect(snapshot.details).toEqual([]);
    expect(snapshot.taxPolicy!.tokens[c.token]).toMatchObject({ routeScope: `${a(60)}:${managerPoolId(p)}`, buyExactOutBasisBps: 196, buyTaxBps: 200, sellTaxBps: 900, sellExactOutBasisBps: 825 });
    expect(getPoolAsset('Genius.fun（PancakeSwap Infinity CL）')?.src).toBe('/assets/pools/geniusfun.webp');
  });
  it.each(['valid', 'failed', 'malformed', 'other-token', 'other-pool'] as const)('reads pool-scoped graduated fees in the same details RPC: %s', async (outcome) => {
    const c = classification(a(30), { readStatus: 1, validFields: 3463n, launchStage: 3, executionProtocol: 3,
      platformId: keccak256(toHex('pons-v2')), quoteToken: a(0),
      pool: { ...curve().pool, protocol: 3, manager: a(60), key: { currency0: a(0), currency1: a(30), fee: 0, tickSpacing: 200, hooks: a(61) } } });
    const other = curve(a(32));
    const refreshed = outcome === 'other-pool' ? { ...c, pool: { ...c.pool, key: { ...c.pool.key, hooks: a(62) } } } : c;
    const hook = encodeFunctionResult({ abi: PONS_HOOK_FEES_ABI, functionName: 'launches', result:
      [true, false, outcome === 'other-token' ? a(99) : a(30), a(0), a(1), a(2), a(3), 1000, 0, 0, 100, 0, false] });
    const lensData = encodeFunctionResult({ abi: MARKET_LENS_ABI, functionName: 'refreshMarkets', result: [info(other), info(refreshed)] });
    const expected = decodeFunctionResult({ abi: MARKET_LENS_ABI, functionName: 'refreshMarkets', data: lensData });
    const call = vi.fn().mockResolvedValue({ data: encodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3', result: [
      { success: true, returnData: lensData },
      { success: outcome !== 'failed', returnData: outcome === 'malformed' ? '0x1234' : hook },
    ] }) });
    const client = new MarketClient(config, { call, request: vi.fn() } as never);
    const result = await client.inspect([other, c]);
    expect(call).toHaveBeenCalledOnce();
    const calls = decodeFunctionData({ abi: MULTICALL3_READ_ABI, data: call.mock.calls[0][0].data }).args[0];
    expect(calls).toHaveLength(2);
    expect(calls[1].target.toLowerCase()).toBe(c.pool.key.hooks);
    expect(result[0]).toEqual(expected[0]);
    if (outcome === 'valid') {
      expect(result[1]).toMatchObject({ buyTaxBps: 1100n, sellTaxBps: 1100n, protocolFeeBps: 100n, creatorFeeBps: 1000n,
        feeScope: marketFeeScope(c), feeExactOutBasisBps: 990 });
      const taxes = mapMarketDetails(result, [{ chainId: 4663, address: c.token, decimals: 18, symbol: 'T' }], 'r', new Map()).taxPolicy!.tokens[c.token];
      expect(taxes).toMatchObject({ routeScope: marketFeeScope(c), buyTaxBps: 1100, buyExactOutBasisBps: 990 });
      expect(taxes.transferTaxBps).toBeUndefined();
    } else expect(result[1]).toEqual(expected[1]);
  });
  it('supplies verified fundraising currencies for curves and live V4 markets without forcing a live market boundary', () => {
    const live = { ...curve(a(32)), executionProtocol: 3, launchStage: 4, quoteToken: a(33) };
    expect(marketDiscoveryTokens([curve(), live, { ...live, quoteToken: `0x${a(33).slice(2).toUpperCase()}` }])).toEqual([a(31), a(33)]);
    expect(marketDiscoveryTokens([classification(a(34)), { ...curve(), readStatus: 2 }, { ...curve(), validFields: 1n }])).toEqual([]);
    expect(marketBoundary(live, false, deployment)).toBeUndefined();
  });
  afterEach(() => vi.restoreAllMocks());
  it('waits for shared classification when an amount quote races selection or reverses its direction', async () => {
    let finish!:(value:{ data: `0x${string}` }) => void;
    const call = vi.fn(() => new Promise<{ data: `0x${string}` }>((resolve) => { finish = resolve; }));
    const client = new MarketClient(config, { call, request: vi.fn() } as never);
    vi.spyOn(marketClients, 'getMarketClient').mockReturnValue(client);
    const tokens = [a(31), a(30)].map((address) => ({ chainId: 4663, address, symbol: 'T', decimals: 18 }));
    const plan = AGGREGATOR_SELECTION_CAPABILITY.buildPoolSelectionPlan({ chainId: 4663, tokens, skipPoolDetection: false });
    const buy = prepareMarketSelection(4663, a(31), a(30));
    const sell = prepareMarketSelection(4663, a(30), a(31));
    const cancelled = new AbortController();
    const obsolete = prepareMarketSelection(4663, a(31), a(30), cancelled.signal).catch((error) => error);
    cancelled.abort();
    expect(call).toHaveBeenCalledOnce();
    finish({ data: encodeFunctionResult({ abi: POOL_CLASSIFIER_ABI, functionName: 'classifyTokens', result: [classification(a(31)), curve()] }) });
    expect(await buy).toMatchObject({ ready: true, internal: true });
    expect((await buy).input.token.toLowerCase()).toBe(a(31));
    expect((await buy).output.token.toLowerCase()).toBe(a(30));
    expect(await sell).toMatchObject({ ready: true, internal: true });
    expect((await sell).input.token.toLowerCase()).toBe(a(30));
    expect((await sell).output.token.toLowerCase()).toBe(a(31));
    expect(await obsolete).toMatchObject({ name: 'AbortError' });
    await AGGREGATOR_SELECTION_CAPABILITY.resolvePoolSelection({ chainId: 4663, tokens, plan, result: { values: {} } as never, execute: vi.fn() });
    AGGREGATOR_SELECTION_CAPABILITY.buildPoolSelectionPlan({ chainId: 4663, tokens: [...tokens].reverse(), skipPoolDetection: false });
    expect(selectedMarkets(4663, a(31), a(30))?.ready).toBe(true);
    expect((await prepareMarketSelection(4663, a(30), a(31))).ready).toBe(true);
    expect(call).toHaveBeenCalledOnce();
  });
  it('does not fall back to an ordinary quote when identification or the current direction is unavailable', async () => {
    const call = vi.fn().mockResolvedValue({ data: encodeFunctionResult({ abi: POOL_CLASSIFIER_ABI, functionName: 'classifyTokens', result: [curve(), classification(a(31))] }) });
    const client = new MarketClient(config, { call, request: vi.fn() } as never);
    vi.spyOn(marketClients, 'getMarketClient').mockReturnValue(client);
    await prepareMarketSelection(4663, a(30), a(31));
    const invalid = { ...curve(), launchStage: 2, canBuy: false, canSell: false };
    call.mockResolvedValueOnce({ data: encodeFunctionResult({ abi: MARKET_LENS_ABI, functionName: 'refreshMarkets', result: [info(invalid)] }) });
    await client.inspect([curve()]);
    await expect(prepareMarketSelection(4663, a(30), a(31))).rejects.toThrow();
    expect(selectedMarkets(4663, a(30), a(31))?.ready).toBe(false);
  });
  it('publishes actual fundraising pairs for the shared selector without substituting user endpoints', () => {
    const tokens = [a(30), a(31), a(32), a(33)].map((address) => ({ chainId: 4663, address, symbol: 'T', decimals: 18 }));
    expect(marketPairTokens([curve()], tokens)).toEqual(tokens.slice(0, 2));
    expect(marketPairTokens([curve(), { ...curve(a(32)), quoteToken: a(31) }], tokens)).toEqual(tokens.slice(0, 3));
    expect(marketPairTokens([{ ...curve(), launchStage: 3 }], tokens)).toEqual([]);
    expect(marketPairTokens([curve()], [tokens[0], tokens[3]])).toEqual([]);
  });
  it('coalesces duplicate and concurrent classifications without an amount or wallet', async () => {
    let done!:(v:{ data: `0x${string}` }) => void;
    const call = vi.fn(() => new Promise<{ data: `0x${string}` }>((r) => { done = r; }));
    const client = new MarketClient(config, { call, request: vi.fn() } as never);
    const first = client.classify([a(30), a(31), a(30)]), second = client.classify([a(31)]);
    expect(call).toHaveBeenCalledTimes(1);
    done({ data: encodeFunctionResult({ abi: POOL_CLASSIFIER_ABI, functionName: 'classifyTokens', result: [curve(), classification(a(31))] }) });
    expect((await first).map((v) => v.token.toLowerCase())).toEqual([a(30), a(31), a(30)]);expect(await second).toHaveLength(1);
    await client.classify([a(30)]);expect(call).toHaveBeenCalledTimes(1);
  });
  it('keeps a pending quote identity across classification expiry while still refreshing new reads', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    const before = [curve(), classification(a(31))];
    const call = vi.fn().mockResolvedValue({ data: encodeFunctionResult({ abi: POOL_CLASSIFIER_ABI, functionName: 'classifyTokens', result: before }) });
    const client = new MarketClient(config, { call, request: vi.fn() } as never);
    expect(client.routingRevision(a(30), a(31))).toBeUndefined();
    const classified = await client.classify([a(30), a(31)]);
    const revision = client.routingRevision(a(30), a(31));
    expect(revision).toBe(marketSelection(client, classified[0], classified[1]).revision);
    clock.mockReturnValue(116_000);
    expect(client.peek(a(30))).toBeUndefined();
    expect(client.routingRevision(a(30), a(31))).toBe(revision);
    await client.classify([a(30), a(31)]);
    expect(call).toHaveBeenCalledTimes(2);
    expect(client.routingRevision(a(30), a(31))).toBe(revision);
    const graduated = { ...before[0], launchStage: 3, executionProtocol: 1 };
    call.mockResolvedValue({ data: encodeFunctionResult({ abi: MARKET_LENS_ABI, functionName: 'refreshMarkets', result: [info(graduated)] }) });
    await client.inspect([before[0]]);
    expect(client.routingRevision(a(30), a(31))).not.toBe(revision);
    client.invalidate(a(30));
    expect(client.routingRevision(a(30), a(31))).toBeUndefined();
  });
  it('blocks failed, conflicting and transition identities without treating them as ordinary', () => {
    const client = new MarketClient(config, { call: vi.fn(), request: vi.fn() } as never);
    for (const c of [classification(a(30), { readStatus: 2 }), classification(a(30), { readStatus: 3 }), curve(a(30))]) {
      const failed = c.readStatus === 1 ? { ...c, launchStage: 2 } : c;
      expect(marketSelection(client, failed, classification(a(31))).ready).toBe(false);
    }
    const result = marketSelection(client, classification(a(31)), curve());expect(result.ready).toBe(true);expect(result.internal).toBe(true);expect(result.supportsRecipient).toBe(false);
    expect(marketSelection(client, classification(a(31)), { ...curve(), executionProtocol: 2, supportsRecipient: true }).internal).toBe(true);
  });
  it('refreshes stage identity and keeps account-dependent details outside public cache', async () => {
    const after = { ...curve(), launchStage: 3, executionProtocol: 1 };
    const call = vi.fn().mockResolvedValue({ data: encodeFunctionResult({ abi: MARKET_LENS_ABI, functionName: 'refreshMarkets', result: [info(after)] }) });
    const client = new MarketClient(config, { call, request: vi.fn() } as never);
    await client.inspect([curve()]);expect(client.peek(a(30))?.launchStage).toBe(3);
    await client.inspect([after], a(80));expect(call).toHaveBeenCalledTimes(2);
    await client.inspect([after]);expect(call).toHaveBeenCalledTimes(2);
  });
  it('keeps the quote identity when details arrive, but invalidates execution changes', () => {
    const client = new MarketClient(config, { call: vi.fn(), request: vi.fn() } as never);
    const input = classification(a(31)), output = curve();
    const revision = marketSelection(client, input, output).revision;
    expect(marketSelection(client, input, { ...output, validFields: 399n }).revision).toBe(revision);
    const changes: Partial<Classification>[] = [
      { readStatus: 2 }, { validFields: 1n }, { launchStage: 3 }, { executionProtocol: 2 },
      { quoteToken: a(32) }, { pool: { ...output.pool, pool: a(77) } },
      { canBuy: false }, { canSell: false }, { supportsRecipient: true },
      { marketRef: { ...output.marketRef, market: a(78) } },
    ];
    for (const change of changes) expect(marketSelection(client, input, { ...output, ...change }).revision).not.toBe(revision);
  });
  it('encodes a curve boundary without replacing user endpoints or inventing a pool', () => {
    const boundary = marketBoundary(curve(), false, deployment)!;
    expect(boundary.internalMarket).toBe(true);expect(boundary.tokenIn).toBe(a(31));expect(boundary.tokenOut).toBe(a(30));expect(boundary.pool.pool).toBe(a(0));
    const [hop] = decodeAbiParameters(parseAbiParameters('(uint8,address,address,address,bytes)'), boundary.data);
    expect(hop.map((v) => typeof v === 'string' ? v.toLowerCase() : v)).toEqual([1, config.sources[0].registry, a(30), a(31), '0x']);
    expect(marketBoundary({ ...curve(), launchStage: 3 }, false, deployment)).toBeUndefined();
  });
  it('does not publish absent progress, supply or tax as zero', () => {
    const token = { chainId: 4663, address: a(30), decimals: 18, symbol: 'A' };
    const result = mapMarketDetails([info(curve())], [token], 'r', new Map([[a(30), 18]]));
    expect(result.details[0].progressRate).toBeUndefined();expect(result.details[0].availableAmount).toBeUndefined();expect(result.taxPolicy?.tokens).toEqual({});
  });
  it('does not show historical Pons V1 progress for the two graduated ordinary V3 markets', () => {
    const tokens = ['0x0762c1708f0d23f86b29d6b857121ff7df357506', '0x2c1f6272b41a5a23930bb3df21dac0c76c2db6f8']
      .map((address) => ({ chainId: 4663, address: address as Address, decimals: 18, symbol: 'T' }));
    // Live sample: graduated=true, V3, validFields=15, progressBps=10000.
    const values = tokens.map((token) => ({ ...info(classification(token.address, { readStatus: 1, validFields: 15n,
      launchStage: 3, rawStatus: 1n, executionProtocol: 2, canBuy: true, canSell: true, supportsRecipient: true,
      platformId: keccak256(toHex('pons-v1')) })), progressBps: 10000 }));
    const client = new MarketClient(config, { call: vi.fn(), request: vi.fn() } as never);
    expect(marketSelection(client, values[0].classification, values[1].classification)).toMatchObject({ ready: true, internal: false });
    const snapshot = mapMarketDetails(values, tokens, 'r', new Map());
    expect(snapshot.details).toEqual([]);
    expect(selectMarketDetails(snapshot, tokens[0], tokens[1])).toBeUndefined();
    expect(selectMarketDetails(snapshot, tokens[1], tokens[0])).toBeUndefined();
  });
  it.each([0, 2, 3, 4, 5])('removes fundraising details outside Raising (stage %i) while preserving official taxes', (launchStage) => {
    const c = { ...curve(), validFields: 1023n };
    const observed = { ...info(c), progressBps: 6000, raisedAmount: 6n, targetRaisedAmount: 10n, availableAmount: 4n,
      buyTaxBps: 100n, sellTaxBps: 200n, transferTaxBps: 300n };
    const token = { chainId: 4663, address: c.token, decimals: 0, symbol: 'A' };
    const map = (value:MarketInfo) => mapMarketDetails([value], [token], 'r', new Map([[c.token, 0], [c.quoteToken, 0]]));
    expect(map(observed).details[0]).toMatchObject({ progressRate: 0.6, raisedAmount: '6', saleRaisedAmount: '10', availableAmount: '4' });
    const after = map({ ...observed, classification: { ...c, launchStage, executionProtocol: 1 } });
    expect(after.details).toEqual([]);
    expect(after.taxPolicy?.tokens[c.token]).toMatchObject({ source: 'official', buyTaxBps: 100, sellTaxBps: 200, transferTaxBps: 300 });
    expect(after.taxPolicy?.showPathTax).toBe(true);
  });
  it('keeps the active input fundraising card when the output market is already graduated', () => {
    const raising = { ...info({ ...curve(a(30)), validFields: 15n }), progressBps: 0 };
    const graduated = { ...info({ ...curve(a(32)), launchStage: 3, validFields: 15n }), progressBps: 10000 };
    const tokens = [a(30), a(32)].map((address) => ({ chainId: 4663, address, decimals: 18, symbol: 'T' }));
    const snapshot = mapMarketDetails([raising, graduated], tokens, 'r', new Map());
    expect(snapshot.details).toHaveLength(1);
    expect(selectMarketDetails(snapshot, tokens[0], tokens[1])).toMatchObject({ tokenAddress: a(30), progressRate: 0 });
    expect(selectMarketDetails(snapshot, tokens[1], tokens[0])).toMatchObject({ tokenAddress: a(30), progressRate: 0 });
  });
  it('constructs fixed V3 graph currencies and resolves fee from the verified pool without an extra read', () => {
    const factory = a(91), token = a(30), quoteToken = a(31), initCodeHash = keccak256(toHex('fixture-code'));
    const c = { ...curve(token), executionProtocol: 2, quoteToken,
      pool: { ...curve().pool, protocol: 2, factory, pool: computeV3PoolAddress(factory, token, quoteToken, 600, initCodeHash) } };
    const sources = { v3Sources: [{ factory, feeTiers: [100, 500, 600, 3000] }], initCodeHashes: { [factory]: initCodeHash } };
    const boundary = marketBoundary(c, false, deployment, sources)!;
    expect(boundary.internalMarket).toBe(false);expect(boundary.pool.key.currency0).toBe(token);
    expect(boundary.pool.key.currency1).toBe(quoteToken);expect(boundary.pool.key.fee).toBe(600);
    expect(() => marketBoundary(c, false, deployment, { ...sources, v3Sources: [{ factory, feeTiers: [500] }] })).toThrow('MARKET_V3_FEE_UNCONFIGURED');
  });
  it('keeps raw quote/token units for the shared UI to format once with their respective decimals', () => {
    const c = { ...curve(), validFields: 1n | 16n | 32n | 64n };
    const result = mapMarketDetails([{ ...info(c), raisedAmount: 1_000_000n, targetRaisedAmount: 2_000_000n, availableAmount: 3n * 10n ** 18n }],
      [{ chainId: 4663, address: c.token, decimals: 18, symbol: 'A' }], 'r', new Map([[c.token, 18], [c.quoteToken, 6]]));
    expect(result.details[0]).toMatchObject({ raisedAmount: '1000000', saleRaisedAmount: '2000000', availableAmount: '3000000000000000000', raisedTokenAddress: c.quoteToken });
  });
  it('reuses observed pool identities, ranks only within a pair and bridges native/wrapped', () => {
    const pool = (x:Address, y:Address, id:number):Pool => ({ ...EMPTY_BOUNDARY.pool, pool: a(id), source: a(88), key: { ...EMPTY_BOUNDARY.pool.key, currency0: x, currency1: y } });
    const pools = [pool(a(20), a(21), 40), pool(a(20), a(21), 41), pool(a(21), a(0), 42)];
    rememberPricePools('price-test', { pools, depths: [1n, 9n, 2n] } as unknown as Candidates);
    expect(pricePath('price-test', a(20), [a(10)], a(10))?.map((p) => p.pool)).toEqual([a(41), a(42)]);
    expect(pricePath('other-version', a(20), [a(10)], a(10))).toBeUndefined();
  });
});
