import type { Address } from 'viem';
import { getSwapRefreshIntervalMs } from '../../config/quote-lifetime';
import { AggregatorClient, stableHash } from './client';
import { observeTransferMismatch } from './transfer-observations';
import type { RawAggregatorQuote, RouteQuote, SwapRequest, SwapResult } from './types';

export interface AggregatorTaxEvidence {
  identity: string;
  quoteSide: 'exactIn' | 'exactOut';
  quotedInput: bigint;
  quotedOutput: bigint;
  inputDebited: bigint;
  inputRefundReceived: bigint;
  actualInputSpent: bigint;
  actualOutput: bigint;
  /** EI is an output deduction; EO is extra input cost. Neither is a universal token tax. */
  outputDeductionBps?: number;
  additionalInputBps?: number;
  result: SwapResult;
  createdAt: number;
  expiresAt: number;
}
const ceilRatio = (difference: bigint, denominator: bigint) => Number((difference * 10000n + denominator - 1n) / denominator);

export function analyzeAggregatorSimulation(request: SwapRequest, quote: RouteQuote, actual: SwapResult, exactOutput: boolean) {
  if (actual.inputDebited < actual.inputRefundReceived || actual.amountInSpent !== actual.inputDebited - actual.inputRefundReceived) throw new Error('AGGREGATOR_SIMULATION_ACCOUNTING_INVALID');
  const refunds = actual.refunds.filter((r) => r.token.toLowerCase() === request.tokenIn.toLowerCase()).reduce((sum, r) => sum + r.amount, 0n);
  if (refunds !== actual.inputRefundReceived || actual.inputDebited > (exactOutput ? request.limit : request.amount)) throw new Error('AGGREGATOR_SIMULATION_LIMIT_INVALID');
  if (quote.amountIn <= 0n || quote.amountOut <= 0n || actual.amountOutReceived <= 0n) throw new Error('AGGREGATOR_SIMULATION_ZERO_OUTPUT');
  if (exactOutput) {
    if (actual.amountOutReceived < request.amount) throw new Error('AGGREGATOR_SIMULATION_NET_TARGET_MISSED');
    return { additionalInputBps: actual.amountInSpent > quote.amountIn ? ceilRatio(actual.amountInSpent - quote.amountIn, quote.amountIn) : 0 };
  }
  return { outputDeductionBps: actual.amountOutReceived < quote.amountOut ? ceilRatio(quote.amountOut - actual.amountOutReceived, quote.amountOut) : 0 };
}

/** Simulates the current quote once normally; repricing is only needed after actual EO transfer evidence. */
export async function measureAggregatorTax(input: {
  raw: RawAggregatorQuote;
  account: Address;
  recipient: Address;
  diagnosticLimit: bigint;
  client?: AggregatorClient;
}): Promise<AggregatorTaxEvidence> {
  const { raw, account, recipient } = input;
  if (account.toLowerCase() !== raw.context.account?.toLowerCase()) throw new Error('AGGREGATOR_SIMULATION_ACCOUNT_CHANGED');
  if (recipient.toLowerCase() !== raw.request.recipient.toLowerCase()) throw new Error('AGGREGATOR_SIMULATION_RECIPIENT_CHANGED');
  const client = input.client ?? new AggregatorClient(raw.deployment);
  const eo = raw.context.quoteSide === 'exactOut';
  const context = { ...raw.quoteContext, recipient };
  // The quote lifecycle already supplies the current amount and route. Do not
  // insert another fixed-route RPC before every account simulation.
  let quote = raw.quote;
  const reference = quote;
  if (input.diagnosticLimit <= 0n || (eo && input.diagnosticLimit < quote.amountIn)) throw new Error('AGGREGATOR_DIAGNOSTIC_BUDGET_INVALID');
  let request = { ...raw.request, plan: quote.plan, recipient, limit: input.diagnosticLimit };
  let actual: SwapResult;
  const scope = { deployment: raw.deployment, account, recipient, amount: raw.request.amount };
  const boundaries = quote.plan.segments.reduce((n, s) => n + s.segment.params.hopData.length + 1, 0);
  for (let attempts = 0; ; attempts++) {
    try { actual = await client.simulate(request, eo, account); break; } catch (error) {
      if (!eo || attempts >= boundaries) throw error;
      const refined = observeTransferMismatch(error, quote.plan, scope);
      if (!refined) throw error;
      quote = await client.requote(refined, raw.request.amount, true, { account, context });
      // Refresh the displayed quote/approval normally; never increase the diagnostic or signed ceiling here.
      if (quote.amountIn > input.diagnosticLimit) throw Object.assign(new Error('AGGREGATOR_DIAGNOSTIC_BUDGET_INVALID'), { cause: error });
      request = { ...request, plan: quote.plan };
    }
  }
  const measured = analyzeAggregatorSimulation(request, reference, actual, eo);
  const createdAt = Date.now();
  return {
    identity: stableHash([raw.deployment.revision, raw.routeHash, account.toLowerCase(), recipient.toLowerCase(), raw.context.quoteSide, raw.request.amount, input.diagnosticLimit]),
    quoteSide: raw.context.quoteSide, quotedInput: reference.amountIn, quotedOutput: reference.amountOut,
    inputDebited: actual.inputDebited, inputRefundReceived: actual.inputRefundReceived, actualInputSpent: actual.amountInSpent,
    actualOutput: actual.amountOutReceived, result: actual, ...measured, createdAt,
    expiresAt: createdAt + getSwapRefreshIntervalMs(raw.deployment.chainId, 'dynamicTax'),
  };
}
