import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fastQuote } from '../../ca/swap/shared/quote-comparison/fast-quote';
import { backendCandidates } from '../../ca/swap/shared/quote-comparison/backend-candidates';
import { AggregatorClient, planStructure, stableHash } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { parseCandidates, stringifyCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { encodeQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';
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
describe('explicit fast quote comparison tools', () => {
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

describe('v3 selection and actual amount requests', () => {
  beforeEach(() => { clearAggregatorRouteMemoryForTests();clearTransferObservationsForTests(); });
  function flowFixture(chainId = 1, exactOutput = false) {
    const deployment = getAggregatorDeployment(chainId)!;
    const context: QuoteRequestContext = { chainId, account: a,
      inputToken: { chainId, address: a, symbol: 'USDT', decimals: 18 },
      outputToken: { chainId, address: b, symbol: 'A', decimals: 18 },
      quoteSide: exactOutput ? 'exactOut' : 'exactIn', payAmount: '100', receiveAmount: '100',
      slippageBps: 100, feeMode: 'FROM_INPUT' };
    const result = (amount = 100n * 10n ** 18n): RouteQuote => {
      const amountIn = exactOutput ? amount / 2n : amount, amountOut = exactOutput ? amount : amount * 2n;
      return { amountIn, amountOut, feeAmount: 0n, feeToken: a,
        plan: { feeNode: 0n, segments: [{
          segment: { adapter: deployment.contracts.UniswapV2Adapter!,
            params: { tokens: [a, b], hopData: ['0x'], context: '0x', recipient: a } },
          fundingAmount: amountIn, amountInMax: amountIn, amountOut }] } };
    };
    const call = vi.spyOn(AggregatorClient.prototype, 'call').mockRejectedValue(Error('NO_FRONTEND_SEARCH'));
    const requote = vi.spyOn(AggregatorClient.prototype, 'requote').mockImplementation(async (_plan, amount) => result(amount));
    const child = vi.spyOn(childRouting, 'prepareChildRouting').mockResolvedValue(undefined);
    const events = (init?: RequestInit) => {
      const body = parseCandidates(String(init?.body)) as { requestId: string; amount: string };
      const priced = result(BigInt(body.amount)), at = Date.now();
      return [
        { version: 1, type: 'quote', requestId: body.requestId, sequence: 1, quote: encodeQuote(priced),
          routeId: stableHash(planStructure(priced.plan)), quotedAt: at, expiresAt: at + 5000 },
        { version: 1, type: 'end', requestId: body.requestId, sequence: 2,
          complete: true, sourcesComplete: true, evaluationComplete: true, hasQuote: true },
      ];
    };
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => new Response(events(init).map((e) => JSON.stringify(e)).join('\n') + '\n'));
    vi.stubGlobal('fetch', fetcher);
    return { source: createAggregatorModeQuoteSource(), context, call, requote, child, fetcher, events };
  }
  const directions = [1, 56, 8453, 42161, 4663, 196].flatMap((chainId) =>
    [false, true].map((exactOutput) => ({ chainId, exactOutput })));

  it.each(directions)('uses v3 for selection and actual amounts, retaining fixed-route refresh: $chainId/$exactOutput', async ({ chainId, exactOutput }) => {
    const f = flowFixture(chainId, exactOutput), onRate = vi.fn();
    await f.source.selection!.warmup(f.context, { signal: new AbortController().signal, onRate });
    expect(onRate).toHaveBeenCalledOnce();expect(f.fetcher).toHaveBeenCalledOnce();
    expect(f.call).not.toHaveBeenCalled();expect(f.child).toHaveBeenCalledOnce();
    const actual = await f.source.quote({ ...f.context, payAmount: '1', receiveAmount: '1' }, { requestKey: 'actual' });
    expect(f.fetcher).toHaveBeenCalledTimes(2);expect(f.child).toHaveBeenCalledTimes(2);
    expect(f.call).not.toHaveBeenCalled();expect(f.requote).toHaveBeenCalledOnce();
    expect(exactOutput ? actual.outputAmount : actual.inputAmount).toBe((10n ** 18n).toString());
    for (const [index, [url, init]] of f.fetcher.mock.calls.entries()) {
      expect(url).toBe('https://api.muskswap.ai/v3/quote');
      const body = parseCandidates(String(init?.body)) as { amount: string; exactOutput: boolean };
      expect(body.amount).toBe(((index === 0 ? 100n : 1n) * 10n ** 18n).toString());
      expect(body.exactOutput).toBe(exactOutput);
    }
  });

  it('does not publish a rate or fall back to old search after a server failure', async () => {
    const f = flowFixture(), onRate = vi.fn();
    f.fetcher.mockResolvedValue(new Response(null, { status: 503 }));
    await f.source.selection!.warmup(f.context, { signal: new AbortController().signal, onRate });
    expect(f.fetcher).toHaveBeenCalledOnce();expect(onRate).not.toHaveBeenCalled();
    expect(f.call).not.toHaveBeenCalled();expect(f.requote).not.toHaveBeenCalled();
  });

  it('does not publish a late server quote after selection is cancelled', async () => {
    const f = flowFixture(), controller = new AbortController(), onRate = vi.fn();
    let finish!: () => void;
    f.fetcher.mockImplementationOnce(async (_url, init) => {
      await new Promise<void>((resolve) => { finish = resolve; });
      return new Response(f.events(init).map((e) => JSON.stringify(e)).join('\n') + '\n');
    });
    const pending = f.source.selection!.warmup(f.context, { signal: controller.signal, onRate });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(f.fetcher).toHaveBeenCalledOnce());
    controller.abort();finish();await rejected;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onRate).not.toHaveBeenCalled();expect(f.call).not.toHaveBeenCalled();
  });

  it('publishes the first actual quote while the server stream is still open', async () => {
    const f = flowFixture(), onProgress = vi.fn();
    let finish!: () => void;
    f.fetcher.mockImplementationOnce(async (_url, init) => {
      const [first, end] = f.events(init), encoder = new TextEncoder();
      return new Response(new ReadableStream({ start(controller) {
        controller.enqueue(encoder.encode(JSON.stringify(first) + '\n'));
        finish = () => { controller.enqueue(encoder.encode(JSON.stringify(end) + '\n'));controller.close(); };
      } }));
    });
    let completed = false;
    const active = f.source.quote(f.context, { requestKey: 'actual', onProgress }).then((result) => { completed = true;return result; });
    await vi.waitFor(() => expect(onProgress).toHaveBeenCalled());
    expect(completed).toBe(false);expect(f.call).not.toHaveBeenCalled();
    finish();expect((await active).inputAmount).toBe((100n * 10n ** 18n).toString());
    expect(f.fetcher).toHaveBeenCalledOnce();
  });

  it('cancels a pending seed and starts the actual amount without waiting for the old server result', async () => {
    const f = flowFixture(), onRate = vi.fn();
    let seedSignal: AbortSignal | undefined;
    f.fetcher.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      seedSignal = init!.signal!;
      seedSignal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
    }));
    const seed = f.source.selection!.warmup(f.context, { signal: new AbortController().signal, onRate });
    await vi.waitFor(() => expect(f.fetcher).toHaveBeenCalledOnce());
    const actual = await f.source.quote({ ...f.context, payAmount: '1' }, { requestKey: 'actual' });
    await seed;
    expect(seedSignal?.aborted).toBe(true);expect(onRate).not.toHaveBeenCalled();
    expect(actual.inputAmount).toBe((10n ** 18n).toString());
    expect(f.fetcher).toHaveBeenCalledTimes(2);expect(f.call).not.toHaveBeenCalled();
    const body = parseCandidates(String(f.fetcher.mock.calls[1][1]?.body)) as { amount: string };
    expect(body.amount).toBe((10n ** 18n).toString());
  });
});
