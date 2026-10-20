import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fastQuote } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/fast-quote';
import { backendCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/backend-candidates';
import { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { parseCandidates, stringifyCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { AggregatorCandidateOptions } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import type { Pool, RouteQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { createAggregatorModeQuoteSource } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source';
import * as childRouting from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/child-routing';
import { clearAggregatorRouteMemoryForTests } from '../../src/ecosystems/evm/domains/swap-aggregator/route-cache';
import { clearTransferObservationsForTests } from '../../src/ecosystems/evm/domains/swap-aggregator/transfer-observations';

vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/deployments/fast-quoters', () => ({
  FAST_QUOTERS: Object.fromEntries([1, 56, 8453, 42161, 4663, 196].map((chainId) =>
    [chainId, { address: '0x0000000000000000000000000000000000001234', revision: 'test-fast' }])),
}));
// Selection/classification is complete before these quote flow tests.
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/market-config', () => ({ getMarketConfig: () => undefined }));
const a = '0x55d398326f99059ff775485246999027b3197955', b = '0x87033d521f1a5db206860f2688ca161719f85187';
const request = createDiscoveryRequest(56, a, b);
const options: AggregatorCandidateOptions = { current: () => true, amount: 10n ** 18n, exactOutput: false,
  tokens: ([a, b] as const).map((address) => ({ chainId: 56, address, symbol: 'test', decimals: 18 })),
  context: { recipient: a, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
const quote = { amountIn: options.amount, amountOut: 10n, feeAmount: 0n, feeToken: a, plan: { segments: [], feeNode: 0n } };
function fixture(complete = true) {
  const client = new AggregatorClient(getAggregatorDeployment(56)!);
  const call = vi.spyOn(client, 'call').mockResolvedValue({ result: { status: 0, evaluationComplete: complete, quote } });
  return { client, call };
}
afterEach(() => { vi.restoreAllMocks();vi.unstubAllGlobals(); });
describe('deployed fast quote integration', () => {
  it.each([false, true])('returns a priced stage in one call, with no identity/depth or fee reads (%s)', async (exactOutput) => {
    const { client, call } = fixture();
    const value = await fastQuote(request, client, { ...options, exactOutput });
    expect(call).toHaveBeenCalledOnce();
    expect(call.mock.calls[0][2]).toBe('quote');
    expect(call.mock.calls[0][3][2]).toBe(exactOutput);
    expect(value?.result.quote).toBe(quote);expect(value?.result.evaluationComplete).toBe(false);
  });
  it('does not present incomplete results as a finished fast comparison', async () => {
    const { client, call } = fixture(false);
    expect(await fastQuote(request, client, options)).toBeUndefined();expect(call).toHaveBeenCalledOnce();
  });
  it('discards a completed RPC after the amount/token session changes', async () => {
    const { client, call } = fixture();let current = true;
    call.mockImplementation(async () => { current = false;return { result: { status: 0, evaluationComplete: true, quote } }; });
    await expect(fastQuote(request, client, { ...options, current: () => current })).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('publishes fast while child preparation is pending; the backend still receives the prepared identities', async () => {
    const { client } = fixture();
    let release!: (pools: Pool[]) => void;
    const known = new Promise<Pool[]>((resolve) => { release = resolve; });
    const fetcher = vi.fn(async (_url, init) => {
      const body = parseCandidates(String(init?.body)) as { requestId: string; knownPools: unknown[] };
      expect(body.knownPools).toEqual([]);
      return new Response(stringifyCandidates({ version: 1, type: 'end', requestId: body.requestId, sequence: 1, complete: true }) + '\n');
    }) as unknown as typeof fetch;
    const stream = backendCandidates(request, client, options, { endpoint: '/test', quoter: a, revision: 'test' },
      fastQuote(request, client, options), fetcher, known);
    const first = await stream.next();expect(first.value?.kind).toBe('fast-quote');expect(fetcher).not.toHaveBeenCalled();
    release([]);expect((await stream.next()).done).toBe(true);expect(fetcher).toHaveBeenCalledOnce();
  });
  it('continues the full stream when the fast RPC fails', async () => {
    const { client, call } = fixture();call.mockRejectedValue(Error('RPC_FAILURE'));
    const fetcher = vi.fn(async (_url, init) => {
      const body = parseCandidates(String(init?.body)) as { requestId: string };
      return new Response(stringifyCandidates({ version: 1, type: 'end', requestId: body.requestId, sequence: 1, complete: true }) + '\n');
    }) as unknown as typeof fetch;
    const coverage = vi.fn(), stream = backendCandidates(request, client, { ...options, onCoverage: coverage },
      { endpoint: '/test', quoter: a, revision: 'test' }, fastQuote(request, client, options), fetcher);
    expect((await stream.next()).done).toBe(true);expect(fetcher).toHaveBeenCalledOnce();expect(coverage).toHaveBeenLastCalledWith(true);
  });
  it('publishes a fast result independently while the consumer is processing full candidates', async () => {
    const { client } = fixture();let release!: (value: Awaited<ReturnType<typeof fastQuote>>) => void;
    const fast = new Promise<Awaited<ReturnType<typeof fastQuote>>>((resolve) => { release = resolve; });
    const fetcher = vi.fn(async (_url, init) => {
      const body = parseCandidates(String(init?.body)) as { requestId: string };
      return new Response([
        { version: 1, type: 'candidates', requestId: body.requestId, sequence: 1, pools: [],
          groups: [{ id: 'one', revision: 'one', legs: [], group: { currencies: [a, b], nodes: [], roots: [] } }] },
        { version: 1, type: 'end', requestId: body.requestId, sequence: 2, complete: true },
      ].map(stringifyCandidates).join('\n') + '\n');
    }) as unknown as typeof fetch;
    const onFastQuote = vi.fn(async () => undefined);
    const stream = backendCandidates(request, client, { ...options, onFastQuote, prepareFull: true },
      { endpoint: '/test', quoter: a, revision: 'test' }, fast, fetcher);
    expect((await stream.next()).value?.kind).toBe('layered');
    release(await fastQuote(request, client, options));
    await vi.waitFor(() => expect(onFastQuote).toHaveBeenCalledOnce());
    expect((await stream.next()).value?.kind).toBe('fast-quote');
    expect((await stream.next()).done).toBe(true);
  });
});

describe('selection prequote and actual amount backend requests', () => {
  beforeEach(() => { clearAggregatorRouteMemoryForTests();clearTransferObservationsForTests(); });
  function flowFixture(chainId = 56, exactOutput = false) {
    const deployment = getAggregatorDeployment(chainId)!;
    const context: QuoteRequestContext = { chainId, account: a,
      inputToken: { chainId, address: a, symbol: 'USDT', decimals: 18 },
      outputToken: { chainId, address: b, symbol: 'A', decimals: 18 },
      quoteSide: exactOutput ? 'exactOut' : 'exactIn', payAmount: '100', receiveAmount: '100',
      slippageBps: 100, feeMode: 'FROM_INPUT' };
    const result = (amount = 100n * 10n ** 18n) => {
      const amountIn = exactOutput ? amount / 2n : amount, amountOut = exactOutput ? amount : amount * 2n;
      const quote: RouteQuote = { amountIn, amountOut, feeAmount: 0n, feeToken: a,
        plan: { feeNode: 0n, segments: [{ amountInMax: amountIn, fundingAmount: amountIn, amountOut,
          segment: { adapter: deployment.contracts.UniswapV2Adapter!,
            params: { tokens: [a, b], hopData: ['0x'], context: '0x', recipient: a } } }] } };
      return { result: { status: 0, evaluationComplete: true, quote } };
    };
    const call = vi.spyOn(AggregatorClient.prototype, 'call').mockImplementation(async (_target, _abi, _method, args) =>
      result((args as [{ amount: bigint }])[0].amount));
    const requote = vi.spyOn(AggregatorClient.prototype, 'requote').mockImplementation(async (_plan, amount) => result(amount).result.quote);
    const child = vi.spyOn(childRouting, 'prepareChildRouting').mockResolvedValue(undefined);
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      const body = parseCandidates(String(init?.body)) as { requestId: string };
      return new Response(stringifyCandidates({ version: 1, type: 'end', requestId: body.requestId, sequence: 1, complete: true }) + '\n');
    });
    vi.stubGlobal('fetch', fetcher);
    return { source: createAggregatorModeQuoteSource(), context, call, requote, child, fetcher, result };
  }
  const directions = [1, 56, 8453, 42161, 4663, 196].flatMap((chainId) =>
    [false, true].map((exactOutput) => ({ chainId, exactOutput })));

  it.each(directions)('uses no v2 or child identity request for a successful prequote, then one v2 for the actual amount: $chainId/$exactOutput', async ({ chainId, exactOutput }) => {
    const f = flowFixture(chainId, exactOutput), onRate = vi.fn();
    await f.source.selection!.warmup(f.context, { signal: new AbortController().signal, onRate });
    expect(onRate).toHaveBeenCalledOnce();expect(f.call).toHaveBeenCalledOnce();
    expect(f.fetcher).not.toHaveBeenCalled();expect(f.child).not.toHaveBeenCalled();
    const actual = await f.source.quote({ ...f.context, payAmount: '1', receiveAmount: '1' }, { requestKey: 'actual' });
    expect(f.fetcher).toHaveBeenCalledOnce();expect(f.child).toHaveBeenCalledOnce();
    expect(f.call).toHaveBeenCalledOnce();expect(f.requote).toHaveBeenCalledOnce();
    expect(exactOutput ? actual.outputAmount : actual.inputAmount).toBe((10n ** 18n).toString());
    const body = parseCandidates(String(f.fetcher.mock.calls[0][1]?.body)) as { amount: string; exactOutput: boolean };
    expect(body.amount).toBe((10n ** 18n).toString());expect(body.exactOutput).toBe(exactOutput);
  });

  it.each(['no-route', 'incomplete', 'rpc-error', 'unusable-plan'] as const)('falls back to the backend once when the prequote is %s', async (reason) => {
    const f = flowFixture();
    if (reason === 'rpc-error') f.call.mockRejectedValue(Error('RPC_FAILURE'));
    else f.call.mockResolvedValue({ result: { ...f.result().result,
      status: reason === 'no-route' ? 1 : 0, evaluationComplete: reason !== 'incomplete',
      quote: reason === 'unusable-plan' ? { ...f.result().result.quote, amountOut: 0n } : f.result().result.quote } });
    const search = vi.spyOn(AggregatorClient.prototype, 'search').mockResolvedValue({
      ...f.result().result, failures: [], prunedByK: false, liquidityFiltered: true, depthFiltered: true,
    });
    f.fetcher.mockImplementation(async (_url, init) => {
      const body = parseCandidates(String(init?.body)) as { requestId: string };
      return new Response([
        { version: 1, type: 'candidates', requestId: body.requestId, sequence: 1, pools: [],
          groups: [{ id: 'one', revision: 'one', legs: [], group: { currencies: [a, b], nodes: [], roots: [] } }] },
        { version: 1, type: 'end', requestId: body.requestId, sequence: 2, complete: true },
      ].map(stringifyCandidates).join('\n') + '\n');
    });
    const onRate = vi.fn();
    await f.source.selection!.warmup(f.context, { signal: new AbortController().signal, onRate });
    expect(f.fetcher).toHaveBeenCalledOnce();expect(f.child).toHaveBeenCalledOnce();
    expect(f.call).toHaveBeenCalledOnce();expect(search).toHaveBeenCalledOnce();expect(onRate).toHaveBeenCalledOnce();
  });

  it('does not start a fallback or publish a late result after selection is cancelled', async () => {
    const f = flowFixture(), controller = new AbortController(), onRate = vi.fn();
    let finish!: (value: ReturnType<typeof f.result>) => void;
    f.call.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const pending = f.source.selection!.warmup(f.context, { signal: controller.signal, onRate });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(f.call).toHaveBeenCalledOnce());
    controller.abort();finish(f.result());await rejected;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(f.fetcher).not.toHaveBeenCalled();expect(f.child).not.toHaveBeenCalled();expect(onRate).not.toHaveBeenCalled();
  });

  it('starts actual-amount full candidates while the fast RPC is still pending', async () => {
    const f = flowFixture();
    let finish!: (value: ReturnType<typeof f.result>) => void;
    f.call.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const active = f.source.quote(f.context, { requestKey: 'actual' });
    await vi.waitFor(() => expect(f.fetcher).toHaveBeenCalledOnce());
    expect(f.child).toHaveBeenCalledOnce();expect(f.call).toHaveBeenCalledOnce();
    finish(f.result());await active;
    expect(f.fetcher).toHaveBeenCalledOnce();
  });

  it.each(['success', 'no-route', 'rpc-error'] as const)('hands a pending prequote to the actual amount without sending a seed backend request when fast ends with %s', async (outcome) => {
    const f = flowFixture();
    let finish!: (value: ReturnType<typeof f.result>) => void;
    let fail!: (error: Error) => void;
    f.call.mockImplementationOnce(() => new Promise((resolve, reject) => { finish = resolve;fail = reject; }));
    const seed = f.source.selection!.warmup(f.context, { signal: new AbortController().signal, onRate: vi.fn() });
    await vi.waitFor(() => expect(f.call).toHaveBeenCalledOnce());
    const actual = f.source.quote({ ...f.context, payAmount: '1' }, { requestKey: 'actual' });
    if (outcome === 'rpc-error') fail(Error('RPC_FAILURE'));
    else finish({ result: { ...f.result().result, status: outcome === 'no-route' ? 1 : 0 } });
    await seed;
    expect((await actual).inputAmount).toBe((10n ** 18n).toString());
    expect(f.fetcher).toHaveBeenCalledOnce();
    expect(f.child).toHaveBeenCalledOnce();
    const body = parseCandidates(String(f.fetcher.mock.calls[0][1]?.body)) as { amount: string };
    expect(body.amount).toBe((10n ** 18n).toString());
  });
});
