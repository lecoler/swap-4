import { render, screen } from '@testing-library/preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandlerTaxResult } from '../../src/ecosystems/evm/domains/handler/handler-tax';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { SwapMode } from '../../src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator';
import { useHandlerTaxEffect } from '../../src/ecosystems/evm/features/swap/page/use-handler-tax-effect';

const loadRouteFiPairHandlerTaxMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/features/swap/page/handler-tax-runtime', () => ({
  loadRouteFiPairHandlerTax: loadRouteFiPairHandlerTaxMock,
}));

const bnb: Token = {
  chainId: 8453,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'ETH',
  name: 'Ether',
  decimals: 18,
};

const usdt: Token = {
  chainId: 8453,
  address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  symbol: 'USDC',
  name: 'Tether USD',
  decimals: 18,
};

const taxedToken: Token = {
  chainId: 8453,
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
  requestKey?: string;
  inputAmount?: string;
  planHash?: `0x${string}`;
  activeSwapMode?: SwapMode;
}) {
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<HandlerTaxResult | null>(null);
  const runKeyRef = useRef('');
  const tokenOut = props.commonPair ? usdt : taxedToken;
  const requestKey = props.requestKey ?? 'quote-key';
  const inputAmount = props.inputAmount ?? '1000000000000000000';
  const planHash = props.planHash ?? `0x${'a'.repeat(64)}`;
  const quoteResult = useMemo<QuoteResult>(
    () => ({ presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
      sourceId: 'routefi',
      requestKey,
      inputAmount,
      outputAmount: '300000000000000000000',
      routeLabel: 'RouteFi',
      routeTokens: [bnb.address, tokenOut.address],
      raw: props.unifiedRouteHash
        ? {
            kind: 'unified-single-plan-v7',
            quoteSide: props.quoteSide ?? 'exactIn',
            request: {
              tokenIn: bnb.address,
              tokenOut: tokenOut.address,
              amountIn: BigInt(inputAmount),
              slippageBps: 100,
            },
            executionPlan: {
              planHash,
              mainRoute: { routeHash: props.unifiedRouteHash },
            },
          }
        : { quoteNonce: props.quoteNonce },
    }),
    [inputAmount, planHash, props.quoteNonce, props.quoteSide, props.unifiedRouteHash, requestKey, tokenOut.address],
  );

  useHandlerTaxEffect({
    activeSwapMode: props.activeSwapMode ?? 'routefi',
    chainId: 8453,
    quoteSide: props.quoteSide ?? 'exactIn',
    currentQuoteKey: requestKey,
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
      chainId: 8453,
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
      await Promise.resolve();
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

  it('runs Unified V7 path-tax simulation for parent-child selection mode', async () => {
    const route = `0x${'f'.repeat(64)}` as const;
    render(
      <HandlerTaxHarness
        activeSwapMode="evm-v2-child"
        quoteNonce={1}
        unifiedRouteHash={route}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.dynamicImportSettled();
      await Promise.resolve();
    });

    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('tax-buy-bps').textContent).toBe('500');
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
    const planA = `0x${'8'.repeat(64)}` as const;
    const planB = `0x${'9'.repeat(64)}` as const;
    const { rerender } = render(
      <HandlerTaxHarness
        quoteNonce={1}
        requestKey="quote-a"
        planHash={planA}
        unifiedRouteHash={route}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.dynamicImportSettled();
    });
    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);
    rerender(
      <HandlerTaxHarness
        quoteNonce={2}
        requestKey="quote-b"
        planHash={planB}
        unifiedRouteHash={route}
      />,
    );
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

  it('retries a failed Unified tax simulation with the latest quote on the same route', async () => {
    const route = `0x${'b'.repeat(64)}` as const;
    const planA = `0x${'c'.repeat(64)}` as const;
    const planB = `0x${'d'.repeat(64)}` as const;
    loadRouteFiPairHandlerTaxMock
      .mockResolvedValueOnce({
        status: 'unavailable',
        buyTaxBps: null,
        sellTaxBps: null,
        transferTaxBps: null,
        failedStage: 0,
        statusBits: 0,
      })
      .mockResolvedValueOnce({
        status: 'success',
        buyTaxBps: 400,
        sellTaxBps: null,
        transferTaxBps: null,
        failedStage: 0,
        statusBits: 1,
        freshness: 'fresh',
        readiness: 'trusted-exact',
        trustedBuyTaxBps: 400,
      });
    const { rerender } = render(
      <HandlerTaxHarness
        quoteNonce={1}
        requestKey="quote-a"
        planHash={planA}
        unifiedRouteHash={route}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.dynamicImportSettled();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('tax-loading').textContent).toBe('false');

    rerender(
      <HandlerTaxHarness
        quoteNonce={2}
        requestKey="quote-b"
        planHash={planB}
        unifiedRouteHash={route}
      />,
    );
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await Promise.resolve();
    });

    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(2);
    expect(loadRouteFiPairHandlerTaxMock.mock.calls[1]?.[0].quoteResult.requestKey).toBe('quote-b');
    expect(screen.getByTestId('tax-buy-bps').textContent).toBe('400');
    expect(screen.getByTestId('tax-freshness').textContent).toBe('fresh');
  });

  it('re-runs Unified tax simulation immediately when the amount changes on the same route', async () => {
    const route = `0x${'e'.repeat(64)}` as const;
    const { rerender } = render(
      <HandlerTaxHarness quoteNonce={1} inputAmount="100" unifiedRouteHash={route} />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.dynamicImportSettled();
      await Promise.resolve();
    });
    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(1);

    rerender(<HandlerTaxHarness quoteNonce={2} inputAmount="200" unifiedRouteHash={route} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await Promise.resolve();
    });

    expect(loadRouteFiPairHandlerTaxMock).toHaveBeenCalledTimes(2);
    expect(loadRouteFiPairHandlerTaxMock.mock.calls[1]?.[0].quoteResult.inputAmount).toBe('200');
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
