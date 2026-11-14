import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAggregatorRouteMemoryForTests, getAggregatorRoute, saveAggregatorRoute, type AggregatorRouteRecord } from '../../src/ecosystems/evm/domains/swap-aggregator/route-cache';
import { AggregatorQuoteSource, aggregatorRouteKey } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import { BSC_AGGREGATOR_DEPLOYMENT as deployment } from '../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { CandidateStage, ExecutionPlan, RouteQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { selectAggregatorCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';

const disk = vi.hoisted(() => ({ rows: new Map<string, unknown>(), unavailable: false, beforeOpen: undefined as (() => Promise<void>) | undefined }));
vi.mock('../../src/ecosystems/evm/domains/quotes/cache/swap-cache-database', () => ({
  SWAP_CACHE_AGGREGATOR_ROUTES_STORE: 'routes', idbRequestResult: async (value: unknown) => value, idbTransactionDone: async () => undefined,
  getSwapCacheDatabase: async () => {
    await disk.beforeOpen?.();
    if (disk.unavailable) throw Error('storage unavailable');
    return { transaction: () => ({ objectStore: () => ({
      get: (id: string) => structuredClone(disk.rows.get(id)),
      put: (row: AggregatorRouteRecord) => disk.rows.set(row.id, structuredClone(row)),
      delete: (id: string) => disk.rows.delete(id),
      getAll: () => ({ result: [...disk.rows.values()], onsuccess: undefined }),
    }) }) };
  },
}));

const BNB = '0x0000000000000000000000000000000000000000', USDT = '0x55d398326f99059ff775485246999027b3197955';
const account = '0x1111111111111111111111111111111111111111';
const context: QuoteRequestContext = { chainId: 56, account, inputToken: { chainId: 56, address: BNB, decimals: 18, symbol: 'BNB' },
  outputToken: { chainId: 56, address: USDT, decimals: 18, symbol: 'USDT' }, payAmount: '1', receiveAmount: '',
  quoteSide: 'exactIn', slippageBps: 100, feeMode: 'FROM_INPUT' };
const id = `${aggregatorRouteKey(context, deployment)}:templates-v1:`;
const diagnostics = { evaluationComplete: true, prunedByK: false, liquidityFiltered: false, depthFiltered: false };
function record(): AggregatorRouteRecord {
  return { id, lastUsedAt: Date.now(), searchedAt: Date.now(), selectedAmount: '1000000000000000000', diagnostics,
    plan: { feeNode: 0n, segments: [{ fundingAmount: 0n, amountInMax: 0n, amountOut: 0n,
      segment: { adapter: deployment.contracts.UniswapV4Adapter!, params: { tokens: [BNB, USDT], hopData: ['0x'], recipient: account, context: '0x' } } }] } };
}
const malformed = (plan: unknown) => ({ ...record(), plan: plan as ExecutionPlan });
beforeEach(() => { clearAggregatorRouteMemoryForTests();disk.rows.clear();disk.unavailable = false;disk.beforeOpen = undefined; });

describe('aggregator route cache recovery', () => {
  it.each([
    ['missing segment', { feeNode: 0n, segments: [{}] }],
    ['missing params', { feeNode: 0n, segments: [{ segment: { adapter: account } }] }],
    ['non-array segments', { feeNode: 0n, segments: { length: 1 } }],
    ['sparse segments', { feeNode: 0n, segments: Array(1) }],
  ])('deletes a persisted main route with %s before consumers can read tokens', async (_name, plan) => {
    disk.rows.set(id, malformed(plan));
    expect(await getAggregatorRoute(id, undefined, 10n ** 18n)).toBeUndefined();
    expect(disk.rows.has(id)).toBe(false);
    clearAggregatorRouteMemoryForTests();
    expect(await getAggregatorRoute(id, undefined, 10n ** 18n)).toBeUndefined();
  });

  it.each(['tokens', 'hopData', 'recipient', 'context', 'feeNode', 'amount'] as const)('rejects an invalid cached %s field', async (field) => {
    const row = record(), params = row.plan.segments[0].segment.params;
    if (field === 'tokens') params.tokens = Array(2);
    if (field === 'hopData') params.hopData = [];
    if (field === 'recipient') params.recipient = '0x1234';
    if (field === 'context') params.context = '0x1';
    if (field === 'feeNode') row.plan.feeNode = 2n;
    if (field === 'amount') row.plan.segments[0].amountOut = -1n;
    disk.rows.set(id, row);
    expect(await getAggregatorRoute(id)).toBeUndefined();
    expect(disk.rows.has(id)).toBe(false);
  });

  it('removes the broken amount winner, retains a valid sibling and persists the repair for page re-entry', async () => {
    const row = record(), good = { amount: '2000000000000000000', plan: row.plan, searchedAt: row.searchedAt, diagnostics };
    row.amountRoutes = [{ ...good, amount: '1000000000000000000', plan: { feeNode: 0n, segments: [{}] } as unknown as ExecutionPlan }, good];
    disk.rows.set(id, row);
    const restored = await getAggregatorRoute(id, undefined, 10n ** 18n);
    expect(restored?.selectedAmount).toBe(good.amount);
    expect(restored?.searchedAt).toBe(0);
    expect((disk.rows.get(id) as AggregatorRouteRecord).amountRoutes).toEqual([good]);
    clearAggregatorRouteMemoryForTests();
    expect((await getAggregatorRoute(id, undefined, 10n ** 18n))?.plan).toEqual(good.plan);
  });

  it('falls back to the valid main route when every amount winner is malformed', async () => {
    const row = record();
    row.amountRoutes = [null as unknown as NonNullable<AggregatorRouteRecord['amountRoutes']>[number]];
    disk.rows.set(id, row);
    const restored = await getAggregatorRoute(id, undefined, 10n ** 18n);
    expect(restored?.plan).toEqual(row.plan);
    expect(restored?.amountRoutes).toEqual([]);
    expect(restored?.searchedAt).toBe(0);
    expect((disk.rows.get(id) as AggregatorRouteRecord).amountRoutes).toEqual([]);
  });

  it('rejects malformed writes without replacing an existing valid route', async () => {
    await saveAggregatorRoute(record(), () => true);
    await expect(saveAggregatorRoute(malformed({ feeNode: 0n, segments: [{}] }), () => true)).rejects.toThrow('AGGREGATOR_CACHE_PLAN');
    expect((await getAggregatorRoute(id))?.plan).toEqual(record().plan);
  });

  it('checks memory records too and still recovers when persistence becomes unavailable', async () => {
    await saveAggregatorRoute(record(), () => true);
    const cached = await getAggregatorRoute(id);
    cached!.plan.segments[0].segment = undefined as unknown as ExecutionPlan['segments'][number]['segment'];
    disk.unavailable = true;
    expect(await getAggregatorRoute(id)).toBeUndefined();
    expect(await getAggregatorRoute(id)).toBeUndefined();
  });

  it('does not delete a newer valid quote while waiting to clean up a malformed record', async () => {
    disk.rows.set(id, malformed({ feeNode: 0n, segments: [{}] }));
    let release!: () => void, reached!: () => void, opens = 0;
    const waiting = new Promise<void>((resolve) => { reached = resolve; });
    disk.beforeOpen = async () => { if (++opens === 2) { reached();await new Promise<void>((resolve) => { release = resolve; }); } };
    const stale = getAggregatorRoute(id);
    await waiting;
    await saveAggregatorRoute(record(), () => true);
    release();await stale;
    clearAggregatorRouteMemoryForTests();
    expect((await getAggregatorRoute(id))?.plan).toEqual(record().plan);
  });

  it.each(['main', 'amount'] as const)('automatically requests a fresh BSC 1 BNB → USDT quote after recovering the %s cache', async (kind) => {
    const row = record(), broken = { feeNode: 0n, segments: [{}] } as unknown as ExecutionPlan;
    if (kind === 'main') row.plan = broken;
    else row.amountRoutes = [{ amount: '1000000000000000000', plan: broken, searchedAt: Date.now(), diagnostics }];
    disk.rows.set(id, row);
    const quote: RouteQuote = { plan: record().plan, amountIn: 10n ** 18n, amountOut: 600n * 10n ** 18n, feeToken: BNB, feeAmount: 8n * 10n ** 15n };
    const requote = vi.fn().mockResolvedValue(quote), onRequest = vi.fn();
    const candidateStages = async function* (): AsyncIterable<CandidateStage> {
      onRequest();
      yield { kind: 'fast-quote' as const, serverQuote: true, tokenIn: BNB, tokenOut: USDT, wrappedNative: BNB, maxHops: 4n,
        first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, pools: [], quotedAt: Date.now(), result: { status: 0, quote, failures: [], ...diagnostics } };
    };
    const source = new AggregatorQuoteSource({ deployment: () => deployment, serverQuotes: () => true,
      client: () => ({ requote } as unknown as AggregatorClient), candidateStages, selectCandidates: selectAggregatorCandidates });
    const result = await source.quote(context, { requestKey: `recovered-${kind}` });
    expect(onRequest).toHaveBeenCalledOnce();
    expect(result.inputAmount).toBe('1000000000000000000');
    expect(result.outputAmount).toBe(quote.amountOut.toString());
    expect((await getAggregatorRoute(id))?.plan).toEqual(quote.plan);
    if (kind === 'main') expect(requote).not.toHaveBeenCalled();
  });
});
