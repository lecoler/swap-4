import { mockQuoteActions } from '../fixtures/swap-quote-actions';
import { cleanup, render } from '@testing-library/preact';
import { useRef } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { RefreshTask, RefreshTaskHandle } from '../../src/shared/scheduler/global-refresh-scheduler';
import type { SwapRefreshEffectInput } from '../../src/ecosystems/evm/features/swap/page/swap-refresh-runtime';
import { HandlerTokenPriceClient } from '../../src/ecosystems/evm/domains/handler/handler-token-price-client';
import {
  preloadSwapRefreshRuntime,
  useSwapRefreshEffect,
} from '../../src/ecosystems/evm/features/swap/page/use-swap-refresh-effect';

const schedulerMock = vi.hoisted(() => ({
  register: vi.fn(),
}));

vi.mock('../../src/shared/scheduler/global-refresh-scheduler', () => ({
  globalRefreshScheduler: {
    register: schedulerMock.register,
  },
}));

const PRICE_TOKEN: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};

function Harness(props: {
  activeSwapMode?: SwapRefreshEffectInput['activeSwapMode'];
  chainId?: number;
  hasPriceWork?: boolean;
  isPreviewFresh?: boolean;
  pendingSwapRefreshRunKeyRef?: { current: string };
  quoteKey?: string;
  quoteRefreshRequestRevision?: number;
  readinessPrecheckKey?: string;
  refreshDefaultGasPrice?: () => Promise<string | undefined>;
  swapRefreshHandleRef?: { current: RefreshTaskHandle | null };
}) {
  const balanceDirtyKeyRef = useRef('');
  const latestSwapAsyncContextRef = useRef({ quoteKey: '', account: '', tokenIn: '', tokenOut: '' });
  const latestSwapStatusRef = useRef('idle' as const);
  const submitAttemptRef = useRef({ phase: 'idle' as const, sessionId: 0, intentKey: '' });
  const pendingSwapRefreshRunKeyRef = useRef('');
  const pollingQuoteContextRef = useRef({} as SwapRefreshEffectInput['pollingQuoteContext']);
  const readinessPrecheckKeyRef = useRef('');
  const swapRefreshHandleRef = useRef<RefreshTaskHandle | null>(null);
  useSwapRefreshEffect({
    activePriceTokens: props.hasPriceWork ? [PRICE_TOKEN] : [],
    activeSwapMode: props.activeSwapMode ?? 'routefi',
    allowanceReadinessKey: '',
    balanceDirtyKey: '',
    baseSlippageBps: 50,
    chainId: props.chainId ?? 56,
    currentQuoteKey: props.quoteKey ?? '',
    estimatedQuoteActive: false,
    hasActiveAmount: true,
    internalModeInitKey: '',
    isPreviewFresh: props.isPreviewFresh ?? false,
    previewKey: '',
    quotePollingSubmitting: false,
    quoteRefreshRequestRevision: props.quoteRefreshRequestRevision ?? 0,
    pollingQuoteContext: props.quoteKey ? pollingQuoteContextRef.current : undefined,
    readinessPrecheckKey: props.readinessPrecheckKey ?? '',
    status: 'idle',
    tokenPriceKey: props.hasPriceWork ? 'price-work' : '',
    refreshDefaultGasPrice: props.refreshDefaultGasPrice,
    balanceDirtyKeyRef,
    latestSwapAsyncContextRef,
    latestSwapStatusRef,
    submitAttemptRef,
    pendingSwapRefreshRunKeyRef: props.pendingSwapRefreshRunKeyRef ?? pendingSwapRefreshRunKeyRef,
    readinessPrecheckKeyRef,
    quoteActions: mockQuoteActions(),
    swapRefreshHandleRef: props.swapRefreshHandleRef ?? swapRefreshHandleRef,
  } as unknown as SwapRefreshEffectInput);
  return null;
}

describe('useSwapRefreshEffect default gas refresh', () => {
  beforeEach(() => {
    schedulerMock.register.mockReset();
    schedulerMock.register.mockImplementation(() => ({
      update: vi.fn(),
      unregister: vi.fn(),
      runNow: vi.fn(),
    }));
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('refreshes prices on provider source changes without waiting for the next tick and releases the old subscription', async () => {
    let changed!:(() => void);const stop = vi.fn();
    vi.spyOn(HandlerTokenPriceClient.prototype, 'subscribePriceChanges').mockImplementation((_chain, _tokens, listener) => {
      changed = listener;return stop;
    });
    const view = render(<Harness hasPriceWork chainId={4663} />);
    await vi.waitFor(() => expect(changed).toBeTypeOf('function'));
    const index = schedulerMock.register.mock.calls.findIndex(([task]) => task.id.startsWith('swap-price:'));
    const handle = schedulerMock.register.mock.results[index].value;
    act(() => changed());expect(handle.runNow).toHaveBeenCalledOnce();
    view.unmount();expect(stop).toHaveBeenCalledOnce();
    changed();expect(handle.runNow).toHaveBeenCalledOnce();
  });

  it('reuses the amount-intent preload promise without starting refresh work', async () => {
    const first = preloadSwapRefreshRuntime();
    const second = preloadSwapRefreshRuntime();

    expect(second).toBe(first);
    await expect(first).resolves.toBeDefined();
    expect(schedulerMock.register).not.toHaveBeenCalled();
  });

  it('registers default gas independently every 15 seconds and runs it immediately', async () => {
    const refreshDefaultGasPrice = vi.fn(async () => '200000000');
    render(<Harness refreshDefaultGasPrice={refreshDefaultGasPrice} />);

    expect(schedulerMock.register).toHaveBeenCalledTimes(1);
    const task = schedulerMock.register.mock.calls[0]?.[0] as RefreshTask;
    expect(task.id).toBe('swap-gas:56');
    expect(task.intervalMs).toBe(15_000);
    expect(task.runImmediately).toBe(true);
    expect(task.enabled?.()).toBe(true);

    await act(async () => {
      await task.run();
    });

    expect(refreshDefaultGasPrice).toHaveBeenCalledTimes(1);
  });

  it('does not register gas polling when a fixed speed is selected and Handler price has no work', () => {
    render(<Harness />);

    expect(schedulerMock.register).not.toHaveBeenCalled();
  });

  it('adds a gas task without restarting the existing price task', async () => {
    const refreshDefaultGasPrice = vi.fn(async () => '200000000');
    const view = render(<Harness hasPriceWork />);

    expect(schedulerMock.register).toHaveBeenCalledTimes(1);

    view.rerender(
      <Harness
        hasPriceWork
        refreshDefaultGasPrice={refreshDefaultGasPrice}
      />,
    );

    expect(schedulerMock.register).toHaveBeenCalledTimes(2);
    const task = schedulerMock.register.mock.calls[1]?.[0] as RefreshTask;
    expect(task.runImmediately).toBe(true);

    await act(async () => {
      await task.run();
    });

    expect(refreshDefaultGasPrice).toHaveBeenCalledTimes(1);
  });

  it('keeps gas independent of the Arbitrum quote interval', () => {
    render(<Harness chainId={42161} refreshDefaultGasPrice={vi.fn(async () => '20000000')} />);

    const task = schedulerMock.register.mock.calls[0]?.[0] as RefreshTask;
    expect(task.id).toBe('swap-gas:42161');
    expect(task.intervalMs).toBe(15_000);
    expect(task.runImmediately).toBe(true);
  });

  it('delivers an explicit quote refresh without replacing the registered task', () => {
    const pendingSwapRefreshRunKeyRef = { current: '' };
    const swapRefreshHandleRef: { current: RefreshTaskHandle | null } = { current: null };
    const handles: Array<RefreshTaskHandle & { runNow: ReturnType<typeof vi.fn> }> = [];
    schedulerMock.register.mockImplementation(() => {
      const handle = {
        update: vi.fn(),
        unregister: vi.fn(),
        runNow: vi.fn(),
      };
      handles.push(handle);
      return handle;
    });
    const view = render(
      <Harness
        pendingSwapRefreshRunKeyRef={pendingSwapRefreshRunKeyRef}
        quoteKey="quote-key"
        quoteRefreshRequestRevision={0}
        swapRefreshHandleRef={swapRefreshHandleRef}
      />,
    );
    expect(handles).toHaveLength(1);
    expect(handles[0]?.runNow).not.toHaveBeenCalled();

    pendingSwapRefreshRunKeyRef.current = 'quote-key';
    view.rerender(
      <Harness
        pendingSwapRefreshRunKeyRef={pendingSwapRefreshRunKeyRef}
        quoteKey="quote-key"
        quoteRefreshRequestRevision={1}
        swapRefreshHandleRef={swapRefreshHandleRef}
      />,
    );

    expect(handles).toHaveLength(1);
    expect(handles[0]?.unregister).not.toHaveBeenCalled();
    expect(handles[0]?.runNow).toHaveBeenCalledOnce();
    expect(pendingSwapRefreshRunKeyRef.current).toBe('');
  });

  it('keeps the quote task stable while readiness state changes', () => {
    const view = render(<Harness quoteKey="quote-key" />);

    expect(schedulerMock.register).toHaveBeenCalledTimes(1);
    const handle = schedulerMock.register.mock.results[0]?.value as RefreshTaskHandle & {
      runNow: ReturnType<typeof vi.fn>;
      unregister: ReturnType<typeof vi.fn>;
    };

    view.rerender(<Harness quoteKey="quote-key" readinessPrecheckKey="readiness-1" />);

    expect(schedulerMock.register).toHaveBeenCalledTimes(2);
    const readinessTask = schedulerMock.register.mock.calls[1]?.[0] as RefreshTask;
    const readinessHandle = schedulerMock.register.mock.results[1]?.value as RefreshTaskHandle & {
      runNow: ReturnType<typeof vi.fn>;
    };
    expect(readinessTask.id).toContain('swap-readiness:56:quote-key:readiness-1');
    expect(handle.unregister).not.toHaveBeenCalled();
    expect(handle.runNow).not.toHaveBeenCalled();
    expect(readinessHandle.runNow).toHaveBeenCalledOnce();
  });

  it('does not replace the quote task only because display freshness expires', () => {
    const view = render(<Harness quoteKey="quote-key" isPreviewFresh />);

    expect(schedulerMock.register).toHaveBeenCalledTimes(1);
    const handle = schedulerMock.register.mock.results[0]?.value as RefreshTaskHandle & {
      unregister: ReturnType<typeof vi.fn>;
    };

    view.rerender(<Harness quoteKey="quote-key" isPreviewFresh={false} />);

    expect(schedulerMock.register).toHaveBeenCalledTimes(1);
    expect(handle.unregister).not.toHaveBeenCalled();
  });

  it('replaces the quote task when the executable quote identity changes', () => {
    const view = render(<Harness quoteKey="quote-key-a" />);

    expect(schedulerMock.register).toHaveBeenCalledTimes(1);
    const firstTask = schedulerMock.register.mock.calls[0]?.[0] as RefreshTask;
    const firstHandle = schedulerMock.register.mock.results[0]?.value as RefreshTaskHandle & {
      unregister: ReturnType<typeof vi.fn>;
    };

    view.rerender(<Harness quoteKey="quote-key-b" />);

    expect(firstTask.id).toBe('swap-refresh:56:routefi:quote-key-a');
    expect(firstHandle.unregister).toHaveBeenCalledOnce();
    expect(schedulerMock.register).toHaveBeenCalledTimes(2);
    const secondTask = schedulerMock.register.mock.calls[1]?.[0] as RefreshTask;
    expect(secondTask.id).toBe('swap-refresh:56:routefi:quote-key-b');
  });

  it('replaces the quote task when route classification changes for the same pair', () => {
    const view = render(<Harness quoteKey="quote-key" />);

    const firstHandle = schedulerMock.register.mock.results[0]?.value as RefreshTaskHandle & {
      unregister: ReturnType<typeof vi.fn>;
    };
    view.rerender(<Harness activeSwapMode="evm-v2-child" quoteKey="quote-key" />);

    expect(firstHandle.unregister).toHaveBeenCalledOnce();
    expect(schedulerMock.register).toHaveBeenCalledTimes(2);
    const secondTask = schedulerMock.register.mock.calls[1]?.[0] as RefreshTask;
    expect(secondTask.id).toBe('swap-refresh:56:evm-v2-child:quote-key');
  });
});
