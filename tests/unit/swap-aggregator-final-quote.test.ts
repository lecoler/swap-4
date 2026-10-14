import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { decodeFunctionData, getAddress, type Address } from 'viem';
import { AggregatorQuoteSource, aggregatorRouteKey } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { buildAggregatorFinalQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/final-quote';
import { measureAggregatorTax } from '../../src/ecosystems/evm/domains/swap-aggregator/dynamic-tax';
import { clearAggregatorRouteMemoryForTests } from '../../src/ecosystems/evm/domains/swap-aggregator/route-cache';
import { selectAggregatorCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';
import { EXECUTOR_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';
import type { AggregatorDeployment, Candidates, RawAggregatorQuote, RouteQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { BuildTradeInput } from '../../src/ecosystems/evm/domains/trading/trade-adapter';

const a = (n:number) => getAddress(`0x${n.toString(16).padStart(40, '0')}` as Address), U = 10n ** 18n;
const deployment:AggregatorDeployment = { chainId: 4663, revision: 'recipient-regression', contracts: {
  SwapExecutor: a(1), CandidatePools: a(2), FixedRouteQuoter: a(3), PathQuoter: a(4),
  UniswapV2Adapter: a(5), UniswapV3Adapter: a(6), UniswapV4Adapter: a(7),
} };
beforeEach(clearAggregatorRouteMemoryForTests);
afterEach(() => vi.restoreAllMocks());
async function fixture(side:'exactIn' | 'exactOut' = 'exactOut', recipient = a(10)) {
  const context:QuoteRequestContext = { chainId: 4663, account: a(8), recipient,
    inputToken: { chainId: 4663, address: a(0), decimals: 18, symbol: 'ETH' },
    outputToken: { chainId: 4663, address: a(9), decimals: 18, symbol: 'A' },
    payAmount: '1', receiveAmount: '2', quoteSide: side, slippageBps: 100, feeMode: 'FROM_INPUT' };
  const quote:RouteQuote = { amountIn: U, amountOut: 2n * U, feeToken: a(0), feeAmount: 0n,
    plan: { feeNode: (1n << 256n) - 1n, segments: [{ amountInMax: U, fundingAmount: U, amountOut: 2n * U,
      segment: { adapter: a(7), params: { tokens: [a(0), a(9)], hopData: ['0x1234'], context: '0x', recipient } } }] } };
  const candidates = { pools: [], depths: [], depthStates: [], first: { enabled: false }, last: { enabled: false } } as unknown as Candidates;
  const client = { discover: vi.fn().mockResolvedValue(candidates), search: vi.fn().mockResolvedValue({ quote, status: 0, failures: [],
    evaluationComplete: true, prunedByK: false, liquidityFiltered: true, depthFiltered: true }), simulate: vi.fn() };
  const source = new AggregatorQuoteSource({ deployment: () => deployment, client: () => client as unknown as AggregatorClient,
    selectCandidates: selectAggregatorCandidates });
  const result = await source.quote(context, { requestKey: `recipient-${side}` });
  const raw = result.raw as RawAggregatorQuote;
  const input:BuildTradeInput = { chainId: 4663, quote: result, inputToken: context.inputToken, outputToken: context.outputToken,
    account: context.account!, recipient, approvalMode: 'exact' };
  return { client, raw, input, context };
}

it.each(['exactIn', 'exactOut'] as const)('uses one custom recipient for %s quote, account simulation and calldata', async (side) => {
  const { client, raw, input, context } = await fixture(side);
  expect(client.search.mock.calls[0][3].context.recipient).toBe(input.recipient);
  expect(raw.request.recipient).toBe(input.recipient);
  expect(raw.quoteContext.recipient).toBe(input.recipient);
  expect(aggregatorRouteKey(context, deployment)).not.toBe(aggregatorRouteKey({ ...context, recipient: a(11) }, deployment));
  expect(aggregatorRouteKey({ ...context, recipient: undefined }, deployment))
    .toBe(aggregatorRouteKey({ ...context, recipient: context.account }, deployment));
  const limit = side === 'exactOut' ? raw.request.limit : 1n, debited = side === 'exactOut' ? limit : U;
  client.simulate.mockResolvedValue({ inputDebited: debited, inputRefundReceived: debited - U, amountInSpent: U,
    amountOutReceived: 2n * U, feeToken: a(0), feeReceived: 0n, refunds: debited > U ? [{ token: a(0), amount: debited - U }] : [] });
  await expect(measureAggregatorTax({ raw, account: input.account, recipient: input.recipient!, diagnosticLimit: limit,
    client: client as unknown as AggregatorClient })).resolves.toMatchObject({ actualOutput: 2n * U });
  expect(client.simulate.mock.calls[0][0].recipient).toBe(input.recipient);
  const final = await buildAggregatorFinalQuote(input);
  const decoded = decodeFunctionData({ abi: EXECUTOR_ABI, data: final.swapTx!.data! });
  if (decoded.functionName !== 'swapExactInput' && decoded.functionName !== 'swapExactOutput') throw new Error('Unexpected method');
  expect(decoded.args[0].recipient).toBe(input.recipient);
  await expect(buildAggregatorFinalQuote({ ...input, recipient: a(11) })).rejects.toThrow('AGGREGATOR_QUOTE_CONTEXT_CHANGED');
});

it('refreshes all EO quantities on submission inside the original ceiling without mutating the displayed quote', async () => {
  const { raw, input } = await fixture();
  const original = raw.quote.plan.segments[0];
  raw.quote.plan = { ...raw.quote.plan, segments: [
    { ...original, amountOut: 4n * U, segment: { ...original.segment,
      params: { ...original.segment.params, tokens: [a(0), a(12)] } } },
    { ...original, fundingAmount: 4n * U, amountInMax: 4n * U, segment: { ...original.segment,
      params: { ...original.segment.params, tokens: [a(12), a(9)] } } },
  ] };
  raw.request.plan = raw.quote.plan;
  const before = structuredClone(raw), spent = U * 1005n / 1000n;
  const intermediate = 4n * U + U / 100n;
  const fresh = { ...raw.quote, amountIn: spent, plan: { ...raw.quote.plan, segments: raw.quote.plan.segments.map((s, i) =>
    ({ ...s, fundingAmount: i ? intermediate : spent, amountInMax: i ? intermediate : spent,
      amountOut: i ? s.amountOut : intermediate })) } };
  const readiness = await buildAggregatorFinalQuote(input);
  const requote = vi.spyOn(AggregatorClient.prototype, 'requote').mockResolvedValue(fresh);
  const final = await buildAggregatorFinalQuote({ ...input, purpose: 'submission' });
  const decoded = decodeFunctionData({ abi: EXECUTOR_ABI, data: final.swapTx!.data! });
  if (decoded.functionName !== 'swapExactOutput') throw new Error('Unexpected method');
  const request = decoded.args[0];
  expect(requote).toHaveBeenCalledWith(raw.request.plan, raw.request.amount, true, { account: input.account, context: raw.quoteContext });
  expect(request.limit).toBe(U * 101n / 100n);expect(request.amount).toBe(2n * U);
  expect(request.plan).toEqual(fresh.plan);expect(final.swapTx!.value).toBe(raw.request.limit.toString());
  expect(final.finalQuoteId).not.toBe(readiness.finalQuoteId);
  expect(raw).toEqual(before);
});

it.each(['over-limit', 'route', 'target', 'rpc'] as const)('fails closed for EO submission when refreshed %s changed', async (failure) => {
  const { raw, input } = await fixture(), fresh = structuredClone(raw.quote);
  if (failure === 'over-limit') fresh.amountIn = raw.request.limit + 1n;
  if (failure === 'target') fresh.amountOut++;
  if (failure === 'route') fresh.plan.segments[0].segment.params.hopData = ['0x5678'];
  const requote = vi.spyOn(AggregatorClient.prototype, 'requote');
  if (failure === 'rpc') requote.mockRejectedValue(new Error('RPC unavailable'));else requote.mockResolvedValue(fresh);
  await expect(buildAggregatorFinalQuote({ ...input, purpose: 'submission' })).rejects.toThrow(
    failure === 'rpc' ? 'RPC unavailable' : 'AGGREGATOR_QUOTE_CONTEXT_CHANGED');
});

it('keeps readiness and EI builds free of additional route RPCs', async () => {
  const requote = vi.spyOn(AggregatorClient.prototype, 'requote');
  await buildAggregatorFinalQuote((await fixture()).input);
  await buildAggregatorFinalQuote({ ...(await fixture('exactIn')).input, purpose: 'submission' });
  expect(requote).not.toHaveBeenCalled();
});
