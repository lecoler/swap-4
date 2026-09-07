import { render } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getChainRefreshIntervalMs } from '../../src/ecosystems/evm/config/chains';
import { useTokenPricePolling } from '../../src/ecosystems/evm/hooks/useTokenPricePolling';
import type { HandlerPoolKind } from '../../src/ecosystems/evm/domains/handler/handler-types';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

function PricePollingHarness(props: {
  chainId?: number;
  runImmediately?: boolean;
  onPrices: (prices: Record<string, number>) => void;
  getTokenPrices: ReturnType<typeof vi.fn>;
  poolKinds?: Record<string, HandlerPoolKind>;
}) {
  useTokenPricePolling({
    enabled: true,
    client: { getTokenPrices: props.getTokenPrices } as never,
    chainId: props.chainId ?? 56,
    tokens: [usdt],
    poolKinds: props.poolKinds,
    runImmediately: props.runImmediately,
    onPrices: props.onPrices,
  });
  return null;
}

describe('useTokenPricePolling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    globalRefreshScheduler.clearTasks();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps first screen quiet when immediate price loading is disabled', async () => {
    const onPrices = vi.fn();
    const getTokenPrices = vi.fn(async () => ({ [usdt.address.toLowerCase()]: 1 }));

    render(<PricePollingHarness runImmediately={false} onPrices={onPrices} getTokenPrices={getTokenPrices} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(onPrices).toHaveBeenCalledWith({});
    expect(getTokenPrices).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(getChainRefreshIntervalMs(56));
    });

    expect(getTokenPrices).toHaveBeenCalledOnce();
  });

  it('loads prices immediately by default for screens that need live USD values', async () => {
    const onPrices = vi.fn();
    const getTokenPrices = vi.fn(async () => ({ [usdt.address.toLowerCase()]: 1 }));

    render(<PricePollingHarness onPrices={onPrices} getTokenPrices={getTokenPrices} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(getTokenPrices).toHaveBeenCalledOnce();
  });

  it('uses the selected chain block time for scheduled polling', async () => {
    const onPrices = vi.fn();
    const getTokenPrices = vi.fn(async () => ({ [usdt.address.toLowerCase()]: 1 }));

    render(
      <PricePollingHarness
        chainId={8453}
        runImmediately={false}
        onPrices={onPrices}
        getTokenPrices={getTokenPrices}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(getChainRefreshIntervalMs(56));
    });
    expect(getTokenPrices).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(
        getChainRefreshIntervalMs(8453) - getChainRefreshIntervalMs(56),
      );
    });
    expect(getTokenPrices).toHaveBeenCalledOnce();
  });

  it('passes known Handler pool kinds into the price client', async () => {
    const onPrices = vi.fn();
    const getTokenPrices = vi.fn(async () => ({ [usdt.address.toLowerCase()]: 1 }));
    const poolKinds = { [usdt.address.toLowerCase()]: 'routefi' as const };

    render(<PricePollingHarness onPrices={onPrices} getTokenPrices={getTokenPrices} poolKinds={poolKinds} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(getTokenPrices).toHaveBeenCalledWith(56, [usdt], poolKinds);
  });
});
