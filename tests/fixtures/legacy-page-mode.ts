// 只供公共页面回归夹具使用，不注册到应用，也不发起真实链请求。
import { vi } from 'vitest';
import { SWAP_REFRESH_POLICY } from '../../src/ecosystems/evm/config/quote-lifetime';
import { accountAwareOutputResolutionKey, buildAccountAwareOutputRequest, resolveAccountAwareOutputState } from '../../src/ecosystems/evm/domains/routefi/onchain/account-aware-output';
import { buildSwapAllowanceContextKey } from '../../src/ecosystems/evm/domains/wallet/swap-allowance-model';
import { createProtectionSession } from '../../src/ecosystems/evm/features/swap/modes/create-protection-session';
import { SwapSubmitAction } from '../../src/ecosystems/evm/features/swap/components/submit/SwapSubmitAction';
import { registerTradeMode } from '../../src/ecosystems/evm/features/swap/modes/register-trade-mode';
import { friendlyError } from '../../src/ecosystems/evm/domains/routefi/errors';
import { getRouteFiOnchainErrorCode } from '../../src/ecosystems/evm/domains/routefi/onchain/errors';
import { executionFailure } from '../../src/ecosystems/evm/features/swap/modes/failure';
import { findPendingRouteFiApproval, removePendingRouteFiSubmission, savePendingRouteFiSubmission } from '../../src/ecosystems/evm/domains/routefi/onchain/submit-tracking';

export function createLegacyPageSource() {
  return registerTradeMode({
    id: 'routefi', name: 'Page fixture', priority: 10, supports: () => true, quote: vi.fn(),
    execution: { buildFinalQuote: async (input) => {
      const { buildRouteFiOnchainFinalQuote } = await import('../../src/ecosystems/evm/domains/routefi/onchain/final-quote');
      return buildRouteFiOnchainFinalQuote(input);
    } },
  }, async () => ({
    TradeButton: SwapSubmitAction,
    describeError: (error) => {
      const code = getRouteFiOnchainErrorCode(error);
      return { ...executionFailure(error, code), message: friendlyError(error),
        diagnostic: code === 'TOKEN_TO_TOKEN_NOT_ALLOWED' ? { event: `routefi:${code}`, code } : undefined };
    },
    prepare: async (context) => {
      if (context.waitForTaxEvidence && !await context.waitForTaxEvidence()) return false;
      return context.waitForQuote();
    },
    submit: (context) => context.execute({ tracking: { namespace: 'routefi',
      findPendingApproval: findPendingRouteFiApproval, save: savePendingRouteFiSubmission, remove: removePendingRouteFiSubmission } }),
    protection: {
      quoteUsesEffectiveSlippage: false,
      executionKey: (quote) => [quote.sourceId, quote.presentation?.approvalSpender?.toLowerCase() ?? ''].join(':'),
      createSession: () => createProtectionSession({
        request: (input) => buildAccountAwareOutputRequest({ ...input,
          enabled: input.enabled && input.quote?.sourceId === 'routefi',
          allowanceContextKey: input.allowanceContext ? buildSwapAllowanceContextKey(input.allowanceContext) : undefined,
          allowanceSnapshot: input.allowanceSnapshot && input.allowanceContext
            && buildSwapAllowanceContextKey(input.allowanceSnapshot) === buildSwapAllowanceContextKey(input.allowanceContext)
            ? input.allowanceSnapshot : undefined }),
        resolve: resolveAccountAwareOutputState, resolutionKey: accountAwareOutputResolutionKey,
        canMeasure: (request) => request.allowanceReady && request.allowanceSufficient,
        simulate: async (request) => (await import('../../src/ecosystems/evm/domains/routefi/onchain/account-aware-output-simulation')).simulateAccountAwareOutput(request),
        retryMs: SWAP_REFRESH_POLICY.simulationRetryMs,
      }),
    },
  }));
}
