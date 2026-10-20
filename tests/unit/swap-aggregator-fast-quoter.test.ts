import { describe, expect, it, vi } from 'vitest';
import { fastQuote } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/fast-quote';
import { backendCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/backend-candidates';
import { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { parseCandidates, stringifyCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { AggregatorCandidateOptions } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import type { Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/deployments/fast-quoters', () => ({
  FAST_QUOTERS: { 56: { address: '0x0000000000000000000000000000000000001234', revision: 'test-fast' } },
}));
const a = '0x55d398326f99059ff775485246999027b3197955', b = '0x87033d521f1a5db206860f2688ca161719f85187';
const request = createDiscoveryRequest(56, a, b);
const options: AggregatorCandidateOptions = { current: () => true, amount: 10n ** 18n, exactOutput: false,
  tokens: ([a, b] as const).map(address => ({ chainId: 56, address, symbol: 'test', decimals: 18 })),
  context: { recipient: a, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
const quote = { amountIn: options.amount, amountOut: 10n, feeAmount: 0n, feeToken: a, plan: { segments: [], feeNode: 0n } };
function fixture(complete = true) {
  const client = new AggregatorClient(getAggregatorDeployment(56)!);
  const call = vi.spyOn(client, 'call').mockResolvedValue({ result: { status: 0, evaluationComplete: complete, quote } });
  return { client, call };
}
describe('deployed fast quote integration', () => {
  it.each([false, true])('returns a priced stage in one call, with no identity/depth or fee reads (%s)', async exactOutput => {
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
    const known = new Promise<Pool[]>(resolve => { release = resolve; });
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
    const fast = new Promise<Awaited<ReturnType<typeof fastQuote>>>(resolve => { release = resolve; });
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
