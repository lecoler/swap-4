import type { QuoteRequestContext } from '../../../domains/quotes/quote-source';
import { canPollQuote } from '../../../domains/quotes/quote-polling';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import type { SwapStatus } from '../tx/swap-status';
import { isInternalSwapMode } from './swap-internal-mode-state';
import type { InternalModeInitState } from './swap-page-types';

export interface SwapQuoteRefreshPolicyInput {
  currentQuoteKey: string;
  estimatedQuoteActive: boolean;
  hasActiveAmount: boolean;
  pollingQuoteContext?: QuoteRequestContext;
  quotePollingSubmitting: boolean;
  status: SwapStatus;
}

export function canRefreshSwapQuote(input: SwapQuoteRefreshPolicyInput): boolean {
  const quoteContextReady = input.hasActiveAmount
    && Boolean(input.pollingQuoteContext && input.currentQuoteKey);
  const initialQuoteReady = quoteContextReady && input.status === 'previewLoading';
  return canPollQuote({
    enabled: quoteContextReady,
    pageVisible: true,
    hasActiveAmount: input.hasActiveAmount,
    inputIdle: quoteContextReady,
    submitting: input.quotePollingSubmitting,
    estimatedQuoteActive: initialQuoteReady ? false : input.estimatedQuoteActive,
  });
}

export function shouldShowSwapQuoteRefreshLoading(
  input: { isPreviewFresh: boolean; previewKey: string },
  requestKey: string,
): boolean {
  return !input.isPreviewFresh || input.previewKey !== requestKey;
}

export interface LegacyInternalAggregatePolicyInput {
  activeSwapMode: SwapMode;
  chainId: number;
  currentQuoteKey: string;
  hasActiveAmount: boolean;
  internalModeInitKey: string;
  internalModeInitState?: InternalModeInitState;
  pollingQuoteContext?: QuoteRequestContext;
}

export function shouldUseLegacyInternalAggregate(
  input: LegacyInternalAggregatePolicyInput,
  unifiedRuntime = isUnifiedSwapRuntime(input.chainId),
): boolean {
  return !unifiedRuntime
    && isInternalSwapMode(input.activeSwapMode)
    && Boolean(input.internalModeInitState && input.internalModeInitState.key === input.internalModeInitKey)
    && input.hasActiveAmount
    && Boolean(input.pollingQuoteContext && input.currentQuoteKey);
}
