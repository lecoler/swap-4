import { describe, expect, it, vi } from 'vitest';
import type { SwapRefreshEffectInput } from '../../src/ecosystems/evm/features/swap/page/swap-refresh-runtime';
import {
  canRefreshSwapQuote,
  runSwapRefreshRuntime,
} from '../../src/ecosystems/evm/features/swap/page/swap-refresh-runtime';

const requestQuoteFromRegistryMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/quotes/quote-polling', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/quotes/quote-polling')>();
  return { ...actual, requestQuoteFromRegistry: requestQuoteFromRegistryMock };
});

type QuoteRefreshInput = Pick<
  SwapRefreshEffectInput,
  | 'currentQuoteKey'
  | 'estimatedQuoteActive'
  | 'hasActiveAmount'
  | 'pollingQuoteContext'
  | 'quotePollingSubmitting'
  | 'status'
>;

function buildInput(overrides: Partial<QuoteRefreshInput> = {}): QuoteRefreshInput {
  return {
    currentQuoteKey: 'quote-key',
    estimatedQuoteActive: false,
    hasActiveAmount: true,
    pollingQuoteContext: {} as QuoteRefreshInput['pollingQuoteContext'],
    quotePollingSubmitting: false,
    status: 'previewReady',
    ...overrides,
  };
}

describe('RouteFi swap quote refresh gate', () => {
  it('keeps refreshing a ready quote after its display freshness expires', () => {
    expect(canRefreshSwapQuote(buildInput())).toBe(true);
  });

  it('requires a stable amount quote context and pauses while submitting', () => {
    expect(canRefreshSwapQuote(buildInput({ currentQuoteKey: '' }))).toBe(false);
    expect(canRefreshSwapQuote(buildInput({ pollingQuoteContext: undefined }))).toBe(false);
    expect(canRefreshSwapQuote(buildInput({ hasActiveAmount: false }))).toBe(false);
    expect(canRefreshSwapQuote(buildInput({ quotePollingSubmitting: true }))).toBe(false);
  });

  it('lets the initial executable quote replace a display estimate', () => {
    expect(canRefreshSwapQuote(buildInput({
      estimatedQuoteActive: true,
      status: 'previewLoading',
    }))).toBe(true);
    expect(canRefreshSwapQuote(buildInput({ estimatedQuoteActive: true }))).toBe(false);
  });

  it('keeps a hard-valid quote executable across transient background refresh failures', async () => {
    const tokenIn = {
      chainId: 56,
      address: '0x0000000000000000000000000000000000000000' as const,
      symbol: 'BNB',
      decimals: 18,
    };
    const tokenOut = {
      chainId: 56,
      address: '0x55d398326f99059ff775485246999027b3197955' as const,
      symbol: 'USDT',
      decimals: 18,
    };
    const requestKey = 'background-quote-key';
    const preview = {
      previewQuoteId: 'background-preview',
      quoteSide: 'EXACT_INPUT' as const,
      expectedAmountOut: '3000000000000000000',
    };
    requestQuoteFromRegistryMock.mockResolvedValueOnce({
      sourceId: 'fourmeme',
      requestKey,
      inputAmount: '10000000000000000',
      outputAmount: preview.expectedAmountOut,
      routeLabel: 'Unified V7',
      routeTokens: [tokenIn.address, tokenOut.address],
      preview,
    });
    const clearTransientQuoteError = vi.fn();
    const setTransientQuoteError = vi.fn();
    const input = {
      activeSwapMode: 'fourmeme',
      activePriceTokens: [],
      approvalMode: 'unlimited',
      allowanceReadinessKey: '',
      allowanceRefreshIntervalMs: 15_000,
      balanceDirtyKey: '',
      baseSlippageBps: 100,
      chainId: 56,
      currentQuoteKey: requestKey,
      estimatedQuoteActive: false,
      hasActiveAmount: true,
      internalModeInitKey: '',
      isPreviewFresh: true,
      pollingQuoteContext: {
        chainId: 56,
        inputToken: tokenIn,
        outputToken: tokenOut,
        payAmount: '0.01',
        receiveAmount: '',
        quoteSide: 'exactIn',
        slippageBps: 100,
        feeMode: 'FROM_INPUT',
        feeConfigVersion: 9,
      },
      previewKey: requestKey,
      quotePollingSubmitting: false,
      quoteRefreshRequestRevision: 0,
      readinessPrecheckKey: '',
      accountAwareOutputResolution: { status: 'ineligible' },
      status: 'previewReady',
      tokenIn,
      tokenOut,
      tokenPriceKey: '',
      balanceDirtyKeyRef: { current: '' },
      latestSwapAsyncContextRef: {
        current: {
          quoteKey: requestKey,
          tokenInAddress: tokenIn.address,
          tokenOutAddress: tokenOut.address,
          account: '',
        },
      },
      latestSwapStatusRef: { current: 'previewReady' },
      latestAccountAwareOutputIdentityRef: { current: '' },
      submitAttemptRef: { current: { sessionId: 0, intent: 'swap', phase: 'idle' } },
      pendingSwapRefreshRunKeyRef: { current: '' },
      readinessPrecheckKeyRef: { current: '' },
      swapRefreshHandleRef: { current: null },
      clearTransientQuoteError,
      setTransientQuoteError,
      setQuoteBlockingMessage: vi.fn(),
      setQuotePollingActive: vi.fn(),
      setPreview: vi.fn(),
      setQuoteResult: vi.fn(),
      setLastInternalQuoteResult: vi.fn(),
      setInternalModeKind: vi.fn(),
      setPreviewKey: vi.fn(),
      setExecutablePreviewKey: vi.fn(),
      setStatus: vi.fn(),
      setEstimatedQuoteActive: vi.fn(),
      setQuoteRate: vi.fn(),
      setReceiveAmount: vi.fn(),
      setPayAmount: vi.fn(),
      setCurrentQuoteKey: vi.fn(),
      setFinalQuote: vi.fn(),
      setPayBalance: vi.fn(),
      setReceiveBalance: vi.fn(),
      setPriceRefreshKey: vi.fn(),
      setPrices: vi.fn(),
      setReadinessPrecheckReadyKey: vi.fn(),
      setAccountAwareOutputState: vi.fn(),
      clearInit: vi.fn(),
      reselect: vi.fn(),
    } as unknown as SwapRefreshEffectInput;

    await runSwapRefreshRuntime(input, {
      isStopped: () => false,
      quoteControllerRef: { current: undefined },
    });

    expect(clearTransientQuoteError).toHaveBeenCalledOnce();
    expect(setTransientQuoteError).not.toHaveBeenCalled();

    vi.clearAllMocks();
    input.latestSwapStatusRef.current = 'previewLoading';
    requestQuoteFromRegistryMock.mockRejectedValueOnce(new Error('RPC request timed out'));

    await runSwapRefreshRuntime(input, {
      isStopped: () => false,
      quoteControllerRef: { current: undefined },
    });

    expect(clearTransientQuoteError).toHaveBeenCalledOnce();
    expect(setTransientQuoteError).not.toHaveBeenCalled();
    expect(input.setStatus).not.toHaveBeenCalled();
    expect(input.setExecutablePreviewKey).not.toHaveBeenCalled();
    expect(input.setFinalQuote).not.toHaveBeenCalled();

    vi.clearAllMocks();
    requestQuoteFromRegistryMock.mockRejectedValueOnce(new Error('RPC request timed out'));

    await runSwapRefreshRuntime({ ...input, isPreviewFresh: false }, {
      isStopped: () => false,
      quoteControllerRef: { current: undefined },
    });

    expect(input.setStatus).toHaveBeenCalledWith('previewLoading');
    expect(input.setTransientQuoteError).toHaveBeenCalledOnce();
    expect(input.setExecutablePreviewKey).toHaveBeenCalledWith('');
    expect(input.setFinalQuote).toHaveBeenCalledWith(undefined);
  });
});
