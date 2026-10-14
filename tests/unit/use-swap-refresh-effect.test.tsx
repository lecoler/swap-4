import { mockQuoteActions } from '../fixtures/swap-quote-actions';
import { cleanup, render } from '@testing-library/preact';
import { useRef } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { RefreshTask, RefreshTaskHandle } from '../../src/shared/scheduler/global-refresh-scheduler';
import type { SwapRefreshEffectInput } from '../../src/ecosystems/evm/features/swap/page/swap-refresh-runtime';
import { HandlerTokenPriceClient } from '../../src/ecosystems/evm/domains/handler/handler-token-price-client';
import { useSwapQuoteRequest } from '../../src/ecosystems/evm/features/swap/page/use-swap-quote-request';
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
  hasActiveAmount?: boolean;
  priceQuoteResult?: SwapRefreshEffectInput['priceQuoteResult'];
  setPrices?: SwapRefreshEffectInput['setPrices'];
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
    hasActiveAmount: props.hasActiveAmount ?? true,
    priceQuoteResult: props.priceQuoteResult,
    setPrices: props.setPrices,
    setPriceRefreshKey: () => undefined,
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

const ETH: Token = { ...PRICE_TOKEN, chainId: 1, symbol: 'ETH' };
const COLD_TOKEN: Token = { chainId: 1, address: '0x2ce17d91b9fcdd59bb26a3f4f835d3640881eb18', symbol: 'SAMPLE', decimals: 18 };
const FEE_POLICY = { allowed: true, feeMode: 'FROM_INPUT' } as const;
function RequestHarness(props: {
  slippage: number;
  quoteActions: SwapRefreshEffectInput['quoteActions'];
  pending: { current: string };
  handle: { current: RefreshTaskHandle | null };
  wake: Parameters<typeof useSwapQuoteRequest>[0]['setQuoteRefreshRequestRevision'];
}) {
  const rate = useRef(undefined), burst = useRef(undefined), readiness = useRef('');
  const context = useRef({ quoteKey: '', account: '', tokenInAddress: '', tokenOutAddress: '' });
  useSwapQuoteRequest({
    activeAmount: '0.001', payAmount: '0.001', receiveAmount: '', editedSide: 'pay',
    activeSwapMode: 'swap-aggregator', chainId: 1, tokenIn: ETH, tokenOut: COLD_TOKEN,
    onchainFeeModePolicy: FEE_POLICY,
    receiveInputReadonly: false, quoteRequestSlippageBps: props.slippage, v2SelectionRevision: 0,
    currentQuoteKey: 'previous-quote', quoteRateRef: rate, quoteInputBurstRef: burst,
    pendingSwapRefreshRunKeyRef: props.pending, readinessPrecheckKeyRef: readiness,
    swapRefreshHandleRef: props.handle, latestSwapAsyncContextRef: context, quoteActions: props.quoteActions,
    setError: vi.fn(), clearQuoteBlockingMessage: vi.fn(), setStatus: vi.fn(),
    setReceiveAmount: vi.fn(), setPayAmount: vi.fn(), setQuoteBlockingMessage: vi.fn(),
    setQuoteRefreshRequestRevision: props.wake,
  });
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts the new quote after late auto-slippage replaces a still-registered old task', async () => {
    vi.useFakeTimers();
    const pending = { current: '' }, handle = { current: null as RefreshTaskHandle | null };
    const actions = mockQuoteActions(), wake = vi.fn();
    const request = render(<RequestHarness slippage={50} quoteActions={actions} pending={pending} handle={handle} wake={wake} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const oldKey = vi.mocked(actions.request).mock.calls[0][0];
    const refresh = render(<Harness activeSwapMode="swap-aggregator" chainId={1} quoteKey={oldKey}
      pendingSwapRefreshRunKeyRef={pending} swapRefreshHandleRef={handle} />);
    const oldHandle = schedulerMock.register.mock.results[0].value;
    expect(oldHandle.runNow).toHaveBeenCalledOnce();

    // Risk data arrives while the old task still owns the handle. Flush the
    // request timer before React/Preact commits the new quote identity.
    request.rerender(<RequestHarness slippage={100} quoteActions={actions} pending={pending} handle={handle} wake={wake} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    const newKey = vi.mocked(actions.request).mock.calls[1][0];
    expect(newKey).not.toBe(oldKey);
    expect(oldHandle.runNow).toHaveBeenCalledOnce();
    expect(wake).toHaveBeenCalledTimes(2);
    refresh.rerender(<Harness activeSwapMode="swap-aggregator" chainId={1} quoteKey={oldKey} quoteRefreshRequestRevision={1}
      pendingSwapRefreshRunKeyRef={pending} swapRefreshHandleRef={handle} />);
    expect(oldHandle.runNow).toHaveBeenCalledOnce();
    refresh.rerender(<Harness activeSwapMode="swap-aggregator" chainId={1} quoteKey={newKey} quoteRefreshRequestRevision={2}
      pendingSwapRefreshRunKeyRef={pending} swapRefreshHandleRef={handle} />);
    expect(oldHandle.unregister).toHaveBeenCalledOnce();
    expect(schedulerMock.register.mock.results[1].value.runNow).toHaveBeenCalledOnce();
    expect(pending.current).toBe('');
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

  it('prices the seed without an amount and immediately refreshes a new route while rejecting the late old price', async () => {
    const route = (hash:string) => ({ sourceId: 'external:swap-aggregator', requestKey: 'price-test', routeLabel: '', routeTokens: [], raw: { kind: 'swap-aggregator-v1',
      deployment: { chainId: 56, revision: 'test' }, routeHash: hash } }) as SwapRefreshEffectInput['priceQuoteResult'];
    const seed = route('first'), current = route('second'), setPrices = vi.fn();
    vi.spyOn(HandlerTokenPriceClient.prototype, 'subscribePriceChanges').mockReturnValue(() => undefined);
    let finish!:(prices:Record<string, number>) => void;
    const read = vi.spyOn(HandlerTokenPriceClient.prototype, 'getTokenPrices')
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce({ [PRICE_TOKEN.address]: 8 });
    const view = render(<Harness hasPriceWork hasActiveAmount={false} priceQuoteResult={seed} setPrices={setPrices} />);
    const first = schedulerMock.register.mock.calls[0][0] as RefreshTask;
    expect(first.id).toMatch(/^swap-price:/);expect(first.runImmediately).toBe(true);expect(first.enabled?.()).toBe(true);
    const pending = first.run();await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    view.rerender(<Harness hasPriceWork priceQuoteResult={current} setPrices={setPrices} />);
    const second = schedulerMock.register.mock.calls[schedulerMock.register.mock.calls.length - 1][0] as RefreshTask;
    expect(schedulerMock.register.mock.results[0].value.unregister).toHaveBeenCalledOnce();
    await second.run();expect(read.mock.calls[1][3]?.quoteResult).toBe(current);expect(setPrices).toHaveBeenCalledOnce();
    finish({ [PRICE_TOKEN.address]: 2 });await pending;expect(setPrices).toHaveBeenCalledOnce();
    const count = schedulerMock.register.mock.calls.length;
    view.rerender(<Harness hasPriceWork priceQuoteResult={route('second')} setPrices={setPrices} />);
    expect(schedulerMock.register).toHaveBeenCalledTimes(count);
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
