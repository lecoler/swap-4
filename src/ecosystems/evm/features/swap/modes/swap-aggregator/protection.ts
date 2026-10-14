import { MAX_SLIPPAGE_BPS } from '../../../../../../shared/settings/slippage';
import { SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { AUTO_SLIPPAGE_EXTRA_BPS } from '../../../../domains/quotes/slippage-policy';
import type { DynamicSlippageSnapshotView } from '../../../../domains/quotes/dynamic-slippage';
import type { TradeSimulationState } from '../../../../domains/trading/simulation-state';
import { stableHash } from '../../../../domains/swap-aggregator/client';
import { AGGREGATOR_SOURCE_ID, isAggregatorQuote, type RawAggregatorQuote } from '../../../../domains/swap-aggregator/types';
import { measureAggregatorTax } from '../../../../domains/swap-aggregator/dynamic-tax';
import { createProtectionSession } from '../create-protection-session';
import type { TradeProtectionAdapter, TradeProtectionInput } from '../protection';

interface Measurement {
  identity: string;
  scopeKey: string;
  raw: RawAggregatorQuote;
  account: `0x${string}`;
  recipient: `0x${string}`;
  diagnosticLimit: bigint;
}
interface Snapshot extends DynamicSlippageSnapshotView { scopeKey: string; expiresAt: number; }
function currentRequest(input: TradeProtectionInput, previous?: Measurement): Measurement | undefined {
  if (!input.enabled || input.chainId !== input.walletChainId || !input.account || !input.inputToken || !input.outputToken
    || !input.balanceReady || !input.balanceSufficient) return undefined;
  const raw = isAggregatorQuote(input.quote?.raw) ? input.quote.raw : undefined;
  const scopeKey = [input.chainId, input.account.toLowerCase(), (input.recipient ?? input.account).toLowerCase(),
    input.inputToken.address.toLowerCase(), input.outputToken.address.toLowerCase(), input.editedSide,
    input.editedSide === 'pay' ? input.payAmount : input.receiveAmount, input.allowanceSnapshot?.revision ?? ''].join(':');
  if (!raw || input.quote?.sourceId !== AGGREGATOR_SOURCE_ID || input.currentQuoteKey !== input.executablePreviewKey
    || input.quote.requestKey !== input.currentQuoteKey) return previous?.scopeKey === scopeKey ? previous : undefined;
  if (raw.deployment.chainId !== input.chainId || raw.context.account?.toLowerCase() !== input.account.toLowerCase()
    || raw.request.tokenIn.toLowerCase() !== input.inputToken.address.toLowerCase() || raw.request.tokenOut.toLowerCase() !== input.outputToken.address.toLowerCase()
    || raw.context.quoteSide !== (input.editedSide === 'pay' ? 'exactIn' : 'exactOut')) return undefined;
  const eo = raw.context.quoteSide === 'exactOut';
  const needed = eo ? raw.request.limit : raw.request.amount;
  const allowance = input.allowanceSnapshot;
  if (raw.request.tokenIn !== ZERO_ADDRESS && (!allowance || allowance.status !== 'ready' || allowance.allowance < needed
    || allowance.chainId !== input.chainId || allowance.account.toLowerCase() !== input.account.toLowerCase()
    || allowance.token.toLowerCase() !== raw.request.tokenIn.toLowerCase() || allowance.spender.toLowerCase() !== (raw.approvalSpender ?? raw.deployment.contracts.SwapExecutor).toLowerCase())) return undefined;
  const recipient = input.recipient ?? input.account;
  return {
    identity: stableHash([scopeKey, raw.deployment.revision, raw.routeHash, raw.request.amount]), scopeKey,
    raw, account: input.account, recipient, diagnosticLimit: eo ? raw.request.limit : 1n,
  };
}
function resolve(request: Measurement | undefined, state: TradeSimulationState<Snapshot>) {
  if (!request) return { status: 'ineligible' as const };
  if (state.status === 'ready' && state.snapshot.identity === request.identity) {
    return state.snapshot.expiresAt > Date.now() ? { status: 'ready' as const, snapshot: state.snapshot }
      : { status: 'pending' as const, identity: request.identity, lastKnownGood: state.snapshot };
  }
  if (state.status === 'blocked' && state.identity === request.identity && state.retryAt > Date.now()) return state;
  if ((state.status === 'unavailable' || state.status === 'simulating') && state.identity === request.identity) {
    const lastKnownGood = state.lastKnownGood?.scopeKey === request.scopeKey ? state.lastKnownGood : undefined;
    return { status: state.status === 'unavailable' && state.retryAt > Date.now() ? 'unavailable' as const : 'pending' as const,
      identity: request.identity, lastKnownGood };
  }
  return { status: 'pending' as const, identity: request.identity };
}

export const protection: TradeProtectionAdapter = {
  quoteUsesEffectiveSlippage: true,
  executionKey(quote) {
    if (!isAggregatorQuote(quote.raw)) return AGGREGATOR_SOURCE_ID;
    return `${AGGREGATOR_SOURCE_ID}:${quote.raw.deployment.revision}:${quote.raw.deployment.contracts.SwapExecutor.toLowerCase()}`;
  },
  createSession: () => createProtectionSession<Measurement, Snapshot>({
    request: currentRequest, resolve,
    resolutionKey: (r) => r.status === 'ready' ? `ready:${r.snapshot.identity}:${r.snapshot.accountAutoSlippageBps}`
      : r.status === 'ineligible' ? 'ineligible' : `${r.status}:${r.identity}`,
    retryMs: SWAP_REFRESH_POLICY.simulationRetryMs,
    async simulate(request) {
      const result = await measureAggregatorTax(request);
      const rate = result.additionalInputBps ?? result.outputDeductionBps!;
      const bps = rate + AUTO_SLIPPAGE_EXTRA_BPS;
      if (bps > MAX_SLIPPAGE_BPS) return { status: 'blocked', identity: request.identity, reason: 'slippage-too-high',
        retryAt: result.expiresAt, accountAutoSlippageBps: bps, dynamicDeductionBps: result.outputDeductionBps };
      const alreadyIncluded = request.raw.quote.plan.segments.some((s) => s.segment.params.context !== '0x');
      return { status: 'ready', snapshot: { identity: request.identity, scopeKey: request.scopeKey, expiresAt: result.expiresAt,
        dynamicDeductionBps: result.outputDeductionBps, inputCostBps: result.additionalInputBps,
        taxBasis: alreadyIncluded ? 'additional' : undefined, marketBufferBps: AUTO_SLIPPAGE_EXTRA_BPS, accountAutoSlippageBps: bps } };
    },
  }),
};
