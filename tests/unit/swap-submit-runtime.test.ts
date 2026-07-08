import { describe, expect, it, vi } from 'vitest';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { FinalQuote, PreviewQuote, Token } from '../../src/ecosystems/evm/domains/routefi/types';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { runSwapSubmit, type UseSwapSubmitInput } from '../../src/ecosystems/evm/features/swap/page/swap-submit-runtime';

const requestQuoteFromRegistryMock = vi.hoisted(() => vi.fn());
const buildFinalQuoteForSourceMock = vi.hoisted(() => vi.fn());
const submitSwapTxMock = vi.hoisted(() => vi.fn());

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
      raw: {},
    };
    const submittedHash = `0x${'3'.repeat(64)}` as const;
    const onTradeRecorded = vi.fn();

    requestQuoteFromRegistryMock.mockResolvedValueOnce(freshQuote);
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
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
  });
});
