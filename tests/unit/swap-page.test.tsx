import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'preact/test-utils';
import { clearQuoteCache } from '../../src/features/swap/quote/quote-cache';
import { storeTokenSelection } from '../../src/features/swap/core/token-selection';
import { saveCustomToken } from '../../src/domains/tokens/custom-tokens';
import { isPricePoolKindsReadyForSwap, SwapPage } from '../../src/pages/swap/SwapPage';
import { supportsAtomicBatch } from '../../src/domains/wallet/eip5792';
import { submitApproveTx, submitBatchedFinalQuote, submitSwapTx, waitForSubmittedTxReceipt } from '../../src/domains/wallet/transactions';
import { requestQuoteFromRegistry } from '../../src/domains/quotes/quote-polling';
import { buildRouteFiOnchainFinalQuote } from '../../src/domains/routefi/onchain/final-quote';
import { buildNativeWrapFinalQuote } from '../../src/domains/quotes/native-wrap/native-wrap-final-quote';
import { buildInternalFinalQuote } from '../../src/domains/quotes/internal/internal-trade-plan';
import { readTokenBalance, readTokenBalancesInfoMulticall, readTokenBalancesInfoQueuedMulticall } from '../../src/domains/wallet/balances';
import type { QuoteRequestContext, QuoteResult } from '../../src/domains/quotes/quote-source';
import type { FinalQuote, PreviewQuote, Token } from '../../src/domains/routefi/types';
import type { Eip1193Provider } from '../../src/domains/wallet/wallet-types';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';
import { clearTxNotifications, getTxNotifications } from '../../src/domains/tx/tx-notifications';

const handlerTaxMock = vi.hoisted(() => ({
  simulate: vi.fn(),
  simulateBatch: vi.fn(),
  quoteExpectedOut: vi.fn(),
}));

const handlerPoolTypesMock = vi.hoisted(() => ({
  detect: vi.fn(),
}));

const handlerPricesMock = vi.hoisted(() => vi.fn());

const gasPriceCacheMock = vi.hoisted(() => ({
  getCachedDefaultGasPriceWei: vi.fn(),
  loadDefaultGasPriceWei: vi.fn(),
}));

vi.mock('../../src/domains/wallet/gas-price-cache', () => gasPriceCacheMock);

vi.mock('../../src/domains/wallet/transactions', () => ({
  submitApproveTx: vi.fn(async () => `0x${'1'.repeat(64)}`),
  submitBatchedFinalQuote: vi.fn(async () => ({
    batchId: 'batch_1',
    swapHash: '0x3333333333333333333333333333333333333333333333333333333333333333',
  })),
  submitSwapTx: vi.fn(async () => '0x3333333333333333333333333333333333333333333333333333333333333333'),
  waitForSubmittedTxReceipt: vi.fn(async () => undefined),
}));

vi.mock('../../src/domains/wallet/eip5792', () => ({
  supportsAtomicBatch: vi.fn(async () => false),
}));

vi.mock('../../src/domains/quotes/quote-polling', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/domains/quotes/quote-polling')>();
  return {
    ...actual,
    requestQuoteFromRegistry: vi.fn(),
  };
});

vi.mock('../../src/domains/routefi/onchain/final-quote', () => ({
  buildRouteFiOnchainFinalQuote: vi.fn(),
}));

vi.mock('../../src/domains/quotes/native-wrap/native-wrap-final-quote', () => ({
  buildNativeWrapFinalQuote: vi.fn(),
}));

vi.mock('../../src/domains/quotes/internal/internal-trade-plan', () => ({
  buildInternalFinalQuote: vi.fn(),
}));

vi.mock('../../src/domains/wallet/balances', () => ({
  readTokenBalance: vi.fn(async () => '10'),
  readTokenBalancesInfoQueuedMulticall: vi.fn(async (_owner, tokens) =>
    Object.fromEntries(
      tokens.map((token: Token) => [`${token.chainId}:${token.address.toLowerCase()}`, { raw: 10n, formatted: '10' }]),
    ),
  ),
  readTokenBalancesInfoMulticall: vi.fn(async (_owner, tokens) =>
    Object.fromEntries(
      tokens.map((token: Token) => [`${token.chainId}:${token.address.toLowerCase()}`, { raw: 10n, formatted: '10' }]),
    ),
  ),
}));

vi.mock('../../src/domains/handler/handler-tax', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/domains/handler/handler-tax')>();
  return {
    ...actual,
    simulateHandlerTokenTax: handlerTaxMock.simulate,
    simulateHandlerTokenTaxes: handlerTaxMock.simulateBatch,
    quoteHandlerTaxBuyExpectedOut: handlerTaxMock.quoteExpectedOut,
  };
});

vi.mock('../../src/domains/handler/handler-pool-types', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/domains/handler/handler-pool-types')>();
  return {
    ...actual,
    detectHandlerPoolTypes: handlerPoolTypesMock.detect,
  };
});

vi.mock('../../src/domains/handler/handler-token-price-client', () => ({
  HandlerTokenPriceClient: class {
    getTokenPrices = handlerPricesMock;
  },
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

const wbnb: Token = {
  chainId: 56,
  address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  symbol: 'WBNB',
  name: 'Wrapped BNB',
  decimals: 18,
};

const usdc: Token = {
  chainId: 56,
  address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 18,
};

const taxedToken: Token = {
  chainId: 56,
  address: '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d',
  symbol: 'TAX',
  name: 'Tax Token',
  decimals: 18,
};

const wallet = {
  walletId: 'metamask' as const,
  account: '0x1111111111111111111111111111111111111111' as const,
  chainId: 56,
  provider: {
    request: async <T = unknown>() => '0x1' as T,
  },
};

const defaultFinalQuote: FinalQuote = {
  finalQuoteId: 'fq_onchain_1',
  needApprove: false,
  swapTx: {
    to: '0x2222222222222222222222222222222222222222',
    data: '0x1234',
    value: '1000000000000000000',
  },
};

function decimalToMockUnits(value: string, decimals: number): string {
  const [whole = '0', fraction = ''] = value.split('.');
  const paddedFraction = `${fraction}${'0'.repeat(decimals)}`.slice(0, decimals);
  return `${BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(paddedFraction || '0')}`;
}

function mockPreviewFromContext(context: QuoteRequestContext, requestKey = 'quote-key'): PreviewQuote {
  if (context.quoteSide === 'exactOut') {
    const requestedAmountOut = decimalToMockUnits(context.receiveAmount, context.outputToken.decimals);
    return {
      previewQuoteId: `onchain-${requestKey}`,
      quoteSide: 'EXACT_OUTPUT',
      maxAmountIn: '1000000000000000000',
      requestedAmountOut,
      rawExpectedAmountOut: requestedAmountOut,
      route: {
        label: 'RouteFi Onchain',
        path: [context.inputToken.address, context.outputToken.address],
        protocols: ['RouteFi Onchain'],
      },
      source: 'routefi-onchain',
    };
  }

  const amountIn = BigInt(decimalToMockUnits(context.payAmount, context.inputToken.decimals));
  const expectedAmountOut = (amountIn * 300n).toString();
  return {
    previewQuoteId: `onchain-${requestKey}`,
    quoteSide: 'EXACT_INPUT',
    expectedAmountOut,
    amountOutMin: expectedAmountOut,
    requiredAmountIn: amountIn.toString(),
    rawExpectedAmountOut: expectedAmountOut,
    route: {
      label: 'RouteFi Onchain',
      path: [context.inputToken.address, context.outputToken.address],
      protocols: ['RouteFi Onchain'],
    },
    source: 'routefi-onchain',
  };
}

function mockQuoteResult(context: QuoteRequestContext, requestKey = 'quote-key'): QuoteResult {
  const preview = mockPreviewFromContext(context, requestKey);
  return {
    sourceId: 'routefi',
    requestKey,
    inputAmount: preview.requiredAmountIn ?? preview.maxAmountIn,
    outputAmount: preview.expectedAmountOut ?? preview.requestedAmountOut,
    routeLabel: 'RouteFi Onchain',
    routeTokens: [context.inputToken.address, context.outputToken.address],
    preview,
    previewRequest: {
      chainId: context.chainId,
      tokenIn: context.inputToken.address,
      tokenOut: context.outputToken.address,
      quoteSide: preview.quoteSide,
      slippageBps: context.slippageBps,
      feeMode: context.feeMode,
      feeConfigVersion: context.feeConfigVersion,
      amountIn: preview.quoteSide === 'EXACT_INPUT' ? preview.requiredAmountIn : undefined,
      amountOut: preview.quoteSide === 'EXACT_OUTPUT' ? preview.requestedAmountOut : undefined,
    },
    raw: { kind: 'routefi-onchain-test' },
  };
}

function mockNativeWrapQuoteResult(context: QuoteRequestContext, requestKey = 'native-wrap-key'): QuoteResult {
  const amount = decimalToMockUnits(context.payAmount || context.receiveAmount, 18);
  return {
    sourceId: 'native-wrap',
    requestKey,
    inputAmount: amount,
    outputAmount: amount,
    routeLabel: 'Wrap BNB',
    routeTokens: [context.inputToken.address, context.outputToken.address],
    minReceiveAmount: context.quoteSide === 'exactIn' ? amount : undefined,
    maxPayAmount: context.quoteSide === 'exactOut' ? amount : undefined,
    previewRequest: {
      chainId: context.chainId,
      tokenIn: context.inputToken.address,
      tokenOut: context.outputToken.address,
      quoteSide: context.quoteSide === 'exactIn' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
      slippageBps: context.slippageBps,
      feeMode: context.feeMode,
      feeConfigVersion: context.feeConfigVersion,
      amountIn: context.quoteSide === 'exactIn' ? amount : undefined,
      amountOut: context.quoteSide === 'exactOut' ? amount : undefined,
    },
    preview: {
      previewQuoteId: `native-wrap-${requestKey}`,
      quoteSide: context.quoteSide === 'exactIn' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
      expectedAmountOut: context.quoteSide === 'exactIn' ? amount : undefined,
      amountOutMin: context.quoteSide === 'exactIn' ? amount : undefined,
      requiredAmountIn: context.quoteSide === 'exactIn' ? amount : undefined,
      maxAmountIn: context.quoteSide === 'exactOut' ? amount : undefined,
      requestedAmountOut: context.quoteSide === 'exactOut' ? amount : undefined,
      rawExpectedAmountOut: amount,
      route: { label: 'BNB -> WBNB', path: [context.inputToken.address, context.outputToken.address] },
      source: 'native-wrap',
    },
    raw: { direction: 'wrap', wrappedAddress: wbnb.address },
  };
}

function mockRouteFiFinalQuote(finalQuote: FinalQuote = defaultFinalQuote): void {
  vi.mocked(buildRouteFiOnchainFinalQuote).mockResolvedValue(finalQuote);
}

function mockNativeWrapFinalQuote(finalQuote: FinalQuote = defaultFinalQuote): void {
  vi.mocked(buildNativeWrapFinalQuote).mockResolvedValue(finalQuote);
}

function mockInternalFinalQuote(finalQuote: FinalQuote = defaultFinalQuote): void {
  vi.mocked(buildInternalFinalQuote).mockResolvedValue(finalQuote);
}

function createFetchMock(_tokenList = [bnb, usdt], _finalQuote?: Record<string, unknown>) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/token_security/')) {
      return new Response(
        JSON.stringify({
          result: {
            [usdt.address]: {
              is_honeypot: '1',
              buy_tax: '1%',
              sell_tax: '2%',
            },
          },
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ result: {}, data: { attributes: { token_prices: {} } } }), {
      status: 200,
    });
  });
}

function previewCalls() {
  return vi.mocked(requestQuoteFromRegistry).mock.calls;
}

function hasDeprecatedRouteFiApiCall(fetcher: ReturnType<typeof createFetchMock>) {
  return fetcher.mock.calls.some(([input]) => String(input).includes('/v1/'));
}

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function drainIdleCallbacks(idleCallbacks: IdleRequestCallback[]) {
  let idleIndex = 0;
  while (idleIndex < idleCallbacks.length) {
    const callbacks = idleCallbacks.slice(idleIndex);
    idleIndex = idleCallbacks.length;
    await act(async () => {
      for (const callback of callbacks) {
        callback({ didTimeout: false, timeRemaining: () => 50 });
      }
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flushEffects();
  }
}

async function advanceSwapRefreshTick() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_500);
  });
  await flushEffects();
}

describe('SwapPage quote timing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    clearTxNotifications();
    clearQuoteCache();
    vi.mocked(supportsAtomicBatch).mockClear();
    vi.mocked(supportsAtomicBatch).mockResolvedValue(false);
    vi.mocked(submitApproveTx).mockClear();
    vi.mocked(submitBatchedFinalQuote).mockClear();
    vi.mocked(submitSwapTx).mockClear();
    vi.mocked(waitForSubmittedTxReceipt).mockClear();
    vi.mocked(waitForSubmittedTxReceipt).mockResolvedValue({ status: 'success' });
    vi.mocked(readTokenBalance).mockReset();
    vi.mocked(readTokenBalance).mockResolvedValue('10');
    vi.mocked(readTokenBalancesInfoQueuedMulticall).mockReset();
    vi.mocked(readTokenBalancesInfoQueuedMulticall).mockImplementation(async (_owner, balanceTokens) =>
      Object.fromEntries(
        balanceTokens.map((token) => [`${token.chainId}:${token.address.toLowerCase()}`, { raw: 10n, formatted: '10' }]),
      ),
    );
    vi.mocked(readTokenBalancesInfoMulticall).mockReset();
    vi.mocked(readTokenBalancesInfoMulticall).mockImplementation(async (_owner, balanceTokens) =>
      Object.fromEntries(
        balanceTokens.map((token) => [`${token.chainId}:${token.address.toLowerCase()}`, { raw: 10n, formatted: '10' }]),
      ),
    );
    gasPriceCacheMock.getCachedDefaultGasPriceWei.mockReset();
    gasPriceCacheMock.getCachedDefaultGasPriceWei.mockReturnValue(undefined);
    gasPriceCacheMock.loadDefaultGasPriceWei.mockReset();
    gasPriceCacheMock.loadDefaultGasPriceWei.mockResolvedValue('100000000');
    vi.mocked(requestQuoteFromRegistry).mockReset();
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) =>
      mockQuoteResult(context, options.requestKey),
    );
    vi.mocked(buildRouteFiOnchainFinalQuote).mockReset();
    mockRouteFiFinalQuote();
    vi.mocked(buildNativeWrapFinalQuote).mockReset();
    mockNativeWrapFinalQuote();
    vi.mocked(buildInternalFinalQuote).mockReset();
    mockInternalFinalQuote();
    handlerTaxMock.simulate.mockReset();
    handlerTaxMock.simulate.mockResolvedValue({
      status: 'success',
      buyTaxBps: 500,
      sellTaxBps: 500,
      transferTaxBps: 0,
      failedStage: 0,
      statusBits: 7,
    });
    handlerTaxMock.simulateBatch.mockReset();
    handlerTaxMock.simulateBatch.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: {
        status: 'success',
        buyTaxBps: 500,
        sellTaxBps: 500,
        transferTaxBps: 0,
        failedStage: 0,
        statusBits: 7,
      },
    });
    handlerTaxMock.quoteExpectedOut.mockReset();
    handlerTaxMock.quoteExpectedOut.mockResolvedValue(1000n);
    handlerPoolTypesMock.detect.mockReset();
    handlerPoolTypesMock.detect.mockResolvedValue({});
    handlerPricesMock.mockReset();
    handlerPricesMock.mockResolvedValue({});
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  });

  afterEach(() => {
    globalRefreshScheduler.clearTasks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('waits about 200ms before requesting a preview quote', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await flushEffects();

    expect(screen.getByRole('button', { name: '请先连接钱包' }).textContent).toBe('请先连接钱包');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(199);
    });
    expect(previewCalls()).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await flushEffects();

    expect(previewCalls()).toHaveLength(1);
    expect(hasDeprecatedRouteFiApiCall(fetcher)).toBe(false);
    await waitFor(() => expect(screen.getByRole('button', { name: '请先连接钱包' })).toBeTruthy());
  });

  it('blocks the main swap button with the quote error without duplicating the error banner', async () => {
    vi.mocked(requestQuoteFromRegistry).mockRejectedValue(new Error('NO_ROUTE'));
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    const button = screen.getByRole('button', { name: '暂无可用流动性。' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector('.error')).toBeNull();

    fireEvent.click(button);
    await flushEffects();
    expect(buildRouteFiOnchainFinalQuote).not.toHaveBeenCalled();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('disables the main swap button while waiting for the first quote preview', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await flushEffects();

    const button = screen.getByRole('button', { name: '正在寻找最优交易路径' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(previewCalls()).toHaveLength(0);

    fireEvent.click(button);
    await flushEffects();
    expect(buildRouteFiOnchainFinalQuote).not.toHaveBeenCalled();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('clears the quote blocking button message after editing the amount', async () => {
    vi.mocked(requestQuoteFromRegistry).mockRejectedValue(new Error('NO_ROUTE'));
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    expect(screen.getByRole('button', { name: '暂无可用流动性。' })).toBeTruthy();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    expect(screen.queryByRole('button', { name: '暂无可用流动性。' })).toBeNull();
    expect(document.querySelector('.error')).toBeNull();
  });

  it('keeps submit errors in the error banner instead of the disabled quote button', async () => {
    vi.mocked(submitSwapTx).mockRejectedValueOnce(new Error('submit failed'));
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('submit failed'));
    expect(screen.queryByRole('button', { name: 'submit failed' })).toBeNull();
  });

  it('initializes tokens without requesting the deprecated RouteFi token list', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    expect(hasDeprecatedRouteFiApiCall(fetcher)).toBe(false);
    expect(screen.getByText('BNB')).toBeTruthy();
    expect(screen.getByText('USDT')).toBeTruthy();
  });

  it('shows quote details only after the user enters an amount', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    expect(screen.queryByText('价格')).toBeNull();
    expect(screen.queryByText('滑点')).toBeNull();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await flushEffects();

    expect(screen.getByText('价格')).toBeTruthy();
    expect(screen.getByText('滑点')).toBeTruthy();
  });

  it('shows Handler tax simulation in quote details without blocking the swap flow', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);
    const { container } = render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await drainIdleCallbacks(idleCallbacks);

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    await flushEffects();

    await waitFor(() => expect(container.textContent).toContain('税费检测（参考）'));
    expect(container.textContent).toContain('买入6%');
    expect(container.textContent).toContain('卖出6%');
    expect(container.textContent).toContain('转账0%');
    expect(handlerTaxMock.simulateBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        chainId: 56,
        targetTokens: [expect.objectContaining({ address: taxedToken.address })],
      }),
    );
    expect(screen.getByRole('button', { name: '交易' })).toBeTruthy();
  });

  it('does not quote invalid amounts', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(previewCalls()).toHaveLength(0);
  });

  it('limits the displayed input amount to 9 decimal places for high precision tokens', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0.123456789987654321' } });

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('0.123456789');
  });

  it('uses exact-output mode when the receive amount is edited', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('接收'), { target: { value: '300' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    const request = previewCalls()[0][1];
    expect(request.quoteSide).toBe('exactOut');
    expect(request.receiveAmount).toBe('300');
    expect(request.payAmount).toBe('');
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('0.992');
  });

  it('raises RouteFi exact-input receive estimates by 0.8% for display only', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('302.4');
    expect(previewCalls()[0][1].payAmount).toBe('1');
  });

  it('uses custom slippage above 10% when requesting a preview quote', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const customSlippage = (await screen.findByLabelText('自定义滑点')) as HTMLInputElement;
    fireEvent.focus(customSlippage);
    fireEvent.input(customSlippage, { target: { value: '12.5' } });

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    const request = previewCalls()[0][1];
    expect(request.slippageBps).toBe(1250);
  });

  it('restores the last custom slippage after reopening the swap page', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    const first = render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const firstCustomSlippage = await screen.findByLabelText('自定义滑点');
    fireEvent.focus(firstCustomSlippage);
    fireEvent.input(firstCustomSlippage, { target: { value: '12.5' } });
    first.unmount();

    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    fireEvent.click(screen.getByRole('button', { name: '设置' }));

    expect(((await screen.findByLabelText('自定义滑点')) as HTMLInputElement).value).toBe('12.5');
  });

  it('shows queried default gas speed and restores selected gas speed', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_gasPrice') return '0x5f5e100';
      return '0x1';
    });
    const gasWallet = {
      ...wallet,
      provider: {
        request: request as Eip1193Provider['request'],
      },
    };
    const first = render(<SwapPage chainId={56} wallet={gasWallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect(await screen.findByRole('button', { name: '默认 (0.1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '快速 (6)' }));
    expect(window.localStorage.getItem('w.gasSpeed.v1:56')).toBe('fast');
    first.unmount();

    render(<SwapPage chainId={56} wallet={gasWallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    fireEvent.click(screen.getByRole('button', { name: '设置' }));

    expect((await screen.findByRole('button', { name: '快速 (6)' })).className).toContain('active');
  });

  it('keeps malformed amounts and asks for a valid amount', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0.0.1212' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    await flushEffects();

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('0.0.1212');
    expect(screen.getByRole('button', { name: '请输入有效金额' })).toBeTruthy();
    expect(previewCalls()).toHaveLength(0);
  });

  it('formats quote detail slippage and opens settings from the detail edit button', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(await screen.findByRole('button', { name: '5%' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await flushEffects();

    expect(screen.getByText('5%')).toBeTruthy();
    expect(screen.queryByText('5.00%')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '编辑滑点上限' }));

    expect(await screen.findByRole('dialog', { name: '设置' })).toBeTruthy();
  });

  it('estimates the opposite amount while a fresh quote is pending', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('302.4');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('604.8');
    expect(screen.getByRole('button', { name: '请先连接钱包' })).toBeTruthy();
  });

  it('keeps the swap button available when local estimate is non-zero while refreshing the quote', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('302.4');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    const button = screen.getByRole('button', { name: '交易' });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('604.8');
    expect(previewCalls()).toHaveLength(1);
  });

  it('clears local estimates and shows route loading after selecting another token', async () => {
    const fetcher = createFetchMock([bnb, usdt, usdc]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('302.4');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('604.8');

    fireEvent.click(screen.getByRole('button', { name: /USDT/ }));
    expect(await screen.findByRole('dialog', { name: '选择接收代币' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /USDC/ })[0]);
    await flushEffects();

    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '请先连接钱包' })).toBeTruthy();
  });

  it('swaps token selection when the receive side selects the pay token', async () => {
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: /USDT/ }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /BNB/ })[0]);
    await flushEffects();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '选择接收代币' })).toBeNull());

    const tokenButtons = document.querySelectorAll('.amount-box .token-button');
    expect(tokenButtons[0].getAttribute('aria-label')).toBe('USDT');
    expect(tokenButtons[1].getAttribute('aria-label')).toBe('BNB');
  });

  it('does not overwrite a manual token choice after the token list settles', async () => {
    const fetcher = createFetchMock([bnb, usdt, usdc]);
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: /USDT/ }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /BNB/ })[0]);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '选择接收代币' })).toBeNull());

    await flushEffects();

    const tokenButtons = document.querySelectorAll('.amount-box .token-button');
    expect(tokenButtons[0].getAttribute('aria-label')).toBe('USDT');
    expect(tokenButtons[1].getAttribute('aria-label')).toBe('BNB');
  });

  it('prefetches a seed quote after browser idle and uses it for instant local estimates', async () => {
    const fetcher = createFetchMock();
    let idleCallback: IdleRequestCallback | undefined;
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallback = callback;
      return 1;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), { timeout: 1500 });
    expect(previewCalls()).toHaveLength(0);

    await act(async () => {
      idleCallback?.({ didTimeout: false, timeRemaining: () => 50 });
    });
    await flushEffects();

    const seedRequest = previewCalls()[0][1];
    expect(seedRequest.payAmount).toBe('0.1');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('604.8');
  });

  it('does not poll Handler prices before the user enters an amount', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3600);
    });
    await flushEffects();

    expect(handlerPricesMock).not.toHaveBeenCalled();
  });

  it('does not emit swap-refresh ticks while only tokens are selected', async () => {
    localStorage.setItem('w.debugScopes', 'swap-refresh');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={undefined} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    debug.mockClear();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3600);
    });
    await flushEffects();

    expect(debug).not.toHaveBeenCalledWith(
      '[w-debug:swap-refresh]',
      'tick:end',
      expect.anything(),
    );
    debug.mockRestore();
  });

  it('refreshes Handler prices in the first swap-refresh run after amount debounce', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(199);
    });
    await flushEffects();

    expect(handlerPricesMock).not.toHaveBeenCalled();
    expect(previewCalls()).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await flushEffects();

    expect(handlerPricesMock).toHaveBeenCalledOnce();
    expect(previewCalls()).toHaveLength(1);
  });

  it('logs the first swap-refresh tick after amount debounce in development', async () => {
    localStorage.setItem('w.debugScopes', 'swap-refresh');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    debug.mockClear();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:swap-refresh]',
      'tick:start',
      expect.objectContaining({
        chainId: 56,
        hasActiveAmount: true,
      }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:swap-refresh]',
      'tick:end',
      expect.objectContaining({
        chainId: 56,
        results: expect.arrayContaining(['fulfilled']),
      }),
    );
  });

  it('does not rerun Handler tax when the same quote key refreshes', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await drainIdleCallbacks(idleCallbacks);

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    await flushEffects();

    expect(handlerTaxMock.simulateBatch).toHaveBeenCalledOnce();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    await flushEffects();

    expect(handlerTaxMock.simulateBatch).toHaveBeenCalledOnce();
  });

  it('prewarms Handler pool type only for non-common selected tokens after browser idle', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await waitFor(() => expect(requestIdleCallback).toHaveBeenCalled());

    await drainIdleCallbacks(idleCallbacks);

    expect(handlerPoolTypesMock.detect).toHaveBeenCalledWith({
      chainId: 56,
      tokens: [taxedToken.address],
    });
  });

  it('passes prewarmed tax expected out into Handler tax simulation', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    expect(requestIdleCallback).toHaveBeenCalled();

    await drainIdleCallbacks(idleCallbacks);

    expect(handlerTaxMock.quoteExpectedOut).toHaveBeenCalledWith(56, expect.objectContaining({ address: taxedToken.address }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    await flushEffects();

    expect(handlerTaxMock.simulateBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        buyExpectedOutByToken: {
          [taxedToken.address.toLowerCase()]: 1000n,
        },
      }),
    );
  });

  it('enables Handler price refresh only after selected pool kinds or confirmed source are available', () => {
    expect(isPricePoolKindsReadyForSwap({
      selectionPoolTypeKey: '',
      selectionPoolKindReadyKey: '',
      hasDisplayQuoteResult: false,
    })).toBe(true);
    expect(isPricePoolKindsReadyForSwap({
      selectionPoolTypeKey: '56:0xnoncommon',
      selectionPoolKindReadyKey: '',
      hasDisplayQuoteResult: false,
    })).toBe(false);
    expect(isPricePoolKindsReadyForSwap({
      selectionPoolTypeKey: '56:0xnoncommon',
      selectionPoolKindReadyKey: '56:0xnoncommon',
      hasDisplayQuoteResult: false,
    })).toBe(true);
    expect(isPricePoolKindsReadyForSwap({
      selectionPoolTypeKey: '56:0xnoncommon',
      selectionPoolKindReadyKey: '',
      hasDisplayQuoteResult: true,
    })).toBe(true);
  });

  it('records a submitted trade without confirming critical risk', async () => {
    const fetcher = createFetchMock();
    const onTradeRecorded = vi.fn();
    const confirm = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('confirm', confirm);
    render(
      <SwapPage
        chainId={56}
        wallet={wallet}
        onWalletChange={() => undefined}
        connectWallet={vi.fn()}
        onTradeRecorded={onTradeRecorded}
      />,
    );
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();

    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        chainId: 56,
        inputToken: expect.objectContaining({ symbol: 'BNB' }),
        account: wallet.account,
        executionMode: 'fixed-route',
      }),
    ));
    expect(hasDeprecatedRouteFiApiCall(fetcher)).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(onTradeRecorded).toHaveBeenCalledWith(
        expect.objectContaining({
          chainId: 56,
          wallet: wallet.account,
          tokenInSymbol: 'BNB',
          tokenOutSymbol: 'USDT',
          txHash: '0x3333333333333333333333333333333333333333333333333333333333333333',
          status: 'submitted',
        }),
      ),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flushEffects();
    await waitFor(() => expect(getTxNotifications()[0]).toMatchObject({
      title: '兑换交易',
      txHash: '0x3333333333333333333333333333333333333333333333333333333333333333',
      status: 'success',
    }));
  });

  it('passes fast swap mode to RouteFi final quote after enabling it in settings', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const fastSwapSwitch = await screen.findByRole('switch', { name: '极速模式' });
    fireEvent.click(fastSwapSwitch);
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();

    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        executionMode: 'fast-swap',
      }),
    ));
  });

  it('rebuilds the proactive RouteFi final quote after fast swap mode changes', async () => {
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_approval_1',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockRouteFiFinalQuote(approvalFinalQuote);
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await advanceSwapRefreshTick();
    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledOnce());
    expect(buildRouteFiOnchainFinalQuote).toHaveBeenLastCalledWith(expect.objectContaining({ executionMode: 'fixed-route' }));
    expect(screen.getByText('授权 BNB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(await screen.findByRole('switch', { name: '极速模式' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    await advanceSwapRefreshTick();
    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledTimes(2));
    expect(buildRouteFiOnchainFinalQuote).toHaveBeenLastCalledWith(expect.objectContaining({ executionMode: 'fast-swap' }));
    expect(submitApproveTx).not.toHaveBeenCalled();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('refreshes balances and clears inputs after a submitted swap transaction', async () => {
    let resolveReceipt: (() => void) | undefined;
    vi.mocked(waitForSubmittedTxReceipt).mockImplementation(
      () => new Promise<{ status: 'success' }>((resolve) => {
        resolveReceipt = () => resolve({ status: 'success' });
      }),
    );
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flushEffects();
    await advanceSwapRefreshTick();
    expect(readTokenBalancesInfoQueuedMulticall).toHaveBeenCalled();
    const initialBalanceCallCount = vi.mocked(readTokenBalancesInfoQueuedMulticall).mock.calls.length;

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flushEffects();

    expect(submitSwapTx).toHaveBeenCalledOnce();
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flushEffects();
    expect(vi.mocked(readTokenBalancesInfoQueuedMulticall).mock.calls.length).toBeGreaterThanOrEqual(initialBalanceCallCount + 1);
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('');
    expect(waitForSubmittedTxReceipt).toHaveBeenCalledWith(
      wallet,
      '0x3333333333333333333333333333333333333333333333333333333333333333',
    );

    resolveReceipt?.();
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flushEffects();
    expect(vi.mocked(readTokenBalancesInfoQueuedMulticall).mock.calls.length).toBeGreaterThanOrEqual(initialBalanceCallCount + 2);
  });

  it('does not repeat balance dirty reads on swap refresh ticks for the same selection', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flushEffects();

    expect(readTokenBalancesInfoQueuedMulticall).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    await flushEffects();

    expect(readTokenBalancesInfoQueuedMulticall).toHaveBeenCalledOnce();
    const initialBalanceCallCount = vi.mocked(readTokenBalancesInfoQueuedMulticall).mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_400);
    });
    await flushEffects();

    expect(vi.mocked(readTokenBalancesInfoQueuedMulticall).mock.calls.length).toBe(initialBalanceCallCount);
  });

  it('submits native wrapper quotes without building a RouteFi final quote', async () => {
    const nativeFinalQuote: FinalQuote = {
      finalQuoteId: 'native-wrap-1',
      needApprove: false,
      swapTx: {
        to: wbnb.address,
        data: '0xd0e30db0',
        value: '1000000000000000000',
      },
    };
    mockNativeWrapFinalQuote(nativeFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) =>
      mockNativeWrapQuoteResult(context, options.requestKey),
    );
    const fetcher = createFetchMock([bnb, wbnb, usdt]);
    const onTradeRecorded = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    storeTokenSelection(56, bnb, wbnb);

    render(
      <SwapPage
        chainId={56}
        wallet={wallet}
        onWalletChange={() => undefined}
        connectWallet={vi.fn()}
        onTradeRecorded={onTradeRecorded}
      />,
    );
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    await flushEffects();

    await waitFor(() => expect(buildNativeWrapFinalQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        chainId: 56,
        inputToken: expect.objectContaining({ symbol: 'BNB' }),
        outputToken: expect.objectContaining({ symbol: 'WBNB' }),
        inputAmount: '1000000000000000000',
        account: wallet.account,
      }),
    ));
    expect(buildRouteFiOnchainFinalQuote).not.toHaveBeenCalled();
    await waitFor(() => expect(submitSwapTx).toHaveBeenCalledWith(wallet, nativeFinalQuote, expect.anything()));
    expect(getTxNotifications()[0]).toMatchObject({ title: '包装交易', status: 'submitted' });
    expect(onTradeRecorded).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'wrap',
        title: '包装交易',
        routeLabel: '包装',
        tokenInSymbol: 'BNB',
        tokenOutSymbol: 'WBNB',
      }),
    );
    expect(hasDeprecatedRouteFiApiCall(fetcher)).toBe(false);
  });

  it('uses EIP-5792 batch submission when wallet supports atomic batch', async () => {
    vi.mocked(supportsAtomicBatch).mockResolvedValue(true);
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_1',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockRouteFiFinalQuote(approvalFinalQuote);
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const gasSavingSwitch = await screen.findByRole('switch', { name: '节省 Gas' });
    await waitFor(() => expect((gasSavingSwitch as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(gasSavingSwitch);
    fireEvent.click(await screen.findByRole('button', { name: '快速 (6)' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();

    await waitFor(() => expect(submitBatchedFinalQuote).toHaveBeenCalledOnce());
    expect(submitBatchedFinalQuote).toHaveBeenCalledWith(
      wallet,
      expect.anything(),
      { gasOverrides: { gasPrice: '6000000000' } },
    );
    expect(submitApproveTx).not.toHaveBeenCalled();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('splits approve and swap when gas saving setting is off even if wallet supports atomic batch', async () => {
    vi.mocked(supportsAtomicBatch).mockResolvedValue(true);
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_1',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockRouteFiFinalQuote(approvalFinalQuote);
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    await advanceSwapRefreshTick();
    await waitFor(() => expect(screen.getByText('授权 BNB')).toBeTruthy());
    expect(submitBatchedFinalQuote).not.toHaveBeenCalled();
  });

  it('shows the approve button proactively when gas saving is off and approval is required', async () => {
    vi.mocked(supportsAtomicBatch).mockResolvedValue(true);
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_1',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockRouteFiFinalQuote(approvalFinalQuote);
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    await advanceSwapRefreshTick();
    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledOnce());
    expect(screen.getByText('授权 BNB')).toBeTruthy();
    expect(submitBatchedFinalQuote).not.toHaveBeenCalled();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('does not repeat the proactive allowance precheck on swap refresh ticks for the same quote key', async () => {
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    await advanceSwapRefreshTick();
    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalled());
    expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledOnce();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_400);
    });
    await flushEffects();

    expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledOnce();
  });

  it('rebuilds the final quote on submit after a no-approval proactive precheck', async () => {
    const stalePrecheckFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_stale_precheck',
      needApprove: false,
      swapTx: {
        to: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        data: '0xaaaa',
      },
    };
    const freshSubmitFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_fresh_submit',
      needApprove: false,
      swapTx: {
        to: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        data: '0xbbbb',
      },
    };
    vi.mocked(buildRouteFiOnchainFinalQuote)
      .mockResolvedValueOnce(stalePrecheckFinalQuote)
      .mockResolvedValueOnce(freshSubmitFinalQuote);
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    await advanceSwapRefreshTick();
    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();

    await waitFor(() => expect(submitSwapTx).toHaveBeenCalledWith(
      expect.objectContaining({ account: wallet.account }),
      freshSubmitFinalQuote,
      expect.any(Object),
    ));
    expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledTimes(2);
  });

  it('shows the approve button proactively for internal quotes when gas saving is off', async () => {
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_approval',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockInternalFinalQuote(approvalFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'fourmeme',
      routeLabel: 'FourMeme',
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    const fetcher = createFetchMock([bnb, usdt, taxedToken]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flushEffects();

    expect(buildInternalFinalQuote).toHaveBeenCalled();
    expect(screen.getByText('授权 TAX')).toBeTruthy();
    expect(buildRouteFiOnchainFinalQuote).not.toHaveBeenCalled();
  });

  it('splits approve and swap when EIP-5792 atomic batch is unsupported', async () => {
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_1',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    const approvedFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_1_after_approve',
      needApprove: false,
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    vi.mocked(buildRouteFiOnchainFinalQuote)
      .mockResolvedValueOnce(approvalFinalQuote)
      .mockResolvedValueOnce(approvedFinalQuote);
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(await screen.findByRole('button', { name: '快速 (6)' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    await advanceSwapRefreshTick();
    await waitFor(() => expect(screen.getByText('授权 BNB')).toBeTruthy());
    expect(submitApproveTx).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('授权 BNB'));
    await flushEffects();

    await waitFor(() => expect(screen.getByText('确认交易')).toBeTruthy());
    expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledTimes(2);
    expect(submitApproveTx).toHaveBeenCalledWith(
      wallet,
      expect.anything(),
      undefined,
      { gasOverrides: { gasPrice: '6000000000' } },
    );

    fireEvent.click(screen.getByText('确认交易'));
    await flushEffects();

    await waitFor(() =>
      expect(submitSwapTx).toHaveBeenCalledWith(
        wallet,
        approvedFinalQuote,
        { gasOverrides: { gasPrice: '6000000000' } },
      ),
    );
  });

  it('does not turn a stale approve result into a ready swap after the quote context changes', async () => {
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_stale_approve',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockRouteFiFinalQuote(approvalFinalQuote);
    let resolveApprove: ((hash: `0x${string}`) => void) | undefined;
    vi.mocked(submitApproveTx).mockImplementation(
      () => new Promise<`0x${string}`>((resolve) => {
        resolveApprove = resolve;
      }),
    );
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    await advanceSwapRefreshTick();
    await waitFor(() => expect(screen.getByText('授权 BNB')).toBeTruthy());

    fireEvent.click(screen.getByText('授权 BNB'));
    await flushEffects();
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    await act(async () => {
      resolveApprove?.('0x1111111111111111111111111111111111111111111111111111111111111111');
    });
    await flushEffects();

    expect(screen.queryByText('确认交易')).toBeNull();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('opens chart dialog and trade history from swap panel actions', async () => {
    const fetcher = createFetchMock();
    const onOpenHistory = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    render(
      <SwapPage
        chainId={56}
        onWalletChange={() => undefined}
        connectWallet={vi.fn()}
        onOpenHistory={onOpenHistory}
      />,
    );
    await flushEffects();

    expect(screen.queryByText('即时交易代币')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '打开K线图' }));
    expect(await screen.findByRole('dialog', { name: 'K线' })).toBeTruthy();
    expect(screen.getByText('1 USDT = -- BNB')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '切换图表代币' }));
    await waitFor(() => expect(screen.getByText('1 BNB = -- USDT')).toBeTruthy());
    await waitFor(() =>
      expect(screen.getByText('当前路线暂未找到可用池地址，无法读取K线数据。')).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole('button', { name: '历史记录' }));
    expect(onOpenHistory).toHaveBeenCalledOnce();
  });

  it('restores the last selected tokens after token list loading', async () => {
    const fetcher = createFetchMock([bnb, usdt, usdc]);
    vi.stubGlobal('fetch', fetcher);
    storeTokenSelection(56, usdc, usdt);

    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    await waitFor(() => expect(screen.getByRole('button', { name: /USDC/ })).toBeTruthy());
    expect(screen.getByRole('button', { name: /USDT/ })).toBeTruthy();
  });
});
