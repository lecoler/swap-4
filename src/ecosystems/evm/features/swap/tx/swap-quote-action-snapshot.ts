import type { SwapStatus } from './swap-machine';
import type { QuoteActionSnapshot } from './swap-action-model';

export function deriveQuoteActionSnapshot(input: {
  status: SwapStatus;
  hasPendingQuoteEstimate: boolean;
  quoteBlockingMessage?: string;
  error?: string;
}): QuoteActionSnapshot {
  if (input.quoteBlockingMessage) {
    return { status: 'unavailable', message: input.quoteBlockingMessage };
  }
  switch (input.status) {
    case 'previewLoading':
      return { status: input.hasPendingQuoteEstimate ? 'ready' : 'loading' };
    case 'quoteUnavailable':
      return { status: 'unavailable' };
    case 'launched':
      return { status: 'launched' };
    case 'tradingUnavailable':
      return { status: 'tradingUnavailable' };
    case 'rateLimited':
      return { status: 'rateLimited', message: input.error };
    case 'error':
      return { status: 'error', message: input.error };
    case 'idle':
      return { status: 'idle' };
    default:
      return { status: 'ready' };
  }
}
