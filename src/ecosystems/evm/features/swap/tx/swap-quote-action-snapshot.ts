import type { SwapStatus } from './swap-status';
import type { QuoteActionSnapshot } from './swap-action-model';

export function deriveQuoteActionSnapshot(input: {
  status: SwapStatus;
  hasPendingQuoteEstimate: boolean;
  quoteBlockingMessage?: string;
}): QuoteActionSnapshot {
  if (input.quoteBlockingMessage) {
    return { status: 'unavailable' };
  }
  switch (input.status) {
    case 'previewLoading':
      return input.hasPendingQuoteEstimate ? { status: 'ready', pending: true } : { status: 'loading' };
    case 'quoteUnavailable':
      return { status: 'unavailable' };
    case 'launched':
      return { status: 'launched' };
    case 'tradingUnavailable':
      return { status: 'tradingUnavailable' };
    case 'rateLimited':
      return { status: 'rateLimited' };
    case 'error':
      return { status: 'error' };
    case 'idle':
      return { status: 'idle' };
    default:
      return { status: 'ready' };
  }
}
