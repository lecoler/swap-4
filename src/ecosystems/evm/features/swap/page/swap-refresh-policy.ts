import { canPollQuote } from '../../../domains/quotes/quote-polling';
import type { QuoteRequestContext } from '../../../domains/quotes/quote-source';
import type { SwapStatus } from '../tx/swap-status';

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
