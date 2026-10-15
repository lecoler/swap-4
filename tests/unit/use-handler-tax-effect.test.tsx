import { render, screen } from '@testing-library/preact';
import { useMemo, useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSwapRefreshIntervalMs } from '../../src/ecosystems/evm/config/quote-lifetime';
import type { HandlerTaxResult } from '../../src/ecosystems/evm/domains/handler/handler-tax';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { PathTaxProbe } from '../../src/ecosystems/evm/domains/trading/trade-adapter';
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
  pathTaxProbe?: PathTaxProbe;
  account?: `0x${string}`;
}) {
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<HandlerTaxResult | null>(null);
  const tokenOut = props.commonPair ? usdt : taxedToken;
  const requestKey = props.requestKey ?? 'quote-key';
  const inputAmount = props.inputAmount ?? '1000000000000000000';
  const planHash = props.planHash ?? `0x${'a'.repeat(64)}`;
  const quoteResult = useMemo<QuoteResult>(
    () => ({ presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture', pathTaxProbe: props.pathTaxProbe },
      sourceId: 'external:swap-aggregator',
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
    [inputAmount, planHash, props.quoteNonce, props.quoteSide, props.unifiedRouteHash, props.pathTaxProbe, requestKey, tokenOut.address],
  );

  useHandlerTaxEffect({
    activeSwapMode: props.activeSwapMode ?? 'swap-aggregator',
    chainId: 8453,
    quoteSide: props.quoteSide ?? 'exactIn',
    currentQuoteKey: requestKey,
    hasActiveAmount: true,
    isPreviewFresh: true,
    quoteResult: props.quoteAbsent ? undefined : quoteResult,
    tokenIn: bnb,
    tokenOut,
    wallet: {
      walletId: 'metamask',
      account: props.account ?? '0x1111111111111111111111111111111111111111',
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
      <span data-testid="tax-trusted">{details?.trustedBuyTaxBps ?? 'none'}</span>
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

  it('runs a mode path probe in the background and preserves measured zero through quote refreshes', async () => {
    const measure = vi.fn().mockResolvedValue({ source: 'path-simulation', bps: 0 });
    const probe = { key: 'route-a', measure };
    const props = { activeSwapMode: 'swap-aggregator' as const, pathTaxProbe: probe };
    const { rerender } = render(<HandlerTaxHarness {...props} quoteNonce={1} />);
    await flushEffects();
    expect(measure).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(screen.getByTestId('tax-buy-bps').textContent).toBe('0');
    expect(screen.getByTestId('tax-trusted').textContent).toBe('0');
    expect(loadRouteFiPairHandlerTaxMock).not.toHaveBeenCalled();
    rerender(<HandlerTaxHarness {...props} quoteNonce={2} quoteAbsent />);
    await flushEffects();
    expect(screen.getByTestId('tax-buy-bps').textContent).toBe('0');
    rerender(<HandlerTaxHarness {...props} quoteNonce={3} inputAmount="2000000000000000000" requestKey="amount-2" />);
    await flushEffects();
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(measure).toHaveBeenCalledOnce();
    await act(async () => { await vi.advanceTimersByTimeAsync(getSwapRefreshIntervalMs(8453, 'dynamicTax')); });
    expect(measure).toHaveBeenCalledTimes(2);
  });

  it.each(['route', 'direction', 'account'] as const)('discards an obsolete mode path sample after a %s change', async (change) => {
    let finish!: (value: { source: 'path-simulation'; bps: number }) => void;
    const oldMeasure = vi.fn(() => new Promise<{ source: 'path-simulation'; bps: number }>((resolve) => { finish = resolve; }));
    const newMeasure = vi.fn().mockResolvedValue({ source: 'path-simulation', bps: 123 });
    const { rerender } = render(<HandlerTaxHarness activeSwapMode="swap-aggregator" quoteNonce={1} pathTaxProbe={{ key: 'route-a', measure: oldMeasure }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    rerender(<HandlerTaxHarness activeSwapMode="swap-aggregator" quoteNonce={2}
      quoteSide={change === 'direction' ? 'exactOut' : 'exactIn'}
      account={change === 'account' ? '0x2222222222222222222222222222222222222222' : undefined}
      pathTaxProbe={{ key: change === 'route' ? 'route-b' : 'route-a', measure: newMeasure }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(oldMeasure.mock.calls[0]).toBeDefined();
    await act(async () => { finish({ source: 'path-simulation', bps: 900 }); });
    expect(screen.getByTestId('tax-buy-bps').textContent).toBe('123');
    expect(screen.getByTestId('tax-loading').textContent).toBe('false');
  });

  it('keeps unavailable samples unknown, retries, and preserves earlier evidence only as stale on failure', async () => {
    const measure = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce({ source: 'path-simulation', bps: 321 }).mockRejectedValue(new Error('unavailable'));
    render(<HandlerTaxHarness activeSwapMode="swap-aggregator" quoteNonce={1} pathTaxProbe={{ key: 'retry', measure }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(screen.getByTestId('tax-status').textContent).toBe('unavailable');
    expect(screen.getByTestId('tax-buy-bps').textContent).toBe('none');
    await act(async () => { await vi.advanceTimersByTimeAsync(getSwapRefreshIntervalMs(8453, 'dynamicTax')); });
    expect(screen.getByTestId('tax-buy-bps').textContent).toBe('321');
    await act(async () => { await vi.advanceTimersByTimeAsync(getSwapRefreshIntervalMs(8453, 'dynamicTax')); });
    expect(screen.getByTestId('tax-freshness').textContent).toBe('stale');
    expect(screen.getByTestId('tax-buy-bps').textContent).toBe('321');
    expect(screen.getByTestId('tax-trusted').textContent).toBe('none');
  });
});
