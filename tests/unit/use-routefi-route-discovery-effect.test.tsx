import { act, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';
import { useRouteFiRouteDiscoveryEffect } from '../../src/ecosystems/evm/features/swap/page/use-routefi-route-discovery-effect';

const refreshRouteFiBestRoute = vi.hoisted(() => vi.fn(() => Promise.resolve(false)));
const onRouteChanged = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/features/swap/page/routefi-route-discovery-runtime', () => ({
  refreshRouteFiBestRoute,
}));

const context: QuoteRequestContext = {
  chainId: 56,
  inputToken: {
    chainId: 56,
    address: '0x0000000000000000000000000000000000000000',
    symbol: 'BNB',
    name: 'BNB',
    decimals: 18,
  },
  outputToken: {
    chainId: 56,
    address: '0x1111111111111111111111111111111111111111',
    symbol: 'TEST',
    name: 'Test Token',
    decimals: 18,
  },
  payAmount: '1',
  receiveAmount: '',
  quoteSide: 'exactIn',
  slippageBps: 100,
  feeMode: 'FROM_INPUT',
};

function Harness(props: { enabled?: boolean; requestKey: string; submitting?: boolean }): null {
  useRouteFiRouteDiscoveryEffect({
    enabled: props.enabled ?? true,
    activeSwapMode: 'routefi',
    currentQuoteKey: props.requestKey,
    pollingQuoteContext: {
      ...context,
      payAmount: props.requestKey === 'quote-2' ? '2' : '1',
    },
    quotePollingSubmitting: Boolean(props.submitting),
    onRouteChanged,
  });
  return null;
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('useRouteFiRouteDiscoveryEffect', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refreshRouteFiBestRoute.mockClear();
    refreshRouteFiBestRoute.mockResolvedValue(false);
    onRouteChanged.mockClear();
    globalRefreshScheduler.clearTasks();
  });

  afterEach(() => {
    globalRefreshScheduler.clearTasks();
    vi.useRealTimers();
  });

  it('debounces amount discovery for 100ms and restarts one 30-second schedule', async () => {
    const view = render(<Harness requestKey="quote-1" />);

    await advance(99);
    expect(refreshRouteFiBestRoute).not.toHaveBeenCalled();
    await advance(1);
    expect(refreshRouteFiBestRoute).toHaveBeenCalledTimes(1);

    await advance(29_999);
    expect(refreshRouteFiBestRoute).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(refreshRouteFiBestRoute).toHaveBeenCalledTimes(2);

    view.rerender(<Harness requestKey="quote-2" />);
    await advance(99);
    expect(refreshRouteFiBestRoute).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(refreshRouteFiBestRoute).toHaveBeenCalledTimes(3);
    expect(refreshRouteFiBestRoute).toHaveBeenLastCalledWith(expect.objectContaining({ requestKey: 'quote-2' }));

    await advance(30_000);
    expect(refreshRouteFiBestRoute).toHaveBeenCalledTimes(4);
  });

  it('does not run route discovery while a transaction is being prepared or sent', async () => {
    render(<Harness requestKey="quote-1" submitting />);
    await advance(31_000);
    expect(refreshRouteFiBestRoute).not.toHaveBeenCalled();
  });

  it('does not register legacy route discovery for a Unified chain', async () => {
    render(<Harness enabled={false} requestKey="quote-1" />);
    await advance(31_000);
    expect(refreshRouteFiBestRoute).not.toHaveBeenCalled();
  });

  it('applies a successful discovery quote even when the route hash did not change', async () => {
    refreshRouteFiBestRoute.mockResolvedValueOnce(true);
    render(<Harness requestKey="quote-1" />);

    await advance(100);

    expect(onRouteChanged).toHaveBeenCalledTimes(1);
  });
});
