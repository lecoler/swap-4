import { render, screen } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMemo, useRef, useState } from 'preact/hooks';
import type { HandlerTaxResult } from '../../src/ecosystems/evm/domains/handler/handler-tax';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { useHandlerTaxEffect } from '../../src/ecosystems/evm/features/swap/page/use-handler-tax-effect';

const loadRouteFiPairHandlerTaxMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/features/swap/page/handler-tax-runtime', () => ({
  loadRouteFiPairHandlerTax: loadRouteFiPairHandlerTaxMock,
}));

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const taxedToken: Token = {
  chainId: 56,
  address: '0x3333333333333333333333333333333333333333',
  symbol: 'TAX',
  name: 'Taxed Token',
  decimals: 18,
};

function HandlerTaxHarness(props: {
  quoteNonce: number;
  commonPair?: boolean;
  quoteAbsent?: boolean;
  quoteSide?: 'exactIn' | 'exactOut';
  unifiedRouteHash?: `0x${string}`;
}) {
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<HandlerTaxResult | null>(null);
  const runKeyRef = useRef('');
  const tokenOut = props.commonPair ? usdt : taxedToken;
  const quoteResult = useMemo<QuoteResult>(
    () => ({
      sourceId: 'routefi',
      requestKey: 'quote-key',
      inputAmount: '1000000000000000000',
      outputAmount: '300000000000000000000',
      routeLabel: 'RouteFi',
      routeTokens: [bnb.address, tokenOut.address],
      raw: props.unifiedRouteHash
        ? {
            kind: 'unified-single-plan-v7',
            quoteSide: props.quoteSide ?? 'exactIn',
            executionPlan: { mainRoute: { routeHash: props.unifiedRouteHash } },
          }
        : { quoteNonce: props.quoteNonce },
    }),
    [props.quoteNonce, props.quoteSide, props.unifiedRouteHash, tokenOut.address],
  );

  useHandlerTaxEffect({
    activeSwapMode: 'routefi',
    chainId: 56,
    quoteSide: props.quoteSide ?? 'exactIn',
    currentQuoteKey: 'quote-key',
    handlerTaxRunKeyRef: runKeyRef,
    hasActiveAmount: true,
    isPreviewFresh: true,
    quoteResult: props.quoteAbsent ? undefined : quoteResult,
    selectionTaxRoutesByToken: {},
    selectionTaxRoutesKey: props.unifiedRouteHash ? 'unified-tax-route' : '',
    selectionTaxRoutesReadyKey: props.unifiedRouteHash ? 'unified-tax-route' : '',
    tokenIn: bnb,
    tokenOut,
    wallet: {
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 56,
      provider: { request: vi.fn() },
    },
    setHandlerTaxDetails: setDetails,
    setHandlerTaxLoading: setLoading,
  });

  return (
    <div>
      <span data-testid="tax-loading">{String(loading)}</span>
      <span data-testid="tax-status">{details?.status ?? 'none'}</span>
      <span data-testid="tax-buy-bps">{details?.buyTaxBps ?? 'none'}</span>
      <span data-testid="tax-freshness">{details?.freshness ?? 'none'}</span>
    </div>
  );
}

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useHandlerTaxEffect', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    loadRouteFiPairHandlerTaxMock.mockReset();
    loadRouteFiPairHandlerTaxMock.mockResolvedValue({
      status: 'success',
      buyTaxBps: 500,
      sellTaxBps: 500,
      transferTaxBps: 0,
      failedStage: 0,
      statusBits: 7,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not leave tax loading stuck when the same run key is cancelled before debounce fires', async () => {
    const { rerender } = render(<HandlerTaxHarness quoteNonce={1} />);
    await flushEffects();

    expect(screen.getByTestId('tax-loading').textContent).toBe('true');

    rerender(<HandlerTaxHarness quoteNonce={2} />);
    await flushEffects();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
      await vi.dynamicImportSettled();
      await Promise.resolve();
    });

    expect(screen.getByTestId('tax-loading').textContent).toBe('false');
    expect(screen.getByTestId('tax-status').textContent).toBe('success');
  });

  it('resolves a common-token pair to zero tax without loading the simulation runtime', async () => {
    render(<HandlerTaxHarness quoteNonce={1} commonPair />);
    await flushEffects();

    expect(screen.getByTestId('tax-loading').textContent).toBe('false');
    expect(screen.getByTestId('tax-status').textContent).toBe('success');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
      await Promise.resolve();
    });
    expect(loadRouteFiPairHandlerTaxMock).not.toHaveBeenCalled();
  });

  it('runs Unified V7 path-tax simulation without an automatic-slippage gate', async () => {
    const routeA = `0x${'1'.repeat(64)}` as const;
    const routeB = `0x${'2'.repeat(64)}` as const;
    const { rerender } = render(<HandlerTaxHarness quoteNonce={1} unifiedRouteHash={routeA} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.dynamicImportSettled();
      await Promise.resolve();
    });
    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);

    rerender(<HandlerTaxHarness quoteNonce={2} unifiedRouteHash={routeB} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await Promise.resolve();
    });

    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the last Unified tax visible but stale when a replacement route cannot be simulated', async () => {
    const routeA = `0x${'6'.repeat(64)}` as const;
    const routeB = `0x${'7'.repeat(64)}` as const;
    loadRouteFiPairHandlerTaxMock
      .mockResolvedValueOnce({
        status: 'success',
        buyTaxBps: 300,
        sellTaxBps: null,
        transferTaxBps: null,
        failedStage: 0,
        statusBits: 1,
        freshness: 'fresh',
        readiness: 'trusted-exact',
        trustedBuyTaxBps: 300,
      })
      .mockResolvedValueOnce({
        status: 'unavailable',
        buyTaxBps: null,
        sellTaxBps: null,
        transferTaxBps: null,
        failedStage: 0,
        statusBits: 0,
      });
    const { rerender } = render(<HandlerTaxHarness quoteNonce={1} unifiedRouteHash={routeA} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.dynamicImportSettled();
      await Promise.resolve();
    });
    expect(screen.getByTestId('tax-buy-bps').textContent).toBe('300');
    expect(screen.getByTestId('tax-freshness').textContent).toBe('fresh');

    rerender(<HandlerTaxHarness quoteNonce={2} unifiedRouteHash={routeB} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId('tax-status').textContent).toBe('success');
    expect(screen.getByTestId('tax-buy-bps').textContent).toBe('300');
    expect(screen.getByTestId('tax-freshness').textContent).toBe('stale');
  });

  it('re-runs Unified V7 tax simulation when the user switches to Exact Output on the same route', async () => {
    const route = `0x${'5'.repeat(64)}` as const;
    const { rerender } = render(
      <HandlerTaxHarness quoteNonce={1} quoteSide="exactIn" unifiedRouteHash={route} />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.dynamicImportSettled();
      await Promise.resolve();
    });
    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);

    rerender(<HandlerTaxHarness quoteNonce={2} quoteSide="exactOut" unifiedRouteHash={route} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await Promise.resolve();
    });

    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(2);
  });

  it('keeps an in-flight Unified V7 tax simulation when only the periodic quote object changes', async () => {
    let resolveTax!: (result: HandlerTaxResult) => void;
    loadRouteFiPairHandlerTaxMock.mockReturnValueOnce(new Promise<HandlerTaxResult>((resolve) => {
      resolveTax = resolve;
    }));
    const route = `0x${'3'.repeat(64)}` as const;
    const { rerender } = render(<HandlerTaxHarness quoteNonce={1} unifiedRouteHash={route} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.dynamicImportSettled();
    });
    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);

    rerender(<HandlerTaxHarness quoteNonce={2} unifiedRouteHash={route} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('tax-loading').textContent).toBe('true');

    await act(async () => {
      resolveTax({
        status: 'success',
        buyTaxBps: 300,
        sellTaxBps: null,
        transferTaxBps: null,
        failedStage: 0,
        statusBits: 1,
      });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId('tax-loading').textContent).toBe('false');
    expect(screen.getByTestId('tax-status').textContent).toBe('success');
  });

  it('keeps Unified V7 tax state while the periodic quote refresh temporarily clears the quote object', async () => {
    let resolveTax!: (result: HandlerTaxResult) => void;
    loadRouteFiPairHandlerTaxMock.mockReturnValueOnce(new Promise<HandlerTaxResult>((resolve) => {
      resolveTax = resolve;
    }));
    const route = `0x${'4'.repeat(64)}` as const;
    const { rerender } = render(<HandlerTaxHarness quoteNonce={1} unifiedRouteHash={route} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.dynamicImportSettled();
    });
    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);

    rerender(<HandlerTaxHarness quoteNonce={2} unifiedRouteHash={route} quoteAbsent />);
    await flushEffects();
    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveTax({
        status: 'success',
        buyTaxBps: 300,
        sellTaxBps: null,
        transferTaxBps: null,
        failedStage: 0,
        statusBits: 1,
      });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId('tax-loading').textContent).toBe('false');
    expect(screen.getByTestId('tax-status').textContent).toBe('success');

    rerender(<HandlerTaxHarness quoteNonce={3} unifiedRouteHash={route} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await Promise.resolve();
    });
    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);
  });
});
