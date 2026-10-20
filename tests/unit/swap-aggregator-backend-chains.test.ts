import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AggregatorQuoteSource, AggregatorCandidateOptions } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { createAggregatorModeQuoteSource } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source';
import { parseCandidates, stringifyCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import * as legacy from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/bsc-fast-routes';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { KnownPoolRoutes } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

const captured = vi.hoisted(() => vi.fn());
vi.mock('../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/service', () => { throw Error('WORKER_MODULE_MUST_NOT_LOAD'); });
const quoter: `0x${string}` = '0x0000000000000000000000000000000000001234';
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/quote-source', () => ({ AggregatorQuoteSource: class {constructor(dependencies:unknown) { captured(dependencies); }} }));
vi.mock('../../src/ecosystems/evm/features/swap/modes/swap-aggregator/selection-quote', () => ({ withSelectionQuote: (source:unknown) => source }));
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/deployments/candidate-services', () => ({ CANDIDATE_SERVICES: Object.fromEntries([1, 56, 8453, 42161, 196, 4663].map((id) => [id, { endpoint: 'https://candidate.example.test/v2/candidates', quoter: '0x0000000000000000000000000000000000001234', revision: `test-${id}` }])) }));
afterEach(() => vi.restoreAllMocks());

describe('candidate backend chain activation', () => {
  it.each([1, 56, 8453, 42161, 196, 4663])('uses one backend stream and the configured local quoter on chain %s, without Worker discovery', async (chainId) => {
    createAggregatorModeQuoteSource();
    const deps = captured.mock.lastCall![0] as ConstructorParameters<typeof AggregatorQuoteSource>[0];
    const deployment = getAggregatorDeployment(chainId)!, client = deps!.client!(deployment);
    expect(client.deployment.contracts.LayeredPathQuoter).toBe(quoter);
    expect(client.deployment.contracts.SwapExecutor).toBe(deployment.contracts.SwapExecutor);
    const request = createDiscoveryRequest(chainId, deployment.contracts.SwapExecutor, deployment.contracts.PathQuoter);
    const options:AggregatorCandidateOptions = { current: () => true, amount: 1n, exactOutput: false, tokens: [], fullOnly: true, context: { recipient: quoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const input = parseCandidates(String(init?.body)) as { requestId: string;chainId: number };expect(input.chainId).toBe(chainId);
      return new Response(stringifyCandidates({ version: 1, requestId: input.requestId, sequence: 1, type: 'end', complete: true }) + '\n');
    });
    try {
 for await (const _stage of deps!.candidateStages!(request, client, options)) { /* empty source */ }
      expect(fetcher).toHaveBeenCalledOnce();
    } finally { fetcher.mockRestore(); }
  });
  it('keeps PGP on its local V2 discovery without a backend stream', async () => {
    createAggregatorModeQuoteSource();
    const deps = captured.mock.lastCall![0] as ConstructorParameters<typeof AggregatorQuoteSource>[0];
    const deployment = getAggregatorDeployment(860621)!;
    const client = new AggregatorClient(deployment), discover = vi.spyOn(client, 'discover').mockRejectedValue(Error('PGP_LOCAL_DISCOVERY'));
    const request = createDiscoveryRequest(860621, deployment.contracts.SwapExecutor, deployment.contracts.PathQuoter);
    const fetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('NO_HTTP'));
    try {
 const run = async () => { for await (const _stage of deps!.candidateStages!(request, client, { current: () => true, amount: 1n, exactOutput: false, tokens: [], context: { recipient: quoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } })) { /* local only */ } };
      await expect(run()).rejects.toThrow('PGP_LOCAL_DISCOVERY');expect(discover).toHaveBeenCalledOnce();expect(fetcher).not.toHaveBeenCalled();
    } finally { fetcher.mockRestore(); }
  });

  it.each([false, true])('uses legacy BSC fast routes and carries their complete pool keys to the next normal request (%s)', async (exactOutput) => {
    createAggregatorModeQuoteSource();
    const deps = captured.mock.lastCall![0] as NonNullable<ConstructorParameters<typeof AggregatorQuoteSource>[0]>;
    const deployment = getAggregatorDeployment(56)!, client = deps.client!(deployment);
    const a = '0x55d398326f99059ff775485246999027b3197955', b = '0x87033d521f1a5db206860f2688ca161719f85187';
    const request = createDiscoveryRequest(56, a, b), source = request.v4Sources[0];
    const pool: KnownPoolRoutes['pools'][number] = { protocol: 2, source: source.manager, reader: source.stateView, sourceIndex: 0n,
      pool: '0x0000000000000000000000000000000000000000',
      key: { currency0: a, currency1: b, fee: 500, tickSpacing: 10, hooks: '0x0000000000000000000000000000000000000000' } };
    const stage: KnownPoolRoutes = { kind: 'known-pools', tokenIn: a, tokenOut: b, wrappedNative: request.wrappedNative,
      maxHops: request.maxHops, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, pools: [pool, pool], currencyPaths: [[a, b]] };
    const tokens = [a, b].map((address) => ({ chainId: 56, address: address as typeof a, symbol: 'test', decimals: 18 }));
    const options: AggregatorCandidateOptions = { current: () => true, amount: 10n ** 18n, exactOutput, tokens,
      context: { recipient: quoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
    let finish!: (stage: KnownPoolRoutes) => void;
    const old = vi.spyOn(legacy, 'bscLegacyFastRoutes').mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const rpc = vi.spyOn(client, 'call').mockRejectedValue(Error('NO_FAST_PATH_QUOTER'));
    const bodies: { knownPools: unknown[] }[] = [];
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = parseCandidates(String(init?.body)) as { requestId: string; knownPools: unknown[] };bodies.push(body);
      return new Response(stringifyCandidates({ version: 1, type: 'end', requestId: body.requestId, sequence: 1, complete: true }) + '\n');
    });
    const stream = deps.candidateStages!(request, client, options)[Symbol.asyncIterator](), first = stream.next();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    expect(bodies[0].knownPools).toEqual([]);expect(old).toHaveBeenCalledOnce();
    expect(old.mock.calls[0][2]).toMatchObject({ amount: options.amount, exactOutput });
    finish(stage);expect((await first).value).toBe(stage);expect((await stream.next()).done).toBe(true);
    expect(fetcher).toHaveBeenCalledOnce();expect(rpc).not.toHaveBeenCalled();
    // Amount and direction changes reuse identities, with no extra legacy RPC in a full-only refresh.
    for await (const _stage of deps.candidateStages!(request, client, { ...options, fullOnly: true, amount: 2n, exactOutput: !exactOutput, discoveryPools: [pool] })) { /* done */ }
    expect(fetcher).toHaveBeenCalledTimes(2);expect(bodies[1].knownPools).toEqual([pool]);expect(old).toHaveBeenCalledOnce();
    const other = { ...request, tokenOut: quoter };
    for await (const _stage of deps.candidateStages!(other, client, { ...options, fullOnly: true })) { /* done */ }
    expect(bodies[2].knownPools).toEqual([]);
  });

  it('passes both child-token constraints to the legacy reader and does not cache a superseded fast result', async () => {
    createAggregatorModeQuoteSource();
    const deps = captured.mock.lastCall![0] as NonNullable<ConstructorParameters<typeof AggregatorQuoteSource>[0]>;
    const deployment = getAggregatorDeployment(56)!, client = deps.client!(deployment);
    const request = createDiscoveryRequest(56, deployment.contracts.SwapExecutor, deployment.contracts.PathQuoter);
    const tokens = [request.tokenIn, request.tokenOut].map((address) => ({ chainId: 56, address, symbol: 'test', decimals: 18,
      v2Routing: { routerAddress: quoter, additionalBaseAddresses: [request.wrappedNative] } }));
    let current = true;
    const options: AggregatorCandidateOptions = { current: () => current, amount: 1n, exactOutput: false, tokens,
      context: { recipient: quoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
    const old = vi.spyOn(legacy, 'bscLegacyFastRoutes').mockImplementation(async () => { current = false;return undefined; });
    const fetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('MUST_NOT_SEND'));
    const stream = deps.candidateStages!(request, client, { ...options, prepareFull: false })[Symbol.asyncIterator]();
    await expect(stream.next()).rejects.toMatchObject({ name: 'AbortError' });
    expect(old.mock.calls[0][2].childHints).toEqual(tokens.map((t) => ({ childToken: t.address, router: quoter, baseTokens: [request.wrappedNative] })));
    expect(fetcher).not.toHaveBeenCalled();
  });
});
