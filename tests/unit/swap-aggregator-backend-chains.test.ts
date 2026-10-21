import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AggregatorQuoteSource, AggregatorCandidateOptions } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import { AggregatorClient, planStructure, stableHash } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { createDiscoveryRequest, EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { createAggregatorModeQuoteSource } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source';
import { parseCandidates, type CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { CANDIDATE_SERVICES } from '../../src/ecosystems/evm/domains/swap-aggregator/deployments/candidate-services';
import { encodeQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';
import type { Pool, RouteQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

const captured = vi.hoisted(() => vi.fn());
vi.mock('../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/service', () => { throw Error('WORKER_MODULE_MUST_NOT_LOAD'); });
vi.mock('../../ca/swap/shared/quote-comparison/backend-candidates', () => { throw Error('CANDIDATE_CLIENT_MUST_NOT_LOAD'); });
vi.mock('../../ca/swap/shared/quote-comparison/fast-quote', () => { throw Error('FAST_QUOTER_MUST_NOT_LOAD'); });
vi.mock('../../ca/swap/shared/quote-comparison/bsc-fast-routes', () => { throw Error('LEGACY_FAST_MUST_NOT_LOAD'); });
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/quote-source', () => ({ AggregatorQuoteSource: class {constructor(dependencies: unknown) { captured(dependencies); }} }));
vi.mock('../../src/ecosystems/evm/features/swap/modes/swap-aggregator/selection-quote', () => ({ withSelectionQuote: (source: unknown) => source }));
afterEach(() => vi.restoreAllMocks());

const recipient = '0x0000000000000000000000000000000000001234';
const context = { recipient, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } as const;
const dependencies = () => {
  createAggregatorModeQuoteSource();
  return captured.mock.lastCall![0] as NonNullable<ConstructorParameters<typeof AggregatorQuoteSource>[0]>;
};

describe('v3 backend chain activation', () => {
  it.each([1, 56, 8453, 42161, 196, 4663])('uses actual v3 configuration for EI/EO on chain %s without frontend discovery or path RPC', async (chainId) => {
    const deps = dependencies(), deployment = getAggregatorDeployment(chainId)!, client = deps.client!(deployment);
    expect(deps.serverQuotes!(chainId)).toBe(true);
    expect(client.deployment.contracts.LayeredPathQuoter).toBe(CANDIDATE_SERVICES[chainId]!.quoter);
    expect(client.deployment.contracts.SwapExecutor).toBe(deployment.contracts.SwapExecutor);
    const request = createDiscoveryRequest(chainId, deployment.contracts.SwapExecutor, deployment.contracts.PathQuoter);
    const search = vi.spyOn(client, 'search').mockRejectedValue(Error('NO_FRONTEND_SEARCH'));
    const call = vi.spyOn(client, 'call').mockRejectedValue(Error('NO_FRONTEND_RPC'));
    for (const exactOutput of [false, true]) {
      const quote: RouteQuote = { amountIn: exactOutput ? 2n : 1n, amountOut: exactOutput ? 1n : 2n,
        feeToken: request.tokenIn, feeAmount: 0n, plan: { feeNode: 0n, segments: [{
          segment: { adapter: deployment.contracts.UniswapV2Adapter!, params: {
            tokens: [request.tokenIn, request.tokenOut], hopData: ['0x'], recipient, context: '0x',
          } }, fundingAmount: 1n, amountInMax: 2n, amountOut: 2n,
        }] } };
      const onCoverage = vi.fn();
      const options: AggregatorCandidateOptions = { current: () => true, amount: 1n, exactOutput, tokens: [], context, onCoverage };
      const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        expect(url).toBe('https://api.muskswap.ai/v3/quote');
        const input = parseCandidates(String(init?.body)) as CandidateStreamRequest;
        expect(input).toMatchObject({ chainId, amount: '1', exactOutput, context });
        const at = Date.now();
        return new Response(JSON.stringify({ version: 1, requestId: input.requestId, sequence: 1, type: 'quote',
          quote: encodeQuote(quote), routeId: stableHash(planStructure(quote.plan)), quotedAt: at, expiresAt: at + 5000 }) + '\n' +
          JSON.stringify({ version: 1, requestId: input.requestId, sequence: 2, type: 'end',
            complete: true, sourcesComplete: true, evaluationComplete: true, hasQuote: true }) + '\n');
      });
      const stages = [];
      for await (const stage of deps.candidateStages!(request, client, options)) stages.push(stage);
      expect(fetcher).toHaveBeenCalledOnce();
      expect(stages).toEqual([expect.objectContaining({ kind: 'fast-quote', serverQuote: true, result: expect.objectContaining({ quote }) })]);
      expect(onCoverage).toHaveBeenLastCalledWith(true);
      fetcher.mockRestore();
    }
    expect(search).not.toHaveBeenCalled();expect(call).not.toHaveBeenCalled();
  });

  it('passes known pools, child constraints and fixed boundaries in the initial request, with no duplicate fast lane', async () => {
    const deps = dependencies(), deployment = getAggregatorDeployment(56)!, client = deps.client!(deployment);
    const a = '0x55d398326f99059ff775485246999027b3197955', b = '0x46f2564e0fa8248d15125e7e54173cfbdef91be7';
    const request = createDiscoveryRequest(56, a, b);
    const pool: Pool = { protocol: 0, source: request.v2Sources[0].factory, reader: recipient, sourceIndex: 0n, pool: recipient,
      key: { currency0: a, currency1: b, fee: 0, tickSpacing: 0, hooks: '0x0000000000000000000000000000000000000000' } };
    const first: CandidateStreamRequest['first'] = { ...EMPTY_BOUNDARY, enabled: true, pool, tokenIn: a, tokenOut: b };
    const options: AggregatorCandidateOptions = { current: () => true, amount: 1n, exactOutput: false, context,
      discoveryPools: [pool, pool], boundaries: { first }, prepareFull: false,
      tokens: [{ chainId: 56, address: b, decimals: 18, symbol: 'test',
        v2Routing: { routerAddress: recipient, additionalBaseAddresses: [a] } }] };
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = parseCandidates(String(init?.body)) as CandidateStreamRequest;
      expect(body.knownPools).toEqual([pool]);expect(body.first).toEqual(first);
      expect(body.children).toEqual([{ token: b, factory: pool.source, parents: [a], router: recipient }]);
      return new Response(JSON.stringify({ version: 1, type: 'end', requestId: body.requestId, sequence: 1,
        complete: true, sourcesComplete: true, evaluationComplete: true, hasQuote: false }) + '\n');
    });
    for await (const _stage of deps.candidateStages!(request, client, options)) { /* empty round */ }
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('does not fall back to retired endpoints on a v3 error', async () => {
    const deps = dependencies(), client = deps.client!(getAggregatorDeployment(56)!);
    const request = createDiscoveryRequest(56, recipient, client.deployment.contracts.PathQuoter);
    const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 503 }));
    const stream = deps.candidateStages!(request, client, { current: () => true, amount: 1n, exactOutput: false, tokens: [], context })[Symbol.asyncIterator]();
    await expect(stream.next()).rejects.toThrow('QUOTE_HTTP_503');expect(fetcher).toHaveBeenCalledOnce();
  });

  it('keeps PGP on local V2 discovery without HTTP', async () => {
    const deps = dependencies(), deployment = getAggregatorDeployment(860621)!;
    expect(deps.serverQuotes!(860621)).toBe(false);
    const client = new AggregatorClient(deployment), discover = vi.spyOn(client, 'discover').mockRejectedValue(Error('PGP_LOCAL_DISCOVERY'));
    const request = createDiscoveryRequest(860621, deployment.contracts.SwapExecutor, deployment.contracts.PathQuoter);
    const fetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('NO_HTTP'));
    const stream = deps.candidateStages!(request, client, { current: () => true, amount: 1n, exactOutput: false, tokens: [], context })[Symbol.asyncIterator]();
    await expect(stream.next()).rejects.toThrow('PGP_LOCAL_DISCOVERY');
    expect(discover).toHaveBeenCalledOnce();expect(fetcher).not.toHaveBeenCalled();
  });
});
