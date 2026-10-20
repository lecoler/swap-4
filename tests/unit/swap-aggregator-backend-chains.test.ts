import { describe, expect, it, vi } from 'vitest';
import type { AggregatorQuoteSource, AggregatorCandidateOptions } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { createAggregatorModeQuoteSource } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source';
import { parseCandidates, stringifyCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';

const captured = vi.hoisted(() => vi.fn());
const quoter = '0x0000000000000000000000000000000000001234';
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/quote-source', () => ({ AggregatorQuoteSource: class {constructor(dependencies:unknown) { captured(dependencies); }} }));
vi.mock('../../src/ecosystems/evm/features/swap/modes/swap-aggregator/selection-quote', () => ({ withSelectionQuote: (source:unknown) => source }));
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/deployments/candidate-services', () => ({ CANDIDATE_SERVICES: Object.fromEntries([1, 56, 8453, 42161, 196, 4663].map((id) => [id, { endpoint: 'https://candidate.example.test/v2/candidates', quoter: '0x0000000000000000000000000000000000001234', revision: `test-${id}` }])) }));

describe('candidate backend chain activation', () => {
  it.each([1, 56, 8453, 42161, 196, 4663])('uses one backend stream and the configured local quoter on chain %s, without Worker discovery', async (chainId) => {
    const subscribe = vi.fn(() => { throw Error('WORKER_MUST_NOT_START'); });
    createAggregatorModeQuoteSource(undefined, { subscribe });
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
      expect(fetcher).toHaveBeenCalledOnce();expect(subscribe).not.toHaveBeenCalled();
    } finally { fetcher.mockRestore(); }
  });
  it('keeps PGP on its local V2 discovery without a backend stream', async () => {
    createAggregatorModeQuoteSource(undefined, { subscribe: () => { throw Error('NO_WORKER'); } });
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
});
