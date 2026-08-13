import { describe, expect, it } from 'vitest';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import {
  resolveQuoteReadyStatus,
  shouldPauseQuotePolling,
} from '../../src/ecosystems/evm/features/swap/page/swap-quote-status-helpers';

describe('swap quote polling status', () => {
  it('only pauses quote polling while a transaction action is actively executing', () => {
    expect(shouldPauseQuotePolling('idle')).toBe(false);
    expect(shouldPauseQuotePolling('waitingDependencies')).toBe(false);
    expect(shouldPauseQuotePolling('approvalPending')).toBe(false);
    expect(shouldPauseQuotePolling('buildingTransaction')).toBe(true);
    expect(shouldPauseQuotePolling('approving')).toBe(true);
    expect(shouldPauseQuotePolling('batchSubmitting')).toBe(true);
    expect(shouldPauseQuotePolling('swapSubmitting')).toBe(true);
  });

  it('only treats Cheese state zero as tradeable', () => {
    const quote = (status: number): QuoteResult => ({
      sourceId: 'cheese',
      requestKey: 'cheese',
      routeLabel: 'Cheese',
      routeTokens: [],
      internalDetails: { kind: 'cheese', status, progressRate: status === 0 ? 50 : 99 },
      raw: {},
    });
    expect(resolveQuoteReadyStatus(quote(0))).toBe('previewReady');
    expect(resolveQuoteReadyStatus(quote(1))).toBe('tradingUnavailable');
  });
});
