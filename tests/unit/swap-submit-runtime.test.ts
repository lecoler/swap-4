import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { FinalQuote, PreviewQuote, Token } from '../../src/ecosystems/evm/domains/routefi/types';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { runSwapSubmit, type UseSwapSubmitInput } from '../../src/ecosystems/evm/features/swap/page/swap-submit-runtime';
import { clearTxNotifications, getTxNotifications } from '../../src/ecosystems/evm/domains/tx/tx-notifications';

const requestQuoteFromRegistryMock = vi.hoisted(() => vi.fn());
const buildFinalQuoteForSourceMock = vi.hoisted(() => vi.fn());
const submitSwapTxMock = vi.hoisted(() => vi.fn());
const submitApproveTxMock = vi.hoisted(() => vi.fn());
const waitForSubmittedTxReceiptMock = vi.hoisted(() => vi.fn());
const prepareRouteFiTransactionMock = vi.hoisted(() => vi.fn());
const assertRouteFiInputFundingMock = vi.hoisted(() => vi.fn());
const refreshAtomicBatchSupportMock = vi.hoisted(() => vi.fn());
const submitRouteFiAtomicBatchMock = vi.hoisted(() => vi.fn());
const waitForRouteFiAtomicBatchStatusMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/quotes/quote-polling', () => ({
  requestQuoteFromRegistry: requestQuoteFromRegistryMock,
}));

vi.mock('../../src/ecosystems/evm/features/swap/page/quote-registry-runtime', () => ({
  getSwapQuoteRegistry: () => ({}),
}));

vi.mock('../../src/ecosystems/evm/features/swap/page/swap-final-quote-runtime', () => ({
  buildFinalQuoteForSource: buildFinalQuoteForSourceMock,
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/transactions', () => ({
  submitSwapTx: submitSwapTxMock,
  submitApproveTx: submitApproveTxMock,
  waitForSubmittedTxReceipt: waitForSubmittedTxReceiptMock,
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-client', () => ({
  createSelectedWalletPublicClient: () => ({ id: 'wallet-public-client' }),
}));

vi.mock('../../src/ecosystems/evm/domains/routefi/onchain/submit-precheck', () => ({
  prepareRouteFiTransaction: prepareRouteFiTransactionMock,
  assertRouteFiInputFunding: assertRouteFiInputFundingMock,
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-capabilities-cache', () => ({
  loadAtomicBatchSupport: vi.fn(async () => false),
  refreshAtomicBatchSupport: refreshAtomicBatchSupportMock,
}));

vi.mock('../../src/ecosystems/evm/domains/routefi/onchain/batch-submit', () => ({
  submitRouteFiAtomicBatch: submitRouteFiAtomicBatchMock,
  waitForRouteFiAtomicBatchStatus: waitForRouteFiAtomicBatchStatusMock,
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

const wallet: WalletState = {
  walletId: 'metamask',
  account: '0x1111111111111111111111111111111111111111',
  chainId: 56,
  provider: { request: async <T = unknown>() => '0x38' as T },
};

const finalQuote: FinalQuote = {
  finalQuoteId: 'fresh-final',
  needApprove: false,
  swapTx: {
    to: '0x2222222222222222222222222222222222222222',
    data: '0x1234',
  },
};

function buildInput(overrides: Partial<UseSwapSubmitInput>): UseSwapSubmitInput {
  return {
    batchGasSavingEnabled: false,
    chainId: 56,
    currentQuoteKey: 'stale-key',
    editedSide: 'pay',
    finalQuote: undefined,
    hasActiveAmount: true,
    isPreviewFresh: false,
    payAmount: '1',
    preview: undefined,
    quoteBlockingMessage: '',
    quoteResult: undefined,
    receiveAmount: '100',
    routeFiExecutionMode: 'fixed-route',
    selectedGasSpeed: 'standard',
    slippageBps: 100,
    status: 'previewReady',
    tokenIn: bnb,
    tokenOut: usdt,
    wallet,
    latestSwapAsyncContextRef: {
      current: {
        quoteKey: 'stale-key',
        tokenInAddress: bnb.address,
        tokenOutAddress: usdt.address,
        account: wallet.account,
        routeFiExecutionMode: 'fixed-route',
      },
    },
    clearQuoteBlockingMessage: vi.fn(),
    connectWallet: vi.fn(async () => wallet),
    onWalletChange: vi.fn(),
    triggerPostTxRefresh: vi.fn(),
    setCurrentQuoteKey: vi.fn(),
    setEditedSide: vi.fn(),
    setError: vi.fn(),
    setEstimatedQuoteActive: vi.fn(),
    setExecutablePreviewKey: vi.fn(),
    setFinalQuote: vi.fn(),
    setInternalModeKind: vi.fn(),
    setLastInternalQuoteResult: vi.fn(),
    setPayAmount: vi.fn(),
    setPreview: vi.fn(),
    setPreviewKey: vi.fn(),
    setQuoteRate: vi.fn(),
    setQuoteResult: vi.fn(),
    setReceiveAmount: vi.fn(),
    setStatus: vi.fn(),
    ...overrides,
  };
}

describe('swap submit runtime', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    clearTxNotifications();
    refreshAtomicBatchSupportMock.mockResolvedValue(false);
    assertRouteFiInputFundingMock.mockResolvedValue(undefined);
    waitForRouteFiAtomicBatchStatusMock.mockResolvedValue({ state: 'pending', batchId: 'batch_1' });
    waitForSubmittedTxReceiptMock.mockResolvedValue({ status: 'success' });
    submitApproveTxMock.mockImplementation(async (_wallet, quote, waitForReceipt) => {
      const hash = `0x${'a'.repeat(64)}` as const;
      if (quote.needApprove && waitForReceipt) await waitForReceipt(hash);
      return hash;
    });
  });
  it('records submitted trade details from the refreshed executable preview', async () => {
    const freshPreview: PreviewQuote = {
      previewQuoteId: 'fresh-preview',
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: '150000000000000000000',
      amountOutMin: '149000000000000000000',
      requiredAmountIn: '1000000000000000000',
      route: { label: 'Fresh Route', protocols: ['Fresh Route'] },
    };
    const freshQuote: QuoteResult = {
      sourceId: 'routefi',
      requestKey: 'fresh-key',
      inputAmount: '1000000000000000000',
      outputAmount: '150000000000000000000',
      routeLabel: 'Fresh Route',
      routeTokens: [bnb.address, usdt.address],
      preview: freshPreview,
      raw: {
        params: { tokenIn: bnb.address, tokenOut: usdt.address, amountIn: 1_000_000_000_000_000_000n, amountOut: 0n },
        quote: { maxAmountIn: 1_000_000_000_000_000_000n },
        config: { enabled: true, contracts: { swapExecutor: finalQuote.swapTx.to } },
      },
    };
    const submittedHash = `0x${'3'.repeat(64)}` as const;
    const onTradeRecorded = vi.fn();

    requestQuoteFromRegistryMock.mockResolvedValueOnce(freshQuote);
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce({ ...finalQuote.swapTx, gas: '240000', gasPrice: '5000000000' });
    submitSwapTxMock.mockResolvedValueOnce(submittedHash);

    await runSwapSubmit(buildInput({
      onTradeRecorded,
      preview: {
        ...freshPreview,
        previewQuoteId: 'stale-preview',
        expectedAmountOut: '100000000000000000000',
        route: { label: 'Stale Route', protocols: ['Stale Route'] },
      },
    }));

    expect(onTradeRecorded).toHaveBeenCalledWith(expect.objectContaining({
      txHash: submittedHash,
      amountIn: '1',
      amountOut: '150',
      routeLabel: 'Fresh Route',
      status: 'submitted',
    }));
    expect(requestQuoteFromRegistryMock).toHaveBeenCalledOnce();
    expect(submitSwapTxMock).toHaveBeenCalledWith(wallet, {
      ...finalQuote,
      swapTx: { ...finalQuote.swapTx, gas: '240000', gasPrice: '5000000000' },
    });
    expect(buildFinalQuoteForSourceMock).toHaveBeenCalledWith(expect.objectContaining({
      baseSlippageBps: 100,
      routeFiExecutionMode: 'fixed-route',
      routeFiPublicClient: { id: 'wallet-public-client' },
    }));
  });

  it('submits fast exact-input RouteFi with 120% buffered gas and the selected gas price', async () => {
    const freshPreview: PreviewQuote = {
      previewQuoteId: 'fresh-fast-preview',
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: '150',
      amountOutMin: '100',
      requiredAmountIn: '1',
    };
    const freshQuote: QuoteResult = {
      sourceId: 'routefi',
      requestKey: 'fresh-fast-key',
      inputAmount: '1',
      outputAmount: '150',
      routeLabel: 'Fast RouteFi',
      routeTokens: [bnb.address, usdt.address],
      preview: freshPreview,
      raw: {
        params: { tokenIn: bnb.address, tokenOut: usdt.address, amountIn: 1n, amountOut: 0n },
        quote: { maxAmountIn: 1n },
        config: { enabled: true, contracts: { swapExecutor: finalQuote.swapTx.to } },
      },
    };
    const submittedHash = `0x${'4'.repeat(64)}` as const;
    requestQuoteFromRegistryMock.mockResolvedValueOnce(freshQuote);
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce({
      ...finalQuote.swapTx,
      gas: '240000',
      gasPrice: '5000000000',
    });
    submitSwapTxMock.mockResolvedValueOnce(submittedHash);

    await runSwapSubmit(buildInput({
      currentQuoteKey: 'fresh-fast-key',
      routeFiExecutionMode: 'fast-swap',
      latestSwapAsyncContextRef: {
        current: {
          quoteKey: 'fresh-fast-key',
          tokenInAddress: bnb.address,
          tokenOutAddress: usdt.address,
          account: wallet.account,
          routeFiExecutionMode: 'fast-swap',
        },
      },
    }));

    const prepareInput = prepareRouteFiTransactionMock.mock.calls[0][0];
    expect(prepareInput).toEqual(expect.objectContaining({
      gasOverrides: { gasPrice: '5000000000' },
    }));
    expect(prepareInput).not.toHaveProperty('gasLimitPolicy');
    expect(requestQuoteFromRegistryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ feeMode: 'FROM_OUTPUT' }),
      expect.anything(),
    );
    expect(submitSwapTxMock).toHaveBeenCalledWith(wallet, {
      ...finalQuote,
      swapTx: { ...finalQuote.swapTx, gas: '240000', gasPrice: '5000000000' },
    });
  });

  it('fresh-quotes a readyToSwap RouteFi trade and does not send when precheck fails', async () => {
    const freshQuote: QuoteResult = {
      sourceId: 'routefi',
      requestKey: 'stale-key',
      inputAmount: '1',
      outputAmount: '100',
      routeLabel: 'Fresh RouteFi',
      routeTokens: [bnb.address, usdt.address],
      preview: { previewQuoteId: 'fresh', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' },
      raw: {
        params: { tokenIn: bnb.address, tokenOut: usdt.address, amountIn: 1n, amountOut: 0n },
        quote: { maxAmountIn: 1n },
        config: { enabled: true, contracts: { swapExecutor: finalQuote.swapTx.to } },
      },
    };
    requestQuoteFromRegistryMock.mockResolvedValueOnce(freshQuote);
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockRejectedValueOnce(new Error('ROUTEFI_STATIC_CALL_FAILED'));

    await runSwapSubmit(buildInput({
      isPreviewFresh: true,
      status: 'readyToSwap',
      quoteResult: freshQuote,
      preview: freshQuote.preview,
      finalQuote,
    }));

    expect(requestQuoteFromRegistryMock).toHaveBeenCalledOnce();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
  });

  it('marks a reverted RouteFi approval failed under the same tracking id and never sends swap', async () => {
    const approvalQuote: FinalQuote = {
      finalQuoteId: 'onchain-fixed-route-approval',
      needApprove: true,
      approveTx: { to: usdt.address, data: '0x1234' },
      swapTx: finalQuote.swapTx,
    };
    const freshQuote: QuoteResult = {
      sourceId: 'routefi',
      requestKey: 'stale-key',
      inputAmount: '100',
      outputAmount: '1',
      routeLabel: 'Fresh RouteFi',
      routeTokens: [usdt.address, bnb.address],
      preview: { previewQuoteId: 'fresh', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' },
      raw: {
        params: { tokenIn: usdt.address, tokenOut: bnb.address, amountIn: 100n, amountOut: 0n },
        quote: { maxAmountIn: 100n },
        config: { enabled: true, contracts: { swapExecutor: finalQuote.swapTx.to } },
      },
    };
    requestQuoteFromRegistryMock.mockResolvedValueOnce(freshQuote);
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(approvalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce({ ...approvalQuote.approveTx, gas: '60000', gasPrice: '5000000000' });
    waitForSubmittedTxReceiptMock.mockResolvedValueOnce({ status: 'reverted' });
    const onTradeRecorded = vi.fn();

    await runSwapSubmit(buildInput({
      tokenIn: usdt,
      tokenOut: bnb,
      quoteResult: freshQuote,
      preview: freshQuote.preview,
      onTradeRecorded,
      latestSwapAsyncContextRef: {
        current: {
          quoteKey: 'stale-key',
          tokenInAddress: usdt.address,
          tokenOutAddress: bnb.address,
          account: wallet.account,
          routeFiExecutionMode: 'fixed-route',
        },
      },
    }));

    const records = onTradeRecorded.mock.calls.map(([record]) => record);
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({ status: 'submitted', type: 'approve' });
    expect(records[1]).toMatchObject({ id: records[0].id, status: 'failed' });
    expect(getTxNotifications()).toHaveLength(1);
    expect(getTxNotifications()[0]).toMatchObject({ id: records[0].id, status: 'failed' });
    expect(submitSwapTxMock).not.toHaveBeenCalled();
  });
});
