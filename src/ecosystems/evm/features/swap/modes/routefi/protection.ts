import { SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import { accountAwareOutputResolutionKey, buildAccountAwareOutputRequest, resolveAccountAwareOutputState } from '../../../../domains/routefi/onchain/account-aware-output';
import { buildSwapAllowanceContextKey } from '../../../../domains/wallet/swap-allowance-model';
import { createProtectionSession } from '../create-protection-session';
import type { TradeProtectionAdapter } from '../protection';

export const protection: TradeProtectionAdapter = {
  quoteUsesEffectiveSlippage: false,
  executionKey: (quote) => [quote.sourceId, quote.presentation?.approvalSpender?.toLowerCase() ?? ''].join(':'),
  createSession: () => createProtectionSession({
    request: (input) => buildAccountAwareOutputRequest({
      ...input,
      enabled: input.enabled && input.quote?.sourceId === 'routefi',
      allowanceContextKey: input.allowanceContext ? buildSwapAllowanceContextKey(input.allowanceContext) : undefined,
      allowanceSnapshot: input.allowanceSnapshot && input.allowanceContext
        && buildSwapAllowanceContextKey(input.allowanceSnapshot) === buildSwapAllowanceContextKey(input.allowanceContext)
        ? input.allowanceSnapshot : undefined,
    }),
    resolve: resolveAccountAwareOutputState,
    resolutionKey: accountAwareOutputResolutionKey,
    canMeasure: (request) => request.allowanceReady && request.allowanceSufficient,
    simulate: async (request) => {
      const { simulateAccountAwareOutput } = await import('../../../../domains/routefi/onchain/account-aware-output-simulation');
      return simulateAccountAwareOutput(request);
    },
    retryMs: SWAP_REFRESH_POLICY.simulationRetryMs,
  }),
};
