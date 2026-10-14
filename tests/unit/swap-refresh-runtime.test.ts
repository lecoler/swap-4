import '../fixtures/legacy-bsc-profile';
import { mockQuoteActions } from '../fixtures/swap-quote-actions';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPriceCache, setCachedPrices } from '../../src/ecosystems/evm/domains/market/price-cache';
import type { SwapRefreshEffectInput } from '../../src/ecosystems/evm/features/swap/page/swap-refresh-runtime';
import {
  canRefreshSwapQuote,
  runSwapPriceRefreshRuntime,
  runSwapRefreshRuntime,
  shouldShowSwapQuoteRefreshLoading,
} from '../../src/ecosystems/evm/features/swap/page/swap-refresh-runtime';
import { standardSwapModeForChain } from '../../src/ecosystems/evm/features/swap/orchestration/local-selection';

const requestQuoteFromRegistryMock = vi.hoisted(() => vi.fn());
const getTokenPricesMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/quotes/quote-polling', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/quotes/quote-polling')>();
  return { ...actual, requestQuoteFromRegistry: requestQuoteFromRegistryMock };
});

vi.mock('../../src/ecosystems/evm/domains/handler/handler-token-price-client', () => ({
  HandlerTokenPriceClient: class {
    getTokenPrices = getTokenPricesMock;
  },
}));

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
  it('sends Robinhood page refresh through the registered aggregator instead of the direct RouteFi shortcut', async () => {
    const tokenIn = { chainId: 4663, address: '0x0000000000000000000000000000000000000000' as const, decimals: 18, symbol: 'ETH' };
    const tokenOut = { ...tokenIn, address: '0x1111111111111111111111111111111111111111' as const, symbol: 'TEST' };
    const result = { sourceId: 'external:swap-aggregator' as const, requestKey: 'aggregator-page',
      preview: { previewQuoteId: 'aggregator-page', quoteSide: 'EXACT_INPUT' as const, expectedAmountOut: '1' } };
    requestQuoteFromRegistryMock.mockResolvedValueOnce(result);
    const input = {
      activeSwapMode: standardSwapModeForChain(4663), chainId: 4663, tokenIn, tokenOut,
      currentQuoteKey: result.requestKey, hasActiveAmount: true, estimatedQuoteActive: false, quotePollingSubmitting: false,
      status: 'previewLoading', pollingQuoteContext: { chainId: 4663, inputToken: tokenIn, outputToken: tokenOut, quoteSide: 'exactIn' },
      quoteActions: mockQuoteActions(), submitAttemptRef: { current: { phase: 'idle' } },
      latestSwapStatusRef: { current: 'previewLoading' }, latestSwapAsyncContextRef: { current: {
        quoteKey: result.requestKey, tokenInAddress: tokenIn.address, tokenOutAddress: tokenOut.address, account: '',
      } },
      setQuoteBlockingMessage: vi.fn(), clearTransientQuoteError: vi.fn(), setStatus: vi.fn(),
      setInternalModeKind: vi.fn(), setReceiveAmount: vi.fn(), setPayAmount: vi.fn(),
    } as unknown as SwapRefreshEffectInput;
    await runSwapRefreshRuntime(input, { isStopped: () => false, quoteControllerRef: { current: undefined } }, { skipReadiness: true });
    expect(requestQuoteFromRegistryMock).toHaveBeenCalledWith(expect.anything(), input.pollingQuoteContext, expect.anything());
    expect(input.quoteActions.confirm).toHaveBeenCalledWith(result);
  });
  it('ignores late background progress and final results after transaction construction starts', async () => {
    const tokenIn = { chainId: 4663, address: '0x0000000000000000000000000000000000000000' as const, decimals: 18, symbol: 'ETH' };
    const tokenOut = { ...tokenIn, address: '0x1111111111111111111111111111111111111111' as const };
    const result = { sourceId: 'external:swap-aggregator' as const, requestKey: 'pending-batch', preview: { previewQuoteId: 'pending-batch', quoteSide: 'EXACT_INPUT' as const, expectedAmountOut: '1' } };
    const input = {
      activeSwapMode: standardSwapModeForChain(4663), chainId: 4663, tokenIn, tokenOut, currentQuoteKey: result.requestKey,
      hasActiveAmount: true, estimatedQuoteActive: false, quotePollingSubmitting: false, status: 'previewReady',
      pollingQuoteContext: { chainId: 4663, inputToken: tokenIn, outputToken: tokenOut, quoteSide: 'exactIn' },
      quoteActions: mockQuoteActions(), submitAttemptRef: { current: { phase: 'idle' } },
      latestSwapAsyncContextRef: { current: { quoteKey: result.requestKey, tokenInAddress: tokenIn.address, tokenOutAddress: tokenOut.address, account: '' } },
      setReceiveAmount: vi.fn(), setPayAmount: vi.fn(),
    } as unknown as SwapRefreshEffectInput;
    requestQuoteFromRegistryMock.mockImplementationOnce(async (_registry, _context, options) => {
      input.submitAttemptRef.current.phase = 'buildingTransaction';
      options.onProgress?.(result);
      return result;
    });
    await runSwapRefreshRuntime(input, { isStopped: () => false, quoteControllerRef: { current: undefined } }, { skipReadiness: true });
    expect(input.quoteActions.confirm).not.toHaveBeenCalled();expect(input.setReceiveAmount).not.toHaveBeenCalled();
  });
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

  it('keeps periodic refresh silent while the current quote remains executable', () => {
    expect(shouldShowSwapQuoteRefreshLoading({ isPreviewFresh: true, previewKey: 'quote-key' }, 'quote-key'))
      .toBe(false);
    expect(shouldShowSwapQuoteRefreshLoading({ isPreviewFresh: false, previewKey: 'quote-key' }, 'quote-key'))
      .toBe(true);
    expect(shouldShowSwapQuoteRefreshLoading({ isPreviewFresh: true, previewKey: 'older-key' }, 'quote-key'))
      .toBe(true);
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
    const cachedPreview = {
      ...preview,
      previewQuoteId: 'cached-route-preview',
      expectedAmountOut: '2900000000000000000',
    };
    const finalResult = {
      sourceId: 'fourmeme',
      requestKey,
      inputAmount: '10000000000000000',
      outputAmount: preview.expectedAmountOut,
      routeLabel: 'Unified V7',
      routeTokens: [tokenIn.address, tokenOut.address],
      preview,
    };
    requestQuoteFromRegistryMock.mockImplementationOnce((_registry, _context, options) => {
      options.onProgress?.({ ...finalResult, outputAmount: cachedPreview.expectedAmountOut, preview: cachedPreview });
      return Promise.resolve(finalResult);
    });
    const clearTransientQuoteError = vi.fn();
    const setTransientQuoteError = vi.fn();
    const input = {
      quoteActions: mockQuoteActions(),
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

      setInternalModeKind: vi.fn(),

      setStatus: vi.fn(),

      setReceiveAmount: vi.fn(),
      setPayAmount: vi.fn(),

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

    expect(clearTransientQuoteError).toHaveBeenCalledTimes(2);
    expect(setTransientQuoteError).not.toHaveBeenCalled();
    expect(input.quoteActions.refreshing).not.toHaveBeenCalledWith(true);
    expect(input.quoteActions.confirm).toHaveBeenNthCalledWith(1, expect.objectContaining({ preview: cachedPreview }));
    expect(input.quoteActions.confirm).toHaveBeenNthCalledWith(2, expect.objectContaining({ preview }));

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
    expect(input.quoteActions.invalidateExecution).not.toHaveBeenCalled();

    vi.clearAllMocks();
    requestQuoteFromRegistryMock.mockRejectedValueOnce(new Error('RPC request timed out'));

    await runSwapRefreshRuntime({ ...input, isPreviewFresh: false }, {
      isStopped: () => false,
      quoteControllerRef: { current: undefined },
    });

    expect(input.setStatus).toHaveBeenCalledWith('previewLoading');
    expect(input.setTransientQuoteError).toHaveBeenCalledOnce();
    expect(input.quoteActions.invalidateExecution).toHaveBeenCalledOnce();
    expect(input.quoteActions.refreshing).toHaveBeenCalledWith(true);
  });
});

describe('swap Handler price refresh', () => {
  const token = {
    chainId: 56,
    address: '0x3333333333333333333333333333333333333333' as const,
    symbol: 'TAX',
    decimals: 18,
  };

  function buildPriceInput(): SwapRefreshEffectInput {
    return {
      chainId: 56,
      hasActiveAmount: true,
      activePriceTokens: [token],
      tokenPriceKey: 'handler:56:price-key',
      setPriceRefreshKey: vi.fn(),
      setPrices: vi.fn(),
    } as unknown as SwapRefreshEffectInput;
  }

  beforeEach(() => {
    clearPriceCache();
    getTokenPricesMock.mockReset();
  });

  it('preserves the price object on unchanged polls and retains unrelated prices on change', async () => {
    const input = buildPriceInput();
    const key = token.address.toLowerCase();
    const current = { [key]: 1.23, other: 4.56 };
    getTokenPricesMock.mockResolvedValue({ [key]: 1.23 });
    await runSwapPriceRefreshRuntime(input, { isStopped: () => false });
    const updater = vi.mocked(input.setPrices).mock.calls[0][0] as (value: Record<string, number>) => Record<string, number>;
    expect(updater(current)).toBe(current);
    expect(updater({ [key]: 1, other: 4.56 })).toEqual(current);
  });

  it('does not repeat PriceLens requests while the UI price cache is fresh', async () => {
    const input = buildPriceInput();
    setCachedPrices(input.chainId, input.tokenPriceKey, { [token.address.toLowerCase()]: 1.23 });

    await runSwapPriceRefreshRuntime(input, { isStopped: () => false });

    expect(getTokenPricesMock).not.toHaveBeenCalled();
    expect(input.setPriceRefreshKey).not.toHaveBeenCalled();
    expect(input.setPrices).not.toHaveBeenCalled();
  });

  it('loads and caches Handler prices when no fresh UI price cache exists', async () => {
    const input = buildPriceInput();
    const prices = { [token.address.toLowerCase()]: 1.23 };
    getTokenPricesMock.mockResolvedValueOnce(prices);

    await runSwapPriceRefreshRuntime(input, { isStopped: () => false });
    await runSwapPriceRefreshRuntime(input, { isStopped: () => false });

    expect(getTokenPricesMock).toHaveBeenCalledTimes(1);
    expect(input.setPriceRefreshKey).toHaveBeenCalledTimes(1);
    expect(input.setPrices).toHaveBeenCalledTimes(1);
  });

  it('does not change the existing Handler price refresh policy on non-Unified EVM chains', async () => {
    const input = { ...buildPriceInput(), chainId: 1 };
    setCachedPrices(input.chainId, input.tokenPriceKey, { [token.address.toLowerCase()]: 1.23 });
    getTokenPricesMock.mockResolvedValueOnce({ [token.address.toLowerCase()]: 1.24 });

    await runSwapPriceRefreshRuntime(input, { isStopped: () => false });

    expect(getTokenPricesMock).toHaveBeenCalledOnce();
  });

  it('retains fresh independent market prices when a different Unified trade route arrives', async () => {
    const tokenOut = {
      chainId: 56,
      address: '0x4444444444444444444444444444444444444444' as const,
      symbol: 'PAIR',
      decimals: 18,
    };
    const input = {
      ...buildPriceInput(),
      activePriceTokens: [token, tokenOut],
      quoteResult: {
        raw: {
          kind: 'unified-single-plan-v7',
          executionPlan: {
            mainRoute: { routeHash: `0x${'55'.repeat(32)}` },
          },
        },
      },
    } as unknown as SwapRefreshEffectInput;
    setCachedPrices(input.chainId, input.tokenPriceKey, {
      [token.address.toLowerCase()]: 1.23,
      [tokenOut.address.toLowerCase()]: 2.34,
    });
    getTokenPricesMock.mockResolvedValueOnce({
      [token.address.toLowerCase()]: 1.25,
      [tokenOut.address.toLowerCase()]: 2.5,
    });

    await runSwapPriceRefreshRuntime(input, { isStopped: () => false });
    await runSwapPriceRefreshRuntime(input, { isStopped: () => false });

    expect(getTokenPricesMock).not.toHaveBeenCalled();
    expect(input.setPrices).not.toHaveBeenCalled();
  });
});
