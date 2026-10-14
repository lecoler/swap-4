import { mockQuoteActions } from '../fixtures/swap-quote-actions';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeErrorResult } from 'viem';
import type { TradeRecord } from '../../src/ecosystems/evm/domains/history/trade-history';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { FinalQuote, PreviewQuote, Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { runSwapSubmit, type UseSwapSubmitInput } from '../../src/ecosystems/evm/features/swap/page/swap-submit-runtime';
import { buildExpectedSwapSubmitQuoteKey } from '../../src/ecosystems/evm/features/swap/page/swap-submit-quote-key';
import { getSwapQuoteRegistry } from '../../src/ecosystems/evm/features/swap/modes/quote-registry';
import type { TradeExecutionContext } from '../../src/ecosystems/evm/features/swap/modes/execution';
import { registerTradeMode } from '../../src/ecosystems/evm/features/swap/modes/register-trade-mode';
import { SwapSubmitAction } from '../../src/ecosystems/evm/features/swap/components/submit/SwapSubmitAction';

const requestQuoteFromRegistryMock = vi.hoisted(() => vi.fn());
const buildFinalQuoteForSourceMock = vi.hoisted(() => vi.fn());
const submitSwapTxMock = vi.hoisted(() => vi.fn());
const submitApproveTxMock = vi.hoisted(() => vi.fn());
const waitForSubmittedTxReceiptMock = vi.hoisted(() => vi.fn());
const prepareRouteFiTransactionMock = vi.hoisted(() => vi.fn());
const submitRouteFiAtomicBatchMock = vi.hoisted(() => vi.fn());
const waitForRouteFiAtomicBatchStatusMock = vi.hoisted(() => vi.fn());
const refreshAllowanceReadyMock = vi.hoisted(() => vi.fn(async () => ({ status: 'ready' })));
const refreshApprovedAllowanceFromTxMock = vi.hoisted(() => vi.fn(async () => ({ status: 'ready' })));
const resolveConfirmedTradeExecutionPriceMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/quotes/quote-polling', () => ({
  requestQuoteFromRegistry: requestQuoteFromRegistryMock,
}));
vi.mock('../../src/ecosystems/evm/features/swap/page/swap-final-quote-runtime', () => ({
  buildFinalQuoteForSource: buildFinalQuoteForSourceMock,
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/transactions', () => ({
  submitSwapTx: submitSwapTxMock,
  submitApproveTx: submitApproveTxMock,
  waitForSubmittedTxReceipt: waitForSubmittedTxReceiptMock,
}));
vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/ecosystems/evm/domains/rpc/public-read-client')>(),
  createPublicEstimateGasClient: () => ({ id: 'built-in-estimate-client' }),
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-client', () => ({
  createSelectedWalletPublicClient: () => ({ id: 'wallet-public-client' }),
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/onchain-submit-precheck', () => ({
  prepareOnchainTransaction: prepareRouteFiTransactionMock,
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-capabilities-cache', () => ({
  loadAtomicBatchSupport: vi.fn(async () => false),
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/onchain-atomic-batch', () => ({
  submitOnchainAtomicBatch: submitRouteFiAtomicBatchMock,
  waitForOnchainAtomicBatchStatus: waitForRouteFiAtomicBatchStatusMock,
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot')>();
  return {
    ...actual,
    refreshSwapAllowanceSnapshot: refreshAllowanceReadyMock,
    refreshSwapAllowanceFromApproveTx: refreshApprovedAllowanceFromTxMock,
  };
});
vi.mock('../../src/ecosystems/evm/features/swap/page/trade-execution-price-runtime', () => ({
  resolveConfirmedTradeExecutionPrice: resolveConfirmedTradeExecutionPriceMock,
}));

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};
const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};
const fourMemeMain: Token = {
  chainId: 56,
  address: '0x21eE0d0262C1255F23D3138aA7Dec6551948fFFF',
  symbol: 'Z',
  decimals: 18,
};
const fourMemeRaised: Token = {
  chainId: 56,
  address: '0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436',
  symbol: 'NVDAB',
  decimals: 18,
};
const wallet: WalletState = {
  walletId: 'metamask',
  account: '0x1111111111111111111111111111111111111111',
  chainId: 56,
  provider: { request: async <T = unknown>() => '0x38' as T },
};
const swapTx = { to: '0x2222222222222222222222222222222222222222' as const, data: '0x1234' as const };
const executableQuoteKey = buildExpectedSwapSubmitQuoteKey({
  chainId: 56,
  editedSide: 'pay',
  payAmount: '1',
  receiveAmount: '100',
  slippageBps: 100,
  tokenIn: bnb,
  tokenOut: usdt,
});
const reverseExecutableQuoteKey = buildExpectedSwapSubmitQuoteKey({
  chainId: 56,
  editedSide: 'pay',
  payAmount: '1',
  receiveAmount: '100',
  slippageBps: 100,
  tokenIn: usdt,
  tokenOut: bnb,
});

function approvalMetadata(
  steps: ReadonlyArray<{ kind: 'reset' | 'approve'; amount: bigint }>,
): NonNullable<FinalQuote['approval']> {
  return {
    token: usdt.address,
    spender: swapTx.to,
    requiredAmount: 1n,
    mode: 'exact',
    snapshotRevision: 1,
    decision: {
      plan: {
        kind: steps.length ? 'approve' : 'none',
        strategy: steps[0]?.kind === 'reset' ? 'reset-to-zero' : 'direct',
        status: steps.length ? 'action-required' : 'satisfied',
        reason: steps.length ? 'insufficient' : undefined,
        currentAllowance: steps[0]?.kind === 'reset' ? 2n : 0n,
        requiredAmount: 1n,
        targetAmount: 1n,
        steps,
        approvalAmounts: steps.map((step) => step.amount),
      },
      allowanceContextKey: '56:account:token:spender:1',
      approvalDecisionKey: 'decision:1',
    },
  };
}

function routeFiQuote(key: string, preview: PreviewQuote): QuoteResult {
  return { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture', approvalSpender: swapTx.to },
    sourceId: 'routefi',
    requestKey: key,
    inputAmount: '1',
    outputAmount: '100',
    routeLabel: 'Fresh RouteFi',
    routeTokens: [bnb.address, usdt.address],
    preview,
    raw: {
      params: { tokenIn: bnb.address, tokenOut: usdt.address, amountIn: 1n, amountOut: 0n },
      quote: { maxAmountIn: 1n },
      config: { enabled: true, contracts: { swapExecutor: swapTx.to } },
    },
  };
}

function unifiedV7Quote(key: string, preview: PreviewQuote): QuoteResult {
  return { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture', approvalSpender: swapTx.to },
    ...routeFiQuote(key, preview),
    sourceId: 'unified-v7',
    raw: { kind: 'unified-single-plan-v7' },
  } as QuoteResult;
}

function v2ChildQuote(key: string, preview: PreviewQuote): QuoteResult {
  return {
    sourceId: 'evm-v2-child',
    presentation: { market: 'ordinary', executionKind: 'router', revision: 'fixture', approvalSpender: swapTx.to },
    requestKey: key,
    inputAmount: '1',
    outputAmount: '100',
    routeLabel: 'V2 Child',
    routeTokens: [usdt.address, bnb.address],
    preview,
    raw: {
      kind: 'evm-v2-child',
      contracts: { contract: swapTx.to },
    },
  } as QuoteResult;
}

function buildInput(overrides: Partial<UseSwapSubmitInput> = {}): UseSwapSubmitInput {
  const input: UseSwapSubmitInput = {
    quoteActions: mockQuoteActions(),
    activeSwapMode: 'routefi',
    approvalMode: 'exact',
    batchGasSavingEnabled: false,
    atomicBatchSupported: false,
    chainId: 56,
    currentQuoteKey: executableQuoteKey,
    executablePreviewKey: executableQuoteKey,
    gasPriceWei: '5000000000',
    editedSide: 'pay',
    finalQuote: undefined,
    hasActiveAmount: true,
    currentHandlerTaxDetails: null,
    isPreviewFresh: false,
    payAmount: '1',
    preview: undefined,
    quoteBlockingMessage: '',
    quoteResult: undefined,
    receiveAmount: '100',
    selectedGasSpeed: 'standard',
    slippageBps: 100,
    status: 'previewReady',
    tokenIn: bnb,
    tokenOut: usdt,
    wallet,
    latestSwapAsyncContextRef: {
      current: {
        quoteKey: executableQuoteKey,
        tokenInAddress: bnb.address,
        tokenOutAddress: usdt.address,
        account: wallet.account,
      },
    },
    clearQuoteBlockingMessage: vi.fn(),
    requestExecutableQuoteRefresh: vi.fn(),
    triggerBalanceRefresh: vi.fn(),
    connectWallet: vi.fn(async () => wallet),
    onWalletChange: vi.fn(),
    triggerPostTxRefresh: vi.fn(),

    setEditedSide: vi.fn(),
    setError: vi.fn(),

    setInternalModeKind: vi.fn(),

    setPayAmount: vi.fn(),

    setReceiveAmount: vi.fn(),
    setStatus: vi.fn(),
    ...overrides,
  };
  const expectedQuoteKey = buildExpectedSwapSubmitQuoteKey(input);
  if (overrides.currentQuoteKey === undefined) input.currentQuoteKey = expectedQuoteKey;
  if (overrides.executablePreviewKey === undefined) input.executablePreviewKey = expectedQuoteKey;
  if (input.quoteResult?.requestKey === executableQuoteKey && expectedQuoteKey !== executableQuoteKey) {
    input.quoteResult = { ...input.quoteResult, requestKey: expectedQuoteKey };
  }
  if (overrides.latestSwapAsyncContextRef === undefined) {
    input.latestSwapAsyncContextRef.current = {
      quoteKey: input.currentQuoteKey,
      tokenInAddress: input.tokenIn?.address.toLowerCase() ?? '',
      tokenOutAddress: input.tokenOut?.address.toLowerCase() ?? '',
      account: input.wallet?.account.toLowerCase() ?? '',
    };
  }
  return input;
}

describe('swap submit runtime RouteFi fast path', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestQuoteFromRegistryMock.mockReset();
    localStorage.clear();
    resolveConfirmedTradeExecutionPriceMock.mockResolvedValue(undefined);
    waitForSubmittedTxReceiptMock.mockResolvedValue({ status: 'success' });
    waitForRouteFiAtomicBatchStatusMock.mockResolvedValue({ state: 'pending', batchId: 'batch_1' });
    submitApproveTxMock.mockImplementation(async (_wallet, quote, waitForReceipt) => {
      const hash = `0x${'a'.repeat(64)}` as const;
      if (quote.needApprove && waitForReceipt) await waitForReceipt(hash);
      return hash;
    });
  });

  it('dispatches a test-only external mode through common final preparation and the wallet boundary', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'external-preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote: QuoteResult = { ...routeFiQuote(executableQuoteKey, preview), sourceId: 'external:fixture', raw: { opaque: true } };
    const finalQuote: FinalQuote = { finalQuoteId: 'external-final', needApprove: false, swapTx };
    const prepared = { ...swapTx, gas: '240000' };
    const tracking = { namespace: 'external:fixture', findPendingApproval: () => undefined, save: vi.fn(), remove: vi.fn() };
    const submit = vi.fn((context: TradeExecutionContext) => context.execute({ tracking }));
    const source = registerTradeMode({ id: 'external:fixture', name: 'Fixture', priority: 1, supports: () => true, quote: vi.fn() },
      async () => ({ TradeButton: SwapSubmitAction, submit }));
    const registry = getSwapQuoteRegistry();
    const originalGet = registry.get.bind(registry);
    const get = vi.spyOn(registry, 'get').mockImplementation((id) => id === source.id ? Promise.resolve(source) : originalGet(id));
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce(prepared);
    submitSwapTxMock.mockResolvedValueOnce(`0x${'3'.repeat(64)}`);
    try {
      await runSwapSubmit(buildInput({ quoteResult: quote, preview }));
      expect(submit).toHaveBeenCalledOnce();
      expect(submitSwapTxMock).toHaveBeenCalledWith(wallet, { ...finalQuote, swapTx: prepared });
      expect(buildFinalQuoteForSourceMock).toHaveBeenCalledWith(expect.objectContaining({ quote }));
    } finally {
      get.mockRestore();
    }
  });

  it('does not quote or send when the same-context executable snapshot is missing', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const input = buildInput({ executablePreviewKey: '', quoteResult: quote, preview });

    await runSwapSubmit(input);

    expect(requestQuoteFromRegistryMock).not.toHaveBeenCalled();
    expect(buildFinalQuoteForSourceMock).not.toHaveBeenCalled();
    expect(prepareRouteFiTransactionMock).not.toHaveBeenCalled();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
    expect(input.requestExecutableQuoteRefresh).toHaveBeenCalledOnce();
  });

  it('still blocks a RouteFi swap while its account-aware output protection is stale', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const requestExecutableQuoteRefresh = vi.fn();
    const setStatus = vi.fn();

    await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      setStatus,
      submitIntent: 'swap',
      accountProtectionRequired: true,
      accountProtectionReady: false,
      accountProtectionIdentity: 'stale-account-output',
      latestAccountAwareOutputIdentityRef: { current: 'new-account-output' },
    }));

    expect(buildFinalQuoteForSourceMock).not.toHaveBeenCalled();
    expect(prepareRouteFiTransactionMock).not.toHaveBeenCalled();
    expect(submitApproveTxMock).not.toHaveBeenCalled();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith('previewLoading');
    expect(requestExecutableQuoteRefresh).toHaveBeenCalledOnce();
  });

  it('silently refreshes a Unified child quote when protection changes during transaction building', async () => {
    const preview: PreviewQuote = {
      previewQuoteId: 'unified-child-preview',
      quoteSide: 'EXACT_OUTPUT',
      expectedAmountOut: '100',
    };
    const quote = unifiedV7Quote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = {
      finalQuoteId: 'unified-child-final',
      needApprove: false,
      swapTx,
    };
    const latestAccountAwareOutputIdentityRef = { current: 'child-protection-v1' };
    const requestExecutableQuoteRefresh = vi.fn();
    const setError = vi.fn();
    const setStatus = vi.fn();
    buildFinalQuoteForSourceMock.mockImplementationOnce(async () => {
      latestAccountAwareOutputIdentityRef.current = 'child-protection-v2';
      return finalQuote;
    });

    const outcome = await runSwapSubmit(buildInput({
      activeSwapMode: 'unified',
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      setError,
      setStatus,
      submitIntent: 'swap',
      accountProtectionRequired: true,
      accountProtectionReady: true,
      accountProtectionIdentity: 'child-protection-v1',
      latestAccountAwareOutputIdentityRef,
    }));

    expect(outcome).toBe('quote-retry');
    expect(prepareRouteFiTransactionMock).not.toHaveBeenCalled();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith('previewLoading');
    expect(setError).toHaveBeenLastCalledWith('');
    expect(requestExecutableQuoteRefresh).toHaveBeenCalledOnce();
  });

  it('never exposes the internal protocol name after a repeated stale Unified child quote', async () => {
    const preview: PreviewQuote = {
      previewQuoteId: 'unified-child-retry-preview',
      quoteSide: 'EXACT_OUTPUT',
      expectedAmountOut: '100',
    };
    const quote = unifiedV7Quote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = {
      finalQuoteId: 'unified-child-retry-final',
      needApprove: false,
      swapTx,
    };
    const latestAccountAwareOutputIdentityRef = { current: 'child-protection-v1' };
    const requestExecutableQuoteRefresh = vi.fn();
    const setError = vi.fn();
    const setStatus = vi.fn();
    buildFinalQuoteForSourceMock.mockImplementationOnce(async () => {
      latestAccountAwareOutputIdentityRef.current = 'child-protection-v2';
      return finalQuote;
    });

    const outcome = await runSwapSubmit(buildInput({
      activeSwapMode: 'unified',
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      onchainQuoteRecoveryAttempt: 1,
      setError,
      setStatus,
      submitIntent: 'swap',
      accountProtectionRequired: true,
      accountProtectionReady: true,
      accountProtectionIdentity: 'child-protection-v1',
      latestAccountAwareOutputIdentityRef,
    }));

    expect(outcome).toBeUndefined();
    expect(prepareRouteFiTransactionMock).not.toHaveBeenCalled();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith('error');
    expect(setError).toHaveBeenLastCalledWith('最新报价已更新，请重试。');
    expect(setError.mock.calls.flat().join('')).not.toContain('ROUTEFI');
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
  });

  it('uses the latest same-context executable quote after its freshness window expires', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const preparedSwapTx = { ...swapTx, gas: '240000', gasPrice: '5000000000' };
    const submittedHash = `0x${'3'.repeat(64)}` as const;
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce(preparedSwapTx);
    submitSwapTxMock.mockResolvedValueOnce(submittedHash);

    await runSwapSubmit(buildInput({ isPreviewFresh: false, quoteResult: quote, preview }));

    expect(requestQuoteFromRegistryMock).not.toHaveBeenCalled();
    expect(buildFinalQuoteForSourceMock).toHaveBeenCalledWith(expect.objectContaining({
      allowanceMode: 'cache-only',
      approvalMode: 'exact',
      purpose: 'submission',
    }));
    expect(prepareRouteFiTransactionMock).toHaveBeenCalledWith(expect.objectContaining({
      client: { id: 'built-in-estimate-client' },
      gasPriceWei: '5000000000',
      tx: swapTx,
    }));
    expect(prepareRouteFiTransactionMock.mock.calls[0]?.[0]).not.toHaveProperty('fallbackEstimateGas');
    expect(submitSwapTxMock).toHaveBeenCalledWith(wallet, { ...finalQuote, swapTx: preparedSwapTx });
  });

  it('returns to preview ready after the user cancels the wallet transaction', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const setStatus = vi.fn();
    const setError = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce({ ...swapTx, gas: '240000' });
    submitSwapTxMock.mockRejectedValueOnce({ code: 4001, message: 'User rejected the request.' });

    const outcome = await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      onchainRecipient: wallet.account,
      onchainRecipientRequired: true,
      setStatus,
      setError,
    }));

    expect(buildFinalQuoteForSourceMock).toHaveBeenCalledWith(expect.objectContaining({ recipient: wallet.account }));
    expect(outcome).toBe('user-rejected');
    expect(setStatus).toHaveBeenLastCalledWith('previewReady');
    expect(setError).toHaveBeenLastCalledWith('用户已取消');
  });

  it('releases an internal approval when a JSON-RPC wrapper hides the wallet cancellation', async () => {
    const preview: PreviewQuote = {
      previewQuoteId: 'fourmeme-approval-preview',
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: '100',
    };
    const quote: QuoteResult = {
      sourceId: 'fourmeme',
      requestKey: 'fourmeme-approval-quote',
      inputAmount: '1',
      outputAmount: '100',
      routeLabel: 'FourMeme',
      routeTokens: [fourMemeMain.address, fourMemeRaised.address],
      preview,
      raw: { kind: 'fourmeme' },
    } as QuoteResult;
    const approvalQuote: FinalQuote = {
      finalQuoteId: 'fourmeme-approval-final',
      needApprove: true,
      approval: approvalMetadata([{ kind: 'approve', amount: 1n }]),
      approveTx: { to: fourMemeMain.address, data: '0x1234' },
      swapTx,
    };
    const requestExecutableQuoteRefresh = vi.fn();
    const setStatus = vi.fn();
    const setError = vi.fn();
    requestQuoteFromRegistryMock.mockResolvedValueOnce(quote);
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(approvalQuote);
    submitApproveTxMock.mockRejectedValueOnce({
      code: -32603,
      message: 'Internal JSON-RPC error.',
      data: {
        originalError: {
          code: 4001,
          message: 'Request cancelled by user',
        },
      },
    });

    const outcome = await runSwapSubmit(buildInput({
      activeSwapMode: 'fourmeme',
      currentQuoteKey: quote.requestKey,
      executablePreviewKey: quote.requestKey,
      finalQuote: approvalQuote,
      isPreviewFresh: true,
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      setStatus,
      setError,
      submitIntent: 'approve',
      tokenIn: fourMemeMain,
      tokenOut: fourMemeRaised,
    }));

    expect(setStatus).toHaveBeenCalledWith('approving');
    expect(outcome).toBe('user-rejected');
    expect(setStatus).toHaveBeenLastCalledWith('previewReady');
    expect(setError).toHaveBeenLastCalledWith('用户已取消');
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
  });

  it('rebuilds the FourMeme final quote immediately after approval confirmation', async () => {
    const preview: PreviewQuote = {
      previewQuoteId: 'fourmeme-approved-preview',
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: '100',
    };
    const requestExecutableQuoteRefresh = vi.fn();
    const invalidateExecution = vi.fn();
    const prepareExecution = vi.fn();
    const setStatus = vi.fn();
    const input = buildInput({
      activeSwapMode: 'fourmeme',
      isPreviewFresh: true,
      preview,
      requestExecutableQuoteRefresh,
      quoteActions: mockQuoteActions({ invalidateExecution, prepareExecution }),
      setStatus,
      status: 'approveReady',
      submitIntent: 'approve',
      tokenIn: fourMemeMain,
      tokenOut: fourMemeRaised,
    });
    const quote: QuoteResult = {
      sourceId: 'fourmeme',
      requestKey: input.currentQuoteKey,
      inputAmount: '1',
      outputAmount: '100',
      routeLabel: 'FourMeme',
      routeTokens: [fourMemeMain.address, fourMemeRaised.address],
      preview,
      raw: { kind: 'fourmeme' },
    } as QuoteResult;
    const approvalQuote: FinalQuote = {
      finalQuoteId: 'fourmeme-approved-final',
      needApprove: true,
      approval: approvalMetadata([{ kind: 'approve', amount: 1n }]),
      approveTx: { to: fourMemeMain.address, data: '0x1234' },
      swapTx,
    };
    const approvedQuote: FinalQuote = {
      finalQuoteId: 'fourmeme-approved-final',
      needApprove: false,
      approval: approvalMetadata([]),
      swapTx,
    };
    input.quoteResult = quote;
    input.finalQuote = approvalQuote;
    input.latestSwapAsyncContextRef.current = {
      quoteKey: input.currentQuoteKey,
      tokenInAddress: fourMemeMain.address.toLowerCase(),
      tokenOutAddress: fourMemeRaised.address.toLowerCase(),
      account: wallet.account.toLowerCase(),
    };
    requestQuoteFromRegistryMock.mockResolvedValueOnce(quote);
    buildFinalQuoteForSourceMock.mockImplementation(async () => (
      refreshApprovedAllowanceFromTxMock.mock.calls.length ? approvedQuote : approvalQuote
    ));

    await runSwapSubmit(input);

    expect(submitApproveTxMock).toHaveBeenCalledOnce();
    expect(waitForSubmittedTxReceiptMock).toHaveBeenCalledOnce();
    expect(refreshApprovedAllowanceFromTxMock).toHaveBeenCalledWith(expect.objectContaining({
      client: { id: 'wallet-public-client' },
    }));
    expect(prepareExecution).toHaveBeenLastCalledWith(approvedQuote);
    expect(invalidateExecution).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith('readyToSwap');
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
  });

  it('refreshes the submitted token allowance in the background after the swap receipt succeeds', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const submittedHash = `0x${'4'.repeat(64)}` as const;
    const triggerPostTxRefresh = vi.fn((_wallet, _hash, _notificationId, onReceiptStatus) => {
      onReceiptStatus?.('success');
    });
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce({ ...swapTx, gas: '240000' });
    submitSwapTxMock.mockResolvedValueOnce(submittedHash);

    await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      tokenIn: usdt,
      tokenOut: bnb,
      triggerPostTxRefresh,
      latestSwapAsyncContextRef: {
        current: {
          quoteKey: reverseExecutableQuoteKey,
          tokenInAddress: usdt.address,
          tokenOutAddress: bnb.address,
          account: wallet.account,
        },
      },
    }));

    expect(refreshAllowanceReadyMock).toHaveBeenCalledWith({
      chainId: 56,
      account: wallet.account,
      token: usdt.address,
      spender: swapTx.to,
    });
  });

  it('records success immediately and only resolves the optional execution price after confirmation', async () => {
    const preview: PreviewQuote = {
      previewQuoteId: 'preview',
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: '100',
      route: { label: 'Internal Market', protocols: ['FourMeme'] },
    };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const submittedHash = `0x${'7'.repeat(64)}` as const;
    const onTradeRecorded = vi.fn();
    let settleReceipt: ((status: 'success' | 'failed') => void) | undefined;
    const triggerPostTxRefresh = vi.fn((_wallet, _hash, _notificationId, onReceiptStatus) => {
      settleReceipt = onReceiptStatus;
    });
    resolveConfirmedTradeExecutionPriceMock.mockResolvedValueOnce({
      tokenSymbol: 'USDT',
      side: 'buy',
      priceUsd: 0.998,
    });
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce({ ...swapTx, gas: '240000' });
    submitSwapTxMock.mockResolvedValueOnce(submittedHash);

    await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      onTradeRecorded,
      triggerPostTxRefresh,
    }));

    expect(onTradeRecorded).toHaveBeenCalledTimes(1);
    expect(onTradeRecorded).toHaveBeenLastCalledWith(expect.objectContaining({
      status: 'submitted',
      routeLabel: 'Internal Market',
      routeProtocols: ['FourMeme'],
    }));
    expect(resolveConfirmedTradeExecutionPriceMock).not.toHaveBeenCalled();

    settleReceipt?.('success');
    expect(onTradeRecorded).toHaveBeenCalledTimes(2);
    const confirmedRecord = onTradeRecorded.mock.calls[1]?.[0] as TradeRecord;
    expect(confirmedRecord.status).toBe('success');
    expect(confirmedRecord.executionPriceUsd).toBeUndefined();
    await vi.waitFor(() => expect(resolveConfirmedTradeExecutionPriceMock).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(onTradeRecorded).toHaveBeenCalledTimes(3));
    expect(onTradeRecorded).toHaveBeenLastCalledWith(expect.objectContaining({
      status: 'success',
      executionPriceTokenSymbol: 'USDT',
      executionPriceSide: 'buy',
      executionPriceUsd: 0.998,
    }));
  });

  it('keeps the confirmed history record visible when execution price lookup fails', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const onTradeRecorded = vi.fn();
    let settleReceipt: ((status: 'success' | 'failed') => void) | undefined;
    const triggerPostTxRefresh = vi.fn((_wallet, _hash, _notificationId, onReceiptStatus) => {
      settleReceipt = onReceiptStatus;
    });
    resolveConfirmedTradeExecutionPriceMock.mockRejectedValueOnce(new Error('price unavailable'));
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce({ ...swapTx, gas: '240000' });
    submitSwapTxMock.mockResolvedValueOnce(`0x${'8'.repeat(64)}`);

    await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      onTradeRecorded,
      triggerPostTxRefresh,
    }));
    settleReceipt?.('success');

    await vi.waitFor(() => expect(resolveConfirmedTradeExecutionPriceMock).toHaveBeenCalledOnce());
    expect(onTradeRecorded).toHaveBeenCalledTimes(2);
    expect(onTradeRecorded).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'success' }));
  });

  it('surfaces a legacy RouteFi estimate failure without refreshing its quote', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const requestExecutableQuoteRefresh = vi.fn();
    const setError = vi.fn();
    const invalidateExecution = vi.fn();
    const setStatus = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockRejectedValueOnce({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { details: 'execution reverted: INSUFFICIENT_OUTPUT' },
    });

    const outcome = await runSwapSubmit(buildInput({
      isPreviewFresh: false,
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      setError,
      quoteActions: mockQuoteActions({ invalidateExecution }),
      setStatus,
    }));

    expect(outcome).toBeUndefined();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
    expect(requestQuoteFromRegistryMock).not.toHaveBeenCalled();
    expect(invalidateExecution).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith('error');
    expect(setError).toHaveBeenLastCalledWith(
      '实际到账数量低于最低保护值，请适当提高滑点或重新报价后重试。',
    );
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
  });

  it('surfaces a repeated stale execution failure without entering another automatic retry', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const requestExecutableQuoteRefresh = vi.fn();
    const setError = vi.fn();
    const invalidateExecution = vi.fn();
    const setStatus = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockRejectedValueOnce({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { details: 'execution reverted: INSUFFICIENT_OUTPUT' },
    });

    const outcome = await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      onchainQuoteRecoveryAttempt: 1,
      setError,
      quoteActions: mockQuoteActions({ invalidateExecution }),
      setStatus,
    }));

    expect(outcome).toBeUndefined();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
    expect(invalidateExecution).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith('error');
    expect(setError).toHaveBeenLastCalledWith(
      '实际到账数量低于最低保护值，请适当提高滑点或重新报价后重试。',
    );
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
  });

  it('surfaces a Unified V7 estimate failure immediately without quote or tax retry', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = unifiedV7Quote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'unified-v7-quote-key', needApprove: false, swapTx };
    const requestExecutableQuoteRefresh = vi.fn();
    const setError = vi.fn();
    const setStatus = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    const revertData = encodeErrorResult({
      abi: [{
        type: 'error',
        name: 'PlanExecutionFailed',
        inputs: [
          { name: 'failureSelector', type: 'bytes4' },
          { name: 'failureHash', type: 'bytes32' },
        ],
      }],
      errorName: 'PlanExecutionFailed',
      args: [
        '0x08c379a0',
        '0xc412a252ab27dd03c75f409e26119246d94198012bc9628f43dd71a27eba2e47',
      ],
    });
    prepareRouteFiTransactionMock.mockRejectedValueOnce({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { data: revertData },
    });

    const outcome = await runSwapSubmit(buildInput({
      activeSwapMode: 'unified',
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      setError,
      setStatus,
    }));

    expect(outcome).toBeUndefined();
    expect(prepareRouteFiTransactionMock.mock.calls[0]?.[0]).not.toHaveProperty('fallbackEstimateGas');
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith('error');
    expect(setError).toHaveBeenLastCalledWith(
      '交易无法正确的执行，可能是兑换的某个代币出现问题，可以尝试调整滑点限制或兑换数量。',
    );
    expect(submitSwapTxMock).not.toHaveBeenCalled();
  });

  it('surfaces a transient estimate RPC failure without refreshing its quote', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const requestExecutableQuoteRefresh = vi.fn();
    const setStatus = vi.fn();
    const invalidateExecution = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockRejectedValueOnce({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: {
        name: 'RpcRequestError',
        message: 'RPC Request failed.',
        cause: { name: 'HttpRequestError', status: 503 },
      },
    });

    await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      setStatus,
      quoteActions: mockQuoteActions({ invalidateExecution }),
    }));

    expect(setStatus).toHaveBeenLastCalledWith('error');
    expect(invalidateExecution).not.toHaveBeenCalled();
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
  });

  it('does not retry an ambiguous RPC error after the transaction reaches wallet submission', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const requestExecutableQuoteRefresh = vi.fn();
    const setStatus = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce(swapTx);
    submitSwapTxMock.mockRejectedValueOnce({
      name: 'RpcRequestError',
      message: 'RPC Request failed.',
      cause: { name: 'HttpRequestError', status: 503 },
    });

    const outcome = await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      setStatus,
    }));

    expect(outcome).toBeUndefined();
    expect(submitSwapTxMock).toHaveBeenCalledOnce();
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith('error');
  });

  it('binds compensated Exact Output tax evidence to the expected submit quote key', () => {
    const base = {
      chainId: 56,
      editedSide: 'receive' as const,
      payAmount: '1',
      receiveAmount: '100',
      slippageBps: 380,
      tokenIn: bnb,
      tokenOut: usdt,
    };

    expect(buildExpectedSwapSubmitQuoteKey({
      ...base,
      autoSlippageActive: true,
      exactOutTaxBps: 280,
    })).not.toBe(buildExpectedSwapSubmitQuoteKey(base));
  });

  it('refreshes V2 allowance readiness instead of surfacing an unresolved snapshot as a generic failure', async () => {
    const preview: PreviewQuote = {
      previewQuoteId: 'preview-v2',
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: '100',
    };
    const quote = v2ChildQuote(executableQuoteKey, preview);
    const requestExecutableQuoteRefresh = vi.fn();
    const setError = vi.fn();
    buildFinalQuoteForSourceMock.mockRejectedValueOnce(new Error('SWAP_ALLOWANCE_NOT_READY'));

    await runSwapSubmit(buildInput({
      activeSwapMode: 'evm-v2-child',
      isPreviewFresh: true,
      quoteResult: quote,
      preview,
      tokenIn: usdt,
      tokenOut: bnb,
      requestExecutableQuoteRefresh,
      setError,
    }));

    expect(requestExecutableQuoteRefresh).toHaveBeenCalledOnce();
    expect(setError).toHaveBeenLastCalledWith('');
    expect(submitSwapTxMock).not.toHaveBeenCalled();
  });

  it('does not estimate gas from a quote built with stale tax slippage', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote('old-slippage-key', preview);
    const input = buildInput({
      currentQuoteKey: 'old-slippage-key',
      executablePreviewKey: 'old-slippage-key',
      quoteResult: quote,
      preview,
    });

    await runSwapSubmit(input);

    expect(buildFinalQuoteForSourceMock).not.toHaveBeenCalled();
    expect(prepareRouteFiTransactionMock).not.toHaveBeenCalled();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
    expect(input.requestExecutableQuoteRefresh).toHaveBeenCalledOnce();
  });

  it('does not retry tax recovery after a gas estimation failure', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const requestExecutableQuoteRefresh = vi.fn();
    const setStatus = vi.fn();
    const setError = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockRejectedValueOnce({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { details: 'execution reverted: INSUFFICIENT_OUTPUT' },
    });

    const outcome = await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      setError,
      setStatus,
    }));

    expect(outcome).toBeUndefined();
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith('error');
    expect(setError).toHaveBeenCalled();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
  });

  it('never marks native BNB allowance stale when estimation reports an allowance-like revert', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '100' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const finalQuote: FinalQuote = { finalQuoteId: 'onchain-fixed-route-quote-key', needApprove: false, swapTx };
    const requestExecutableQuoteRefresh = vi.fn();
    const setError = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    prepareRouteFiTransactionMock.mockRejectedValueOnce({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { details: 'execution reverted: ERC20: insufficient allowance' },
    });

    await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      requestExecutableQuoteRefresh,
      setError,
      tokenIn: bnb,
      tokenOut: usdt,
    }));

    expect(submitSwapTxMock).not.toHaveBeenCalled();
    expect(refreshAllowanceReadyMock).not.toHaveBeenCalled();
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalled();
  });

  it('opens the precise RouteFi approval request even while swap-only account protection is stale', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const preciseApproval = approvalMetadata([{ kind: 'approve', amount: 1n }]);
    preciseApproval.decision.plan.currentAllowance = 2n;
    preciseApproval.decision.plan.reason = 'exceeds-precision-range';
    const approvalQuote: FinalQuote = {
      finalQuoteId: 'onchain-fixed-route-quote-key',
      needApprove: true,
      approval: preciseApproval,
      approveTx: { to: usdt.address, data: '0x1234' },
      swapTx,
    };
    const preparedApproveTx = { ...approvalQuote.approveTx!, gas: '60000', gasPrice: '5000000000' };
    const requestExecutableQuoteRefresh = vi.fn();
    const setStatus = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(approvalQuote);
    prepareRouteFiTransactionMock.mockResolvedValueOnce(preparedApproveTx);

    await runSwapSubmit(buildInput({
      isPreviewFresh: false,
      quoteResult: quote,
      preview,
      tokenIn: usdt,
      tokenOut: bnb,
      requestExecutableQuoteRefresh,
      setStatus,
      submitIntent: 'approve',
      accountProtectionRequired: true,
      accountProtectionReady: false,
      accountProtectionIdentity: 'stale-account-output',
      latestAccountAwareOutputIdentityRef: { current: 'new-account-output' },
      latestSwapAsyncContextRef: {
        current: {
          quoteKey: reverseExecutableQuoteKey,
          tokenInAddress: usdt.address,
          tokenOutAddress: bnb.address,
          account: wallet.account,
        },
      },
    }));

    expect(requestQuoteFromRegistryMock).not.toHaveBeenCalled();
    expect(submitSwapTxMock).not.toHaveBeenCalled();
    expect(prepareRouteFiTransactionMock).toHaveBeenCalledWith(expect.objectContaining({
      client: { id: 'built-in-estimate-client' },
      tx: approvalQuote.approveTx,
    }));
    expect(submitApproveTxMock).toHaveBeenCalledOnce();
    expect(setStatus).toHaveBeenCalledWith('approvalPending');
    expect(setStatus).toHaveBeenLastCalledWith('previewLoading');
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
    expect(refreshApprovedAllowanceFromTxMock).toHaveBeenCalledOnce();
    expect(refreshApprovedAllowanceFromTxMock).toHaveBeenCalledWith(expect.objectContaining({
      client: { id: 'wallet-public-client' },
    }));
  });

  it('submits at most one ordinary approval per attempt before refreshing the quote', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const resetTx = { to: usdt.address, data: '0x0000' as const };
    const targetTx = { to: usdt.address, data: '0xffff' as const };
    const approvalQuote: FinalQuote = {
      finalQuoteId: 'onchain-fixed-route-quote-key',
      needApprove: true,
      approval: approvalMetadata([
        { kind: 'reset', amount: 0n },
        { kind: 'approve', amount: 1n },
      ]),
      approveTx: resetTx,
      approveTxs: [resetTx, targetTx],
      swapTx,
    };
    const requestExecutableQuoteRefresh = vi.fn();
    const setStatus = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(approvalQuote);
    prepareRouteFiTransactionMock
      .mockImplementationOnce(async ({ tx }) => ({ ...tx, gas: '60000' }))
      .mockImplementationOnce(async ({ tx }) => ({ ...tx, gas: '61000' }));

    await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      tokenIn: usdt,
      tokenOut: bnb,
      requestExecutableQuoteRefresh,
      setStatus,
      submitIntent: 'resetApproval',
      latestSwapAsyncContextRef: {
        current: {
          quoteKey: reverseExecutableQuoteKey,
          tokenInAddress: usdt.address,
          tokenOutAddress: bnb.address,
          account: wallet.account,
        },
      },
    }));

    expect(prepareRouteFiTransactionMock.mock.calls.map(([input]) => input.tx)).toEqual([resetTx]);
    expect(submitApproveTxMock).toHaveBeenCalledTimes(1);
    expect(refreshApprovedAllowanceFromTxMock).toHaveBeenCalledTimes(1);
    expect(setStatus).toHaveBeenLastCalledWith('previewLoading');
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
  });

  it('keeps a confirmed approval successful when the same user intent receives a new quote key', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const approvalQuote: FinalQuote = { finalQuoteId: 'onchain-approval', needApprove: true,
      approval: approvalMetadata([{ kind: 'approve', amount: 1n }]),
      approveTx: { to: usdt.address, data: '0x1234' }, swapTx };
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(approvalQuote);
    prepareRouteFiTransactionMock.mockImplementationOnce(async ({ tx }) => tx);
    const input = buildInput({ quoteResult: quote, preview, tokenIn: usdt, tokenOut: bnb, submitIntent: 'approve',
      isSubmitContextCurrent: () => true });
    refreshApprovedAllowanceFromTxMock.mockImplementationOnce(async () => {
      input.latestSwapAsyncContextRef.current.quoteKey = 'refreshed-auto-slippage-quote';
      return { status: 'ready' };
    });

    await runSwapSubmit(input);

    expect(input.setError).not.toHaveBeenCalledWith(expect.stringMatching(/\S/));
    expect(input.setStatus).toHaveBeenLastCalledWith('previewLoading');
    expect(input.quoteActions.invalidateExecution).toHaveBeenCalledOnce();
    expect(submitApproveTxMock).toHaveBeenCalledOnce();expect(submitSwapTxMock).not.toHaveBeenCalled();
  });

  it('does not relabel a successful approval as pending when both post-receipt allowance readers fail', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    buildFinalQuoteForSourceMock.mockResolvedValueOnce({ finalQuoteId: 'onchain-approval', needApprove: true,
      approval: approvalMetadata([{ kind: 'approve', amount: 1n }]),
      approveTx: { to: usdt.address, data: '0x1234' }, swapTx });
    prepareRouteFiTransactionMock.mockImplementationOnce(async ({ tx }) => tx);
    refreshApprovedAllowanceFromTxMock.mockRejectedValueOnce(Error('wallet eth_call unavailable'))
      .mockRejectedValueOnce(Error('public eth_call unavailable'));
    const input = buildInput({ quoteResult: quote, preview, tokenIn: usdt, tokenOut: bnb, submitIntent: 'approve' });

    await runSwapSubmit(input);

    expect(input.setError).not.toHaveBeenCalledWith(expect.stringMatching(/\S/));
    expect(input.setStatus).toHaveBeenLastCalledWith('previewLoading');
    expect(submitApproveTxMock).toHaveBeenCalledOnce();expect(submitSwapTxMock).not.toHaveBeenCalled();
  });

  it.each(['quote-updated', 'allowance-unavailable'] as const)('refreshes standard approval preparation safely after %s', async (change) => {
    const preview: PreviewQuote = { previewQuoteId: 'standard-approval-preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' };
    const quote = v2ChildQuote(reverseExecutableQuoteKey, preview);
    const approvalQuote: FinalQuote = { finalQuoteId: 'standard-approval', needApprove: true,
      approval: approvalMetadata([{ kind: 'approve', amount: 1n }]),
      approveTx: { to: usdt.address, data: '0x1234' }, swapTx };
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(approvalQuote);
    const input = buildInput({ quoteResult: quote, preview, finalQuote: approvalQuote, tokenIn: usdt, tokenOut: bnb,
      status: 'approveReady', submitIntent: 'approve', isSubmitContextCurrent: () => true });
    if (change === 'quote-updated') refreshApprovedAllowanceFromTxMock.mockImplementationOnce(async () => {
      input.latestSwapAsyncContextRef.current.quoteKey = 'updated-standard-quote';return { status: 'ready' };
    });
    else refreshApprovedAllowanceFromTxMock.mockRejectedValueOnce(Error('wallet eth_call unavailable'))
      .mockRejectedValueOnce(Error('public eth_call unavailable'));

    await runSwapSubmit(input);

    expect(input.setError).not.toHaveBeenCalledWith(expect.stringMatching(/\S/));
    expect(input.setStatus).toHaveBeenLastCalledWith('previewLoading');
    expect(input.requestExecutableQuoteRefresh).toHaveBeenCalledOnce();
    expect(input.quoteActions.invalidateExecution).toHaveBeenCalledOnce();
    expect(buildFinalQuoteForSourceMock).toHaveBeenCalledOnce();expect(submitSwapTxMock).not.toHaveBeenCalled();
  });

  it('does not write the old approval quote into a changed user context after its successful receipt', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    buildFinalQuoteForSourceMock.mockResolvedValueOnce({ finalQuoteId: 'onchain-approval', needApprove: true,
      approval: approvalMetadata([{ kind: 'approve', amount: 1n }]),
      approveTx: { to: usdt.address, data: '0x1234' }, swapTx });
    prepareRouteFiTransactionMock.mockImplementationOnce(async ({ tx }) => tx);
    let current = true;
    const input = buildInput({ quoteResult: quote, preview, tokenIn: usdt, tokenOut: bnb, submitIntent: 'approve',
      isSubmitContextCurrent: () => current });
    refreshApprovedAllowanceFromTxMock.mockImplementationOnce(async () => { current = false;return { status: 'ready' }; });

    await runSwapSubmit(input);

    expect(input.setError).not.toHaveBeenCalledWith(expect.stringMatching(/\S/));
    expect(input.quoteActions.invalidateExecution).not.toHaveBeenCalled();
    expect(input.setStatus).not.toHaveBeenCalledWith('previewLoading');
    expect(submitSwapTxMock).not.toHaveBeenCalled();
  });

  it.each(['reverted', 'unavailable'] as const)('retains the real %s approval receipt failure', async (failure) => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    buildFinalQuoteForSourceMock.mockResolvedValueOnce({ finalQuoteId: 'onchain-approval', needApprove: true,
      approval: approvalMetadata([{ kind: 'approve', amount: 1n }]),
      approveTx: { to: usdt.address, data: '0x1234' }, swapTx });
    prepareRouteFiTransactionMock.mockImplementationOnce(async ({ tx }) => tx);
    if (failure === 'reverted') waitForSubmittedTxReceiptMock.mockResolvedValueOnce({ status: 'reverted' });
    else waitForSubmittedTxReceiptMock.mockRejectedValueOnce(Error('receipt unavailable'));
    const input = buildInput({ quoteResult: quote, preview, tokenIn: usdt, tokenOut: bnb, submitIntent: 'approve' });

    await runSwapSubmit(input);

    expect(input.setError).toHaveBeenCalledWith(expect.stringMatching(/\S/));
    expect(input.setStatus).toHaveBeenLastCalledWith(failure === 'reverted' ? 'error' : 'approvalPending');
    expect(input.quoteActions.invalidateExecution).not.toHaveBeenCalled();expect(submitSwapTxMock).not.toHaveBeenCalled();
  });

  it('keeps the reset receipt and refreshes the quote before a second approval attempt', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const resetTx = { to: usdt.address, data: '0x0000' as const };
    const targetTx = { to: usdt.address, data: '0xffff' as const };
    buildFinalQuoteForSourceMock.mockResolvedValueOnce({
      finalQuoteId: 'onchain-fixed-route-quote-key',
      needApprove: true,
      approval: approvalMetadata([
        { kind: 'reset', amount: 0n },
        { kind: 'approve', amount: 1n },
      ]),
      approveTx: resetTx,
      approveTxs: [resetTx, targetTx],
      swapTx,
    });
    prepareRouteFiTransactionMock.mockImplementation(async ({ tx }) => tx);
    submitApproveTxMock
      .mockImplementationOnce(async (_wallet, _finalQuote, waitForReceipt) => {
        const hash = `0x${'1'.repeat(64)}` as const;
        await waitForReceipt(hash);
        return hash;
      })
      .mockRejectedValueOnce({ code: 4001, message: 'User rejected the request.' });
    const setStatus = vi.fn();
    const setError = vi.fn();

    await runSwapSubmit(buildInput({
      quoteResult: quote,
      preview,
      tokenIn: usdt,
      tokenOut: bnb,
      setStatus,
      setError,
      submitIntent: 'resetApproval',
      latestSwapAsyncContextRef: {
        current: {
          quoteKey: reverseExecutableQuoteKey,
          tokenInAddress: usdt.address,
          tokenOutAddress: bnb.address,
          account: wallet.account,
        },
      },
    }));

    expect(refreshApprovedAllowanceFromTxMock).toHaveBeenCalledOnce();
    expect(setStatus).toHaveBeenLastCalledWith('previewLoading');
    expect(setError).not.toHaveBeenCalledWith('用户已取消');
  });

  it('submits a supported atomic batch without estimating gas or refreshing capabilities', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const approvalQuote: FinalQuote = {
      finalQuoteId: 'onchain-fixed-route-quote-key',
      needApprove: true,
      approval: approvalMetadata([{ kind: 'approve', amount: 1n }]),
      approveTx: { to: usdt.address, data: '0x1234' },
      swapTx,
    };
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(approvalQuote);
    submitRouteFiAtomicBatchMock.mockResolvedValueOnce({ batchId: 'batch_1' });

    await runSwapSubmit(buildInput({
      isPreviewFresh: false,
      quoteResult: quote,
      preview,
      batchGasSavingEnabled: true,
      atomicBatchSupported: true,
    }));

    expect(submitRouteFiAtomicBatchMock).toHaveBeenCalledOnce();
    expect(prepareRouteFiTransactionMock).not.toHaveBeenCalled();
    expect(requestQuoteFromRegistryMock).not.toHaveBeenCalled();
  });

  it('enriches a successful atomic swap batch after its wallet confirmation', async () => {
    const preview: PreviewQuote = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT', expectedAmountOut: '1' };
    const quote = routeFiQuote(executableQuoteKey, preview);
    const approvalQuote: FinalQuote = {
      finalQuoteId: 'onchain-fixed-route-quote-key',
      needApprove: true,
      approval: approvalMetadata([{ kind: 'approve', amount: 1n }]),
      approveTx: { to: usdt.address, data: '0x1234' },
      swapTx,
    };
    const txHash = `0x${'9'.repeat(64)}` as const;
    const onTradeRecorded = vi.fn();
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(approvalQuote);
    submitRouteFiAtomicBatchMock.mockResolvedValueOnce({ batchId: 'batch_success' });
    waitForRouteFiAtomicBatchStatusMock.mockResolvedValueOnce({
      state: 'success',
      batchId: 'batch_success',
      txHash,
    });
    resolveConfirmedTradeExecutionPriceMock.mockResolvedValueOnce({
      tokenSymbol: 'USDT',
      side: 'buy',
      priceUsd: 1.001,
    });

    await runSwapSubmit(buildInput({
      isPreviewFresh: false,
      quoteResult: quote,
      preview,
      batchGasSavingEnabled: true,
      atomicBatchSupported: true,
      onTradeRecorded,
    }));

    expect(onTradeRecorded).toHaveBeenCalledWith(expect.objectContaining({
      type: 'batch',
      status: 'success',
      txHash,
    }));
    await vi.waitFor(() => expect(resolveConfirmedTradeExecutionPriceMock).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(onTradeRecorded).toHaveBeenCalledWith(expect.objectContaining({
      type: 'batch',
      status: 'success',
      executionPriceUsd: 1.001,
    })));
  });

  it('keeps an internal trade in preparation until transaction preflight reaches the wallet request', async () => {
    const preview: PreviewQuote = {
      previewQuoteId: 'internal-wallet-request-phase',
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: '100',
    };
    const quote: QuoteResult = { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture', approvalSpender: swapTx.to },
      sourceId: 'unified-v7',
      requestKey: executableQuoteKey,
      inputAmount: '1',
      outputAmount: '100',
      routeLabel: 'FourMeme',
      routeTokens: [fourMemeMain.address, fourMemeRaised.address],
      preview,
      raw: { kind: 'unified-single-plan-v7', approvalSpender: swapTx.to },
    } as QuoteResult;
    const finalQuote: FinalQuote = {
      finalQuoteId: 'internal-wallet-request-final',
      needApprove: false,
      swapTx,
    };
    const setStatus = vi.fn();
    requestQuoteFromRegistryMock.mockResolvedValueOnce(quote);
    buildFinalQuoteForSourceMock.mockResolvedValueOnce(finalQuote);
    submitSwapTxMock.mockImplementationOnce(async (_wallet, _finalQuote, options) => {
      expect(setStatus).not.toHaveBeenCalledWith('swapSubmitting');
      options.onWalletRequest();
      expect(setStatus).toHaveBeenCalledWith('swapSubmitting');
      return `0x${'6'.repeat(64)}`;
    });

    await runSwapSubmit(buildInput({
      activeSwapMode: 'fourmeme',
      finalQuote,
      isPreviewFresh: true,
      preview,
      quoteResult: quote,
      setStatus,
      tokenIn: fourMemeMain,
      tokenOut: fourMemeRaised,
    }));

    expect(requestQuoteFromRegistryMock).not.toHaveBeenCalled();
    expect(submitSwapTxMock).toHaveBeenCalledOnce();
  });
});
