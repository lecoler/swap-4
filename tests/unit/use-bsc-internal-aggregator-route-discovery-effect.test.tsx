import { act, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';
import { buildBscInternalAggregatorIntent } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { useBscInternalAggregatorRouteDiscoveryEffect } from '../../src/ecosystems/evm/features/swap/page/use-bsc-internal-aggregator-route-discovery-effect';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';

const refreshBestRoute = vi.hoisted(() => vi.fn(() => Promise.resolve(false)));
const onRouteChanged = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/features/swap/page/bsc-internal-aggregator-route-discovery-runtime', () => ({
  refreshBscInternalAggregatorBestRoute: refreshBestRoute,
}));

const main = '0x1111111111111111111111111111111111111111' as const;
const raised = '0x2222222222222222222222222222222222222222' as const;
const usdt = '0x55d398326f99059ff775485246999027b3197955' as const;
const match = { kind: 'fourmeme' as const, mainTokenAddress: main, raisedTokenAddress: raised, isSell: false };

function token(address: `0x${string}`, symbol: string): Token {
  return { chainId: 56, address, symbol, name: symbol, decimals: 18 };
}

function context(payAmount: string): QuoteRequestContext {
  const inputToken = token(usdt, 'USDT');
  const outputToken = token(main, 'MAIN');
  return {
    chainId: 56,
    inputToken,
    outputToken,
    payAmount,
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 100,
    feeMode: 'FROM_INPUT',
    internalAggregatorIntent: buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match,
      inputToken,
      outputToken,
      actualRaisedTokenAddress: raised,
      capabilityRevision: 'revision',
      quoteSide: 'exactIn',
    }),
  };
}

function Harness(props: { enabled?: boolean; requestKey: string; submitting?: boolean }): null {
  useBscInternalAggregatorRouteDiscoveryEffect({
    enabled: props.enabled,
    currentQuoteKey: props.requestKey,
    match,
    pollingQuoteContext: context(props.requestKey === 'quote-2' ? '2' : '1'),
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

describe('useBscInternalAggregatorRouteDiscoveryEffect', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refreshBestRoute.mockClear();
    refreshBestRoute.mockResolvedValue(false);
    onRouteChanged.mockClear();
    globalRefreshScheduler.clearTasks();
  });

  afterEach(() => {
    globalRefreshScheduler.clearTasks();
    vi.useRealTimers();
  });

  it('金额变化后 100ms 发现当前最优路径，并保留 30 秒周期刷新', async () => {
    const view = render(<Harness requestKey="quote-1" />);

    await advance(99);
    expect(refreshBestRoute).not.toHaveBeenCalled();
    await advance(1);
    expect(refreshBestRoute).toHaveBeenCalledTimes(1);

    view.rerender(<Harness requestKey="quote-2" />);
    await advance(99);
    expect(refreshBestRoute).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(refreshBestRoute).toHaveBeenCalledTimes(2);
    expect(refreshBestRoute).toHaveBeenLastCalledWith(expect.objectContaining({
      requestKey: 'quote-2',
      context: expect.objectContaining({ payAmount: '2' }),
    }));

    await advance(30_000);
    expect(refreshBestRoute).toHaveBeenCalledTimes(3);
  });

  it('交易准备或提交期间不启动后台路径发现', async () => {
    render(<Harness requestKey="quote-1" submitting />);
    await advance(31_000);
    expect(refreshBestRoute).not.toHaveBeenCalled();
  });

  it('Unified Runtime 禁用旧内盘路径发现', async () => {
    render(<Harness requestKey="quote-1" enabled={false} />);
    await advance(31_000);
    expect(refreshBestRoute).not.toHaveBeenCalled();
  });

  it('只应用当前金额成功发现的路径结果', async () => {
    let resolveFirst!: (value: boolean) => void;
    refreshBestRoute
      .mockImplementationOnce(() => new Promise<boolean>((resolve) => {
        resolveFirst = resolve;
      }))
      .mockResolvedValueOnce(true);
    const view = render(<Harness requestKey="quote-1" />);
    await advance(100);

    view.rerender(<Harness requestKey="quote-2" />);
    await advance(100);
    await act(async () => resolveFirst(true));

    expect(onRouteChanged).toHaveBeenCalledTimes(1);
    expect(onRouteChanged).toHaveBeenCalledWith('quote-2');
  });
});
