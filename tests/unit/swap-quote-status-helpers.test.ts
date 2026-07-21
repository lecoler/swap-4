import { describe, expect, it } from 'vitest';
import { shouldPauseQuotePolling } from '../../src/ecosystems/evm/features/swap/page/swap-quote-status-helpers';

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
});
