import { render } from '@testing-library/preact';
import { useQuotePolling } from '../../src/hooks/useQuotePolling';
import type { QuoteRequestContext, QuoteResult, QuoteSource } from '../../src/domains/quotes/quote-source';
import { createQuoteSourceRegistry } from '../../src/domains/quotes/quote-source-registry';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';

const context = {
  chainId: 56,
  inputToken: {
    chainId: 56,
    address: '0x0000000000000000000000000000000000000000',
    symbol: 'BNB',
    decimals: 18,
  },
  outputToken: {
    chainId: 56,
    address: '0x55d398326f99059ff775485246999027b3197955',
    symbol: 'USDT',
    decimals: 18,
  },
  payAmount: '1',
  receiveAmount: '',
  quoteSide: 'exactIn',
  slippageBps: 50,
  feeMode: 'FROM_INPUT',
} satisfies QuoteRequestContext;

function PollingHarness(props: {
  onPollingChange: (active: boolean) => void;
  onSuccess?: (result: QuoteResult) => void;
  quote: QuoteSource['quote'];
}) {
  const source: QuoteSource = {
    id: 'routefi',
    name: 'RouteFi',
    priority: 10,
    supports: () => true,
    quote: props.quote,
  };
  useQuotePolling({
    enabled: true,
    hasActiveAmount: true,
    inputIdle: true,
    submitting: false,
    estimatedQuoteActive: false,
    requestKey: 'k1',
    context,
    registry: createQuoteSourceRegistry([() => source]),
    intervalMs: 100,
    onPollingChange: props.onPollingChange,
    onSuccess: props.onSuccess ?? vi.fn(),
  });
  return null;
}

describe('useQuotePolling', () => {
  afterEach(() => {
    globalRefreshScheduler.clearTasks();
    vi.useRealTimers();
  });

  it('shows polling loading immediately when a poll request starts', () => {
    vi.useFakeTimers();
    const onPollingChange = vi.fn();
    const quote = vi.fn(() => new Promise<never>(() => undefined));

    render(<PollingHarness onPollingChange={onPollingChange} quote={quote} />);
    vi.advanceTimersByTime(100);

    expect(onPollingChange).toHaveBeenCalledWith(true);
  });

  it('keeps the current quote when a CA polling refresh has no route', async () => {
    vi.useFakeTimers();
    const onPollingChange = vi.fn();
    const onSuccess = vi.fn();
    const quote = vi.fn(async () => {
      throw new Error('NO_ROUTE');
    });

    render(<PollingHarness onPollingChange={onPollingChange} onSuccess={onSuccess} quote={quote} />);
    await vi.advanceTimersByTimeAsync(100);

    expect(quote).toHaveBeenCalledOnce();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onPollingChange).toHaveBeenLastCalledWith(false);
  });
});
