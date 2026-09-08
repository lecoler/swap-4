import { SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import { isUnifiedV7RawQuote } from '../../../../domains/unified/core/types';
import {
  buildUnifiedDynamicSlippageRequest,
  resolveUnifiedDynamicSlippageState,
  stabilizeUnifiedDynamicSlippageOutcome,
  unifiedDynamicSlippageResolutionKey,
  type UnifiedDynamicSlippageRequest,
} from '../../../../domains/unified/versions/single-plan-v7/dynamic-slippage';
import { buildSwapAllowanceContextKey } from '../../../../domains/wallet/swap-allowance-model';
import { createProtectionSession } from '../create-protection-session';
import type { TradeProtectionAdapter, TradeProtectionInput } from '../protection';

function currentRequest(input: TradeProtectionInput, previous?: UnifiedDynamicSlippageRequest) {
  const raw = isUnifiedV7RawQuote(input.quote?.raw) ? input.quote.raw
    : isUnifiedV7RawQuote(previous?.quote.raw) ? previous.quote.raw : undefined;
  const scopeKey = [input.chainId, input.account?.toLowerCase() ?? '', input.recipient?.toLowerCase() ?? '',
  input.inputToken?.address.toLowerCase() ?? '', input.outputToken?.address.toLowerCase() ?? '',
  input.editedSide, input.editedSide === 'pay' ? input.payAmount : input.receiveAmount,
  input.allowanceSnapshot?.revision ?? '', raw?.executionPlan.mainRoute.routeHash.toLowerCase() ?? ''].join(':');
  const request = buildUnifiedDynamicSlippageRequest({
    ...input,
    scopeKey,
    allowanceContextKey: input.allowanceContext ? buildSwapAllowanceContextKey(input.allowanceContext) : undefined,
    allowanceSnapshot: input.allowanceSnapshot && input.allowanceContext
      && buildSwapAllowanceContextKey(input.allowanceSnapshot) === buildSwapAllowanceContextKey(input.allowanceContext)
      ? input.allowanceSnapshot : undefined,
  });
  if (request) return request;
  // A slippage update briefly clears the quote while rebuilding the same route.
  const canRetain = input.enabled && input.walletChainId === input.chainId
    && input.account && input.inputToken && input.outputToken && input.balanceReady && input.balanceSufficient;
  return canRetain && previous?.scopeKey === scopeKey ? previous : undefined;
}

export const protection: TradeProtectionAdapter = {
  quoteUsesEffectiveSlippage: true,
  measurementRequiredForSubmit: (quote) => !isUnifiedV7RawQuote(quote.raw) || quote.raw.mode !== 'internal',
  executionKey(quote) {
    const raw = isUnifiedV7RawQuote(quote.raw) ? quote.raw : undefined;
    return [quote.sourceId, quote.presentation?.approvalSpender?.toLowerCase() ?? '',
    raw?.profileRevision ?? '', raw?.abiAdapterRevision ?? ''].join(':');
  },
  createSession: () => createProtectionSession({
    request: currentRequest,
    resolve: resolveUnifiedDynamicSlippageState,
    resolutionKey: unifiedDynamicSlippageResolutionKey,
    stabilize: stabilizeUnifiedDynamicSlippageOutcome,
    simulate: async (request) => {
      const { simulateUnifiedDynamicSlippage } = await import('../../../../domains/unified/versions/single-plan-v7/dynamic-slippage-simulation');
      return simulateUnifiedDynamicSlippage(request);
    },
    retryMs: SWAP_REFRESH_POLICY.simulationRetryMs,
  }),
};
