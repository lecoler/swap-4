import type { Dispatch, StateUpdater } from 'preact/hooks';
import { getChain, ZERO_ADDRESS } from '../../../config/chains';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { GasSpeedOverrides } from '../../../domains/wallet/gas-overrides';
import { resolveGasSpeedOverrides } from '../../../domains/wallet/gas-overrides';
import { switchWalletChain } from '../../../domains/wallet/eip1193';
import { loadAtomicBatchSupport } from '../../../domains/wallet/wallet-capabilities-cache';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { createSelectedWalletPublicClient } from '../../../domains/wallet/wallet-client';
import { formatOnChainError } from '../../../../../shared/errors/onchain-error';
import { t } from '../../../../../shared/i18n';
import { friendlyError } from '../../../domains/routefi/errors';
import type { Address, FinalQuote, PreviewQuote, Token } from '../../../domains/routefi/types';
import type { RouteFiOnchainRawQuote } from '../../../domains/routefi/onchain/types';
import { getRouteFiOnchainErrorCode } from '../../../domains/routefi/onchain/errors';
import {
  isRouteFiEstimateGasFallbackError,
  prepareRouteFiTransaction,
  type RouteFiEstimateGasInput,
  type RouteFiSubmitPublicClient,
} from '../../../domains/routefi/onchain/submit-precheck';
import { submitRouteFiAtomicBatch, waitForRouteFiAtomicBatchStatus } from '../../../domains/routefi/onchain/batch-submit';
import {
  findPendingRouteFiApproval,
  removePendingRouteFiSubmission,
  savePendingRouteFiSubmission,
} from '../../../domains/routefi/onchain/submit-tracking';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import { requestQuoteFromRegistry } from '../../../domains/quotes/quote-polling';
import { getNativeWrapPair } from '../../../domains/tokens/wrapped-native';
import {
  notifyTx,
  notifyTxFailed,
  notifyTxSubmitted,
  notifyTxSuccess,
} from '../../../domains/tx/tx-notifications';
import {
  markAllowanceStale,
  refreshAllowanceReady,
  refreshApprovedAllowanceFromTx,
} from '../../../domains/wallet/allowance-readiness';
import { markBalanceStale } from '../../../domains/wallet/balance-readiness';
import type { SwapStatus } from '../tx/swap-machine';
import type { EditedSide } from '../core/quote-mode';
import { inferRouteFiQuoteFeeMode, quoteSideFromEditedSide } from '../core/quote-mode';
import { buildQuoteCacheKey, setCachedPreview } from '../quote/quote-cache';
import { buildQuoteRate, type QuoteRate } from '../quote/quote-estimate';
import { buildQuoteRateCacheKey, setCachedQuoteRate } from '../quote/quote-rate-cache';
import { buildPreviewRequest } from '../quote/quote-mapping';
import { buildRouteFiRouteCacheContext, claimRouteFiRoute } from '../quote/routefi-route-cache';
import { buildSwapAsyncContext, sameSwapAsyncContext } from './swap-async-context';
import { nativeWrapRouteFallback, nativeWrapTxTitle } from './swap-native-wrap-helpers';
import { resolveQuoteReadyStatus, toSourceQuoteSide } from './swap-quote-status-helpers';
import { previewInput, previewOutput } from './swap-display-helpers';
import type { InternalPoolKind } from '../../../domains/quotes/internal/internal-pool-types';
import type { RiskSeverity } from '../../../domains/risk/token-risk';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import { getSwapQuoteRegistry } from './quote-registry-runtime';
import type { SwapAsyncContext } from './swap-page-types';
import { buildExpectedSwapSubmitQuoteKey } from './swap-submit-quote-key';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import {
  buildNativeMaxGasProfileKey,
  recordNativeMaxObservedGasLimit,
} from '../core/native-max-amount';

let finalQuoteRuntimePromise: Promise<typeof import('./swap-final-quote-runtime')> | undefined;

function loadFinalQuoteRuntime() {
  finalQuoteRuntimePromise ??= import('./swap-final-quote-runtime').catch((error) => {
    finalQuoteRuntimePromise = undefined;
    throw error;
  });
  return finalQuoteRuntimePromise;
}

export interface UseSwapSubmitInput {
  activeSwapMode: SwapMode;
  batchGasSavingEnabled: boolean;
  chainId: number;
  currentQuoteKey: string;
  executablePreviewKey: string;
  defaultGasPriceWei?: string;
  gasPriceWei?: string;
  atomicBatchSupported?: boolean;
  balanceReady?: boolean;
  allowanceReady?: boolean;
  capabilityReady?: boolean;
  gasPriceReady?: boolean;
  editedSide: EditedSide;
  finalQuote?: FinalQuote;
  hasActiveAmount: boolean;
  currentHandlerTaxDetails: HandlerTaxResult | null;
  isPreviewFresh: boolean;
  payAmount: string;
  preview?: PreviewQuote;
  quoteBlockingMessage: string;
  quoteResult?: QuoteResult;
  receiveAmount: string;
  selectedGasSpeed: Parameters<typeof resolveGasSpeedOverrides>[0]['selectedGasSpeed'];
  slippageBps: number;
  taxKey?: string;
  status: SwapStatus;
  tokenIn?: Token;
  tokenOut?: Token;
  tokenOutRiskSeverity?: RiskSeverity;
  wallet?: WalletState;
  latestSwapAsyncContextRef: { current: SwapAsyncContext };
  clearQuoteBlockingMessage: () => void;
  recoverHandlerTaxAfterGasFailure?: () => Promise<boolean>;
  requestExecutableQuoteRefresh: (expectedQuoteKey?: string) => void;
  triggerBalanceRefresh: () => void;
  connectWallet: () => Promise<WalletState>;
  onTradeRecorded?: (record: TradeRecord) => void;
  onWalletChange: (wallet: WalletState) => void;
  triggerPostTxRefresh: (
    wallet: WalletState,
    swapHash?: `0x${string}`,
    notificationId?: string,
    onReceiptStatus?: (status: 'success' | 'failed') => void,
  ) => void;
  setCurrentQuoteKey: Dispatch<StateUpdater<string>>;
  setEditedSide: Dispatch<StateUpdater<EditedSide>>;
  setError: Dispatch<StateUpdater<string>>;
  setEstimatedQuoteActive: Dispatch<StateUpdater<boolean>>;
  setExecutablePreviewKey: Dispatch<StateUpdater<string>>;
  setFinalQuote: Dispatch<StateUpdater<FinalQuote | undefined>>;
  setInternalModeKind: Dispatch<StateUpdater<InternalPoolKind | undefined>>;
  setLastInternalQuoteResult: Dispatch<StateUpdater<QuoteResult | undefined>>;
  setPayAmount: Dispatch<StateUpdater<string>>;
  setPreview: Dispatch<StateUpdater<PreviewQuote | undefined>>;
  setPreviewKey: Dispatch<StateUpdater<string>>;
  setQuoteRate: Dispatch<StateUpdater<QuoteRate | undefined>>;
  setQuoteResult: Dispatch<StateUpdater<QuoteResult | undefined>>;
  setReceiveAmount: Dispatch<StateUpdater<string>>;
  setStatus: Dispatch<StateUpdater<SwapStatus>>;
}

interface SubmittedTradeSnapshot {
  preview?: PreviewQuote;
  quoteResult?: QuoteResult;
  payAmount: string;
  receiveAmount: string;
}

class HandledRouteFiSubmitError extends Error {
  readonly nextStatus: SwapStatus;

  constructor(message: string, nextStatus: SwapStatus) {
    super(message);
    this.name = 'HandledRouteFiSubmitError';
    this.nextStatus = nextStatus;
  }
}

function routeFiTrackingId(kind: 'approval' | 'batch', chainId: number, reference: string): string {
  return `routefi:${kind}:${chainId}:${reference.toLowerCase()}`;
}

function routeFiPublicClient(wallet: WalletState): RouteFiSubmitPublicClient {
  return createSelectedWalletPublicClient(wallet) as unknown as RouteFiSubmitPublicClient;
}

async function estimateRouteFiGasWithPublicFallback(
  chainId: number,
  estimateInput: RouteFiEstimateGasInput,
): Promise<bigint> {
  const [{ createPublicReadEndpointClient }, { getSelectedRpcEndpoints }] = await Promise.all([
    import('../../../domains/rpc/public-read-client'),
    import('../../../domains/rpc/rpc-selector'),
  ]);
  const endpoints = getSelectedRpcEndpoints(chainId)
    .filter((endpoint) => !endpoint.disabled && Boolean(endpoint.url));
  let firstFailure: unknown;
  for (const endpoint of endpoints) {
    try {
      return await createPublicReadEndpointClient(endpoint).estimateGas(estimateInput);
    } catch (error) {
      if (!isRouteFiEstimateGasFallbackError(error)) throw error;
      firstFailure ??= error;
    }
  }
  throw firstFailure ?? new Error(`No RPC endpoint is available for RouteFi gas estimation on chain ${chainId}`);
}

interface SubmittedAllowanceTarget {
  token: Address;
  spender: Address;
}

function routeFiSpender(quote?: QuoteResult): `0x${string}` | undefined {
  const raw = quote?.raw as Partial<RouteFiOnchainRawQuote> | undefined;
  return raw?.config?.enabled ? raw.config.contracts.swapExecutor : undefined;
}

export async function preloadSwapSubmitDependencies(): Promise<void> {
  await Promise.all([
    loadFinalQuoteRuntime(),
    import('../../../domains/wallet/transactions'),
  ]);
}

export async function runSwapSubmit(input: UseSwapSubmitInput): Promise<void | 'tax-retry'> {
  const currentGasOverrides = (): GasSpeedOverrides =>
    resolveGasSpeedOverrides({
      chainId: input.chainId,
      selectedGasSpeed: input.selectedGasSpeed,
      defaultGasPriceWei: input.defaultGasPriceWei,
    });

  function markSwapSubmittedSuccess(
    activeWallet: WalletState,
    swapHash?: `0x${string}`,
    notificationId?: string,
    onReceiptStatus?: (status: 'success' | 'failed') => void,
    allowanceTarget?: SubmittedAllowanceTarget,
  ) {
    for (const token of [input.tokenIn, input.tokenOut]) {
      if (token) markBalanceStale({ chainId: input.chainId, owner: activeWallet.account, token: token.address });
    }
    // 交易已提交后清掉本次输入和过期报价，避免用户误以为还能按过期结果再次提交。
    input.clearQuoteBlockingMessage();
    input.setPayAmount('');
    input.setReceiveAmount('');
    input.setEditedSide('pay');
    input.setPreview(undefined);
    input.setQuoteResult(undefined);
    input.setLastInternalQuoteResult(undefined);
    input.setPreviewKey('');
    input.setExecutablePreviewKey('');
    input.setCurrentQuoteKey('');
    input.setQuoteRate(undefined);
    input.setEstimatedQuoteActive(false);
    input.setFinalQuote(undefined);
    input.setStatus('idle');
    input.triggerPostTxRefresh(activeWallet, swapHash, notificationId, (receiptStatus) => {
      if (receiptStatus === 'success'
        && allowanceTarget
        && allowanceTarget.token.toLowerCase() !== ZERO_ADDRESS) {
        // 成交确认后 allowance 可能被消费；后台失效并重读，不阻塞已完成的交易反馈。
        void refreshAllowanceReady({
          chainId: input.chainId,
          owner: activeWallet.account,
          ...allowanceTarget,
        }).catch(() => undefined);
      }
      onReceiptStatus?.(receiptStatus);
    });
  }

  const buildCurrentPreviewRequest = (user?: `0x${string}`) => {
    if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
    const quoteSide = quoteSideFromEditedSide(input.editedSide);
    return buildPreviewRequest({
      chainId: input.chainId,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      payAmount: input.payAmount,
      receiveAmount: input.receiveAmount,
      quoteSide,
      slippageBps: input.slippageBps,
      feeMode: inferRouteFiQuoteFeeMode(input.chainId, input.tokenIn.address, input.tokenOut.address),
      feeConfigVersion: getChain(input.chainId).feeConfigVersion,
      user,
    });
  };

  const refreshExecutablePreview = async (user?: `0x${string}`, expectedContext?: SwapAsyncContext) => {
    const request = buildCurrentPreviewRequest(user);
    if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
    const quoteKey = buildQuoteCacheKey(request);
    const quoteResult = await requestQuoteFromRegistry(
      getSwapQuoteRegistry(),
      {
        chainId: input.chainId,
        account: user,
        inputToken: input.tokenIn,
        outputToken: input.tokenOut,
        payAmount: input.payAmount,
        receiveAmount: input.receiveAmount,
        quoteSide: toSourceQuoteSide(request.quoteSide),
        slippageBps: input.slippageBps,
        feeMode: request.feeMode,
        feeConfigVersion: getChain(input.chainId).feeConfigVersion,
      },
      { requestKey: quoteKey },
    );
    const nextPreview = quoteResult.preview;
    if (!nextPreview) throw new Error(t('RouteFi did not return a preview quote.'));
    if (expectedContext && !sameSwapAsyncContext(expectedContext, input.latestSwapAsyncContextRef.current)) {
      throw new Error('ROUTEFI_SUBMIT_CONTEXT_CHANGED');
    }
    setCachedPreview(quoteKey, nextPreview);
    input.setPreview(nextPreview);
    input.setQuoteResult(quoteResult);
    input.setLastInternalQuoteResult(quoteResult.internalDetails ? quoteResult : undefined);
    input.setInternalModeKind(quoteResult.internalDetails?.kind);
    input.setPreviewKey(quoteKey);
    input.setExecutablePreviewKey(quoteKey);
    input.setCurrentQuoteKey(quoteKey);
    input.setEstimatedQuoteActive(false);
    const nextRate = buildQuoteRate(request, nextPreview, 'confirmed');
    if (nextRate) {
      setCachedQuoteRate(buildQuoteRateCacheKey(request, quoteResult.sourceId), nextRate);
      input.setQuoteRate(nextRate);
    }
    if (request.quoteSide === 'EXACT_INPUT') input.setReceiveAmount(previewOutput(nextPreview, input.tokenIn, input.tokenOut));
    else input.setPayAmount(previewInput(nextPreview, input.tokenIn, input.tokenOut));
    input.setStatus(resolveQuoteReadyStatus(quoteResult));
    return { request, preview: nextPreview, quoteResult };
  };

  input.setError('');
  if (!input.wallet) {
    try {
      await input.connectWallet();
    } catch (connectError) {
      input.setError(formatOnChainError(connectError, t('Failed to connect wallet')));
    }
    return;
  }
  try {
    let activeWallet = input.wallet;
    if (input.wallet.chainId !== input.chainId) {
      await switchWalletChain(input.wallet.provider, input.chainId);
      activeWallet = { ...input.wallet, chainId: input.chainId };
      input.onWalletChange(activeWallet);
    }
    if (!input.hasActiveAmount) {
      input.setError(t('Enter an amount first.'));
      return;
    }
    if (input.quoteBlockingMessage) {
      return;
    }

    const currentTradeSnapshot = (): SubmittedTradeSnapshot => ({
      preview: input.preview,
      quoteResult: input.quoteResult,
      payAmount: input.payAmount,
      receiveAmount: input.receiveAmount,
    });

    const submittedDisplayAmounts = (snapshot: SubmittedTradeSnapshot) => {
      const exactOutput = snapshot.preview?.quoteSide === 'EXACT_OUTPUT';
      return {
        amountIn: exactOutput
          ? previewInput(snapshot.preview, input.tokenIn, input.tokenOut) || snapshot.payAmount
          : snapshot.payAmount,
        amountOut: exactOutput
          ? snapshot.receiveAmount
          : previewOutput(snapshot.preview, input.tokenIn, input.tokenOut) || snapshot.receiveAmount,
      };
    };

    const recordSubmittedTrade = (
      swapHash: `0x${string}`,
      snapshot = currentTradeSnapshot(),
      allowanceSpender?: Address,
    ) => {
      const submittedNativeWrapPair =
        snapshot.quoteResult?.sourceId === 'native-wrap' && input.tokenIn && input.tokenOut
          ? getNativeWrapPair(input.chainId, input.tokenIn, input.tokenOut)
          : undefined;
      const title = submittedNativeWrapPair ? nativeWrapTxTitle(submittedNativeWrapPair) : t('Swap Transaction');
      const routeLabel = submittedNativeWrapPair
        ? nativeWrapRouteFallback(submittedNativeWrapPair)
        : snapshot.preview?.route?.label ?? snapshot.quoteResult?.routeLabel ?? snapshot.preview?.route?.protocols?.join(', ');
      const { amountIn, amountOut } = submittedDisplayAmounts(snapshot);
      input.setStatus('previewReady');
      const notification = notifyTxSubmitted({
        chainId: input.chainId,
        title,
        description: routeLabel,
        txHash: swapHash,
      });
      const createdAt = Date.now();
      const submittedRecord: TradeRecord = {
        id: `${createdAt}-${swapHash}`,
        chainId: input.chainId,
        wallet: activeWallet.account,
        type: submittedNativeWrapPair?.direction ?? 'swap',
        status: 'submitted',
        title,
        tokenInSymbol: input.tokenIn?.symbol ?? '',
        tokenOutSymbol: input.tokenOut?.symbol ?? '',
        amountIn,
        amountOut,
        routeLabel,
        txHash: swapHash,
        riskSeverity: input.tokenOutRiskSeverity,
        createdAt,
      };
      input.onTradeRecorded?.(submittedRecord);
      markSwapSubmittedSuccess(activeWallet, swapHash, notification.id, (status) => {
        input.onTradeRecorded?.({ ...submittedRecord, status });
      }, input.tokenIn && allowanceSpender
        ? { token: input.tokenIn.address, spender: allowanceSpender }
        : undefined);
    };

    const assertCurrentRouteFiContext = (context: SwapAsyncContext) => {
      if (!sameSwapAsyncContext(context, input.latestSwapAsyncContextRef.current)) {
        throw new Error('ROUTEFI_SUBMIT_CONTEXT_CHANGED');
      }
    };

    const buildRouteFiFinalQuote = async (quoteResult: QuoteResult) => {
      if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
      const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
      return buildFinalQuoteForSource({
        chainId: input.chainId,
        quote: quoteResult,
        inputToken: input.tokenIn,
        outputToken: input.tokenOut,
        account: activeWallet.account,
        baseSlippageBps: input.slippageBps,
        routeFiAllowanceMode: 'cache-only',
      });
    };

    const runRouteFiSubmit = async (initialRefreshed: {
      request: ReturnType<typeof buildCurrentPreviewRequest>;
      preview: PreviewQuote;
      quoteResult: QuoteResult;
    }) => {
      if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
      const submitContext = buildSwapAsyncContext({
        quoteKey: input.currentQuoteKey,
        tokenIn: input.tokenIn,
        tokenOut: input.tokenOut,
        account: activeWallet.account,
      });
      input.setStatus('finalLoading');
      const refreshed = initialRefreshed;
      if (refreshed.quoteResult.sourceId !== 'routefi') throw new Error('ROUTEFI_SOURCE_CHANGED');
      assertCurrentRouteFiContext(submitContext);

      const raw = refreshed.quoteResult.raw as Partial<RouteFiOnchainRawQuote> | undefined;
      const releaseRoute = raw?.quote?.route
        ? claimRouteFiRoute(
            buildRouteFiRouteCacheContext({
              chainId: input.chainId,
              account: activeWallet.account,
              inputToken: input.tokenIn,
              outputToken: input.tokenOut,
              payAmount: input.payAmount,
              receiveAmount: input.receiveAmount,
              quoteSide: toSourceQuoteSide(refreshed.request.quoteSide),
              slippageBps: input.slippageBps,
              feeMode: refreshed.request.feeMode,
              feeConfigVersion: refreshed.request.feeConfigVersion,
            }),
            raw.quote.route,
          )
        : () => undefined;

      try {

      const resolvedFinalQuote = await buildRouteFiFinalQuote(refreshed.quoteResult);
      assertCurrentRouteFiContext(submitContext);
      const submissionSnapshot: SubmittedTradeSnapshot = {
        preview: refreshed.preview,
        quoteResult: refreshed.quoteResult,
        payAmount: input.payAmount,
        receiveAmount: input.receiveAmount,
      };
      input.setFinalQuote(resolvedFinalQuote);

      const rebuildAfterApproval = async () => {
        assertCurrentRouteFiContext(submitContext);
        input.setFinalQuote(undefined);
        input.setExecutablePreviewKey('');
        input.setStatus('previewLoading');
        input.requestExecutableQuoteRefresh();
      };

      if (resolvedFinalQuote.needApprove && resolvedFinalQuote.approveTx) {
        if (input.batchGasSavingEnabled && !input.atomicBatchSupported) {
          throw new Error('ROUTEFI_ATOMIC_BATCH_UNAVAILABLE');
        }
        if (input.batchGasSavingEnabled && input.atomicBatchSupported) {
          assertCurrentRouteFiContext(submitContext);
          input.setStatus('batchSubmitting');
          const { batchId } = await submitRouteFiAtomicBatch(activeWallet, resolvedFinalQuote, {
            capabilityAlreadyRefreshed: true,
          });
          const createdAt = Date.now();
          const id = routeFiTrackingId('batch', input.chainId, batchId);
          const routeLabel = submissionSnapshot.preview?.route?.label
            ?? submissionSnapshot.quoteResult?.routeLabel
            ?? submissionSnapshot.preview?.route?.protocols?.join(', ');
          const { amountIn, amountOut } = submittedDisplayAmounts(submissionSnapshot);
          const record: TradeRecord = {
            id,
            chainId: input.chainId,
            wallet: activeWallet.account,
            type: 'batch',
            status: 'submitted',
            title: t('Batch Transaction'),
            description: batchId,
            batchId,
            tokenInSymbol: input.tokenIn.symbol,
            tokenOutSymbol: input.tokenOut.symbol,
            amountIn,
            amountOut,
            routeLabel,
            riskSeverity: input.tokenOutRiskSeverity,
            createdAt,
          };
          notifyTxSubmitted({
            id,
            chainId: input.chainId,
            title: record.title ?? t('Batch Transaction'),
            description: batchId,
            createdAt,
          });
          input.onTradeRecorded?.(record);
          savePendingRouteFiSubmission({
            kind: 'batch',
            id,
            chainId: input.chainId,
            wallet: activeWallet.account,
            batchId,
            context: {
              tokenInAddress: input.tokenIn.address,
              spender: resolvedFinalQuote.swapTx.to,
            },
            record,
            createdAt,
          });

          const result = await waitForRouteFiAtomicBatchStatus(activeWallet, batchId);
          if (result.state === 'failed') {
            notifyTxFailed(id, result.txHash ? { txHash: result.txHash } : {});
            input.onTradeRecorded?.({ ...record, status: 'failed', txHash: result.txHash });
            removePendingRouteFiSubmission(input.chainId, activeWallet.account, id);
            throw new HandledRouteFiSubmitError('ROUTEFI_ATOMIC_BATCH_FAILED', 'error');
          }
          if (result.state === 'success') {
            notifyTxSuccess(id, { txHash: result.txHash });
            input.onTradeRecorded?.({ ...record, status: 'success', txHash: result.txHash });
            removePendingRouteFiSubmission(input.chainId, activeWallet.account, id);
            markSwapSubmittedSuccess(activeWallet, result.txHash, undefined, undefined, {
              token: input.tokenIn.address,
              spender: resolvedFinalQuote.swapTx.to,
            });
          } else {
            markSwapSubmittedSuccess(activeWallet);
          }
          return;
        }

        const existingApproval = findPendingRouteFiApproval(
          input.chainId,
          activeWallet.account,
          resolvedFinalQuote.approveTx,
        );
        if (existingApproval) {
          notifyTxSubmitted({
            id: existingApproval.id,
            chainId: existingApproval.chainId,
            title: existingApproval.record.title ?? t('Approval Transaction'),
            txHash: existingApproval.txHash,
            createdAt: existingApproval.createdAt,
          });
          input.onTradeRecorded?.(existingApproval.record);
          input.setStatus('approvalPending');
          const { waitForSubmittedTxReceipt } = await import('../../../domains/wallet/transactions');
          let receipt: Awaited<ReturnType<typeof waitForSubmittedTxReceipt>>;
          try {
            receipt = await waitForSubmittedTxReceipt(activeWallet, existingApproval.txHash);
          } catch {
            input.setStatus('approvalPending');
            return;
          }
          if (receipt.status === 'reverted') {
            notifyTxFailed(existingApproval.id);
            input.onTradeRecorded?.({ ...existingApproval.record, status: 'failed' });
            removePendingRouteFiSubmission(input.chainId, activeWallet.account, existingApproval.id);
            throw new HandledRouteFiSubmitError('ROUTEFI_APPROVE_REVERTED', 'error');
          }
          notifyTxSuccess(existingApproval.id);
          input.onTradeRecorded?.({ ...existingApproval.record, status: 'success' });
          await refreshApprovedAllowanceFromTx({
            chainId: input.chainId,
            owner: activeWallet.account,
            approveTx: existingApproval.approveTx,
          });
          removePendingRouteFiSubmission(input.chainId, activeWallet.account, existingApproval.id);
          await rebuildAfterApproval();
          return;
        }

        input.setStatus('approving');
        const preparedApproveTx = await prepareRouteFiTransaction({
          client: routeFiPublicClient(activeWallet),
          account: activeWallet.account,
          tx: resolvedFinalQuote.approveTx,
          gasPriceWei: input.gasPriceWei ?? '',
          fallbackEstimateGas: (estimateInput) =>
            estimateRouteFiGasWithPublicFallback(input.chainId, estimateInput),
        });
        assertCurrentRouteFiContext(submitContext);
        const preparedFinalQuote = { ...resolvedFinalQuote, approveTx: preparedApproveTx };
        const { submitApproveTx, waitForSubmittedTxReceipt } = await import('../../../domains/wallet/transactions');
        assertCurrentRouteFiContext(submitContext);
        await submitApproveTx(activeWallet, preparedFinalQuote, async (approveHash) => {
          const createdAt = Date.now();
          const id = routeFiTrackingId('approval', input.chainId, approveHash);
          const record: TradeRecord = {
            id,
            chainId: input.chainId,
            wallet: activeWallet.account,
            type: 'approve',
            status: 'submitted',
            title: t('Approval Transaction'),
            tokenInSymbol: input.tokenIn?.symbol,
            txHash: approveHash,
            createdAt,
          };
          notifyTxSubmitted({
            id,
            chainId: input.chainId,
            title: record.title ?? t('Approval Transaction'),
            txHash: approveHash,
            createdAt,
          });
          input.onTradeRecorded?.(record);
          savePendingRouteFiSubmission({
            kind: 'approval',
            id,
            chainId: input.chainId,
            wallet: activeWallet.account,
            txHash: approveHash,
            approveTx: preparedApproveTx,
            context: {
              quoteKey: submitContext.quoteKey,
              tokenInAddress: input.tokenIn!.address,
              tokenOutAddress: input.tokenOut!.address,
            },
            record,
            createdAt,
          });
          try {
            const receipt = await waitForSubmittedTxReceipt(activeWallet, approveHash);
            if (receipt.status === 'reverted') {
              notifyTxFailed(id);
              input.onTradeRecorded?.({ ...record, status: 'failed' });
              removePendingRouteFiSubmission(input.chainId, activeWallet.account, id);
              throw new HandledRouteFiSubmitError('ROUTEFI_APPROVE_REVERTED', 'error');
            }
            notifyTxSuccess(id);
            input.onTradeRecorded?.({ ...record, status: 'success' });
            await refreshApprovedAllowanceFromTx({
              chainId: input.chainId,
              owner: activeWallet.account,
              approveTx: preparedApproveTx,
            });
            removePendingRouteFiSubmission(input.chainId, activeWallet.account, id);
          } catch (receiptError) {
            if (receiptError instanceof HandledRouteFiSubmitError) throw receiptError;
            throw new HandledRouteFiSubmitError('ROUTEFI_APPROVE_STATUS_UNKNOWN', 'approvalPending');
          }
        });
        await rebuildAfterApproval();
        return;
      }

      input.setStatus('swapSubmitting');
      const preparedSwapTx = await prepareRouteFiTransaction({
        client: routeFiPublicClient(activeWallet),
        account: activeWallet.account,
        tx: resolvedFinalQuote.swapTx,
        gasPriceWei: input.gasPriceWei ?? '',
        fallbackEstimateGas: (estimateInput) =>
          estimateRouteFiGasWithPublicFallback(input.chainId, estimateInput),
      });
      assertCurrentRouteFiContext(submitContext);
      if (input.tokenIn.address.toLowerCase() === ZERO_ADDRESS && preparedSwapTx.gas) {
        recordNativeMaxObservedGasLimit({
          profileKey: buildNativeMaxGasProfileKey({
            chainId: input.chainId,
            mode: 'routefi',
            tokenIn: input.tokenIn,
            tokenOut: input.tokenOut,
            quoteResult: refreshed.quoteResult,
          }),
          gasLimit: BigInt(preparedSwapTx.gas),
        });
      }
      const { submitSwapTx } = await import('../../../domains/wallet/transactions');
      assertCurrentRouteFiContext(submitContext);
      const swapHash = await submitSwapTx(activeWallet, { ...resolvedFinalQuote, swapTx: preparedSwapTx });
      recordSubmittedTrade(swapHash, submissionSnapshot, resolvedFinalQuote.swapTx.to);
      } finally {
        releaseRoute();
      }
    };

    const routeFiKnown = input.quoteResult?.sourceId === 'routefi'
      || input.finalQuote?.finalQuoteId.startsWith('onchain-');
    if (routeFiKnown) {
      const expectedQuoteKey = buildExpectedSwapSubmitQuoteKey(input);
      const initialRefreshed = Boolean(expectedQuoteKey)
        && input.currentQuoteKey === expectedQuoteKey
        && input.executablePreviewKey === expectedQuoteKey
        && input.preview
        && input.quoteResult
        && input.quoteResult.requestKey === expectedQuoteKey
        ? {
            request: buildCurrentPreviewRequest(activeWallet.account),
            preview: input.preview,
            quoteResult: input.quoteResult,
          }
        : undefined;
      if (!initialRefreshed) {
        input.setExecutablePreviewKey('');
        input.setStatus('previewLoading');
        input.requestExecutableQuoteRefresh(expectedQuoteKey);
        return;
      }
      await runRouteFiSubmit(initialRefreshed);
      return;
    }

    if (input.status === 'approveReady' && input.finalQuote) {
      const approveContext = buildSwapAsyncContext({
        quoteKey: input.currentQuoteKey,
        tokenIn: input.tokenIn,
        tokenOut: input.tokenOut,
        account: activeWallet.account,
      });
      input.setStatus('approving');
      const { submitApproveTx } = await import('../../../domains/wallet/transactions');
      const approveHash = await submitApproveTx(activeWallet, input.finalQuote, undefined, { gasOverrides: currentGasOverrides() });
      if (approveHash) {
        const title = t('Approval Transaction');
        notifyTx({
          chainId: input.chainId,
          title,
          txHash: approveHash,
          status: 'success',
        });
        input.onTradeRecorded?.({
          id: `${Date.now()}-${approveHash}`,
          chainId: input.chainId,
          wallet: activeWallet.account,
          type: 'approve',
          status: 'success',
          title,
          txHash: approveHash,
          createdAt: Date.now(),
        });
      }
      await refreshApprovedAllowanceFromTx({
        chainId: input.chainId,
        owner: activeWallet.account,
        approveTx: input.finalQuote.approveTx,
      });
      if (!sameSwapAsyncContext(approveContext, input.latestSwapAsyncContextRef.current)) {
        // approve 已确认时始终刷新 allowance 缓存；仅阻止过期结果覆盖新的报价状态。
        return;
      }
      const { approveTx: _approvedTx, ...approvedFinalQuote } = input.finalQuote;
      let nextFinalQuote: FinalQuote = { ...approvedFinalQuote, needApprove: false };
      if (input.quoteResult && input.tokenIn && input.tokenOut) {
        try {
          const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
          const recheckedFinalQuote = await buildFinalQuoteForSource({
            chainId: input.chainId,
            quote: input.quoteResult,
            inputToken: input.tokenIn,
            outputToken: input.tokenOut,
            account: activeWallet.account,
          });
          if (recheckedFinalQuote && !recheckedFinalQuote.needApprove) {
            nextFinalQuote = recheckedFinalQuote;
          }
        } catch {
          // approve receipt 已确认；allowance 复查失败时沿用去掉 approve 的 swapTx，避免要求用户重复授权。
        }
      }
      if (!sameSwapAsyncContext(approveContext, input.latestSwapAsyncContextRef.current)) {
        // allowance 复查期间也可能发生输入变化，写回前必须再校验一次上下文。
        return;
      }
      input.setFinalQuote(nextFinalQuote);
      input.setStatus('readyToSwap');
      return;
    }

    if (input.status === 'readyToSwap' && input.finalQuote) {
      input.setStatus('swapSubmitting');
      const { submitSwapTx } = await import('../../../domains/wallet/transactions');
      const swapHash = await submitSwapTx(activeWallet, input.finalQuote, { gasOverrides: currentGasOverrides() });
      recordSubmittedTrade(swapHash, undefined, input.finalQuote.swapTx.to);
      return;
    }

    input.setStatus('finalLoading');
    const refreshed = input.isPreviewFresh
      ? { request: buildCurrentPreviewRequest(activeWallet.account), preview: input.preview as PreviewQuote, quoteResult: input.quoteResult }
      : await refreshExecutablePreview(activeWallet.account);
    if (!refreshed.quoteResult) throw new Error(t('RouteFi did not return a preview quote.'));
    if (refreshed.quoteResult.sourceId === 'routefi') {
      await runRouteFiSubmit(refreshed as { request: ReturnType<typeof buildCurrentPreviewRequest>; preview: PreviewQuote; quoteResult: QuoteResult });
      return;
    }
    let nextFinal = input.finalQuote;
    if (!nextFinal) {
      if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
      const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
      nextFinal = await buildFinalQuoteForSource({
        chainId: input.chainId,
        quote: refreshed.quoteResult as QuoteResult,
        inputToken: input.tokenIn,
        outputToken: input.tokenOut,
        account: activeWallet.account,
      });
    }
    if (!nextFinal) throw new Error(t('RouteFi did not return a preview quote.'));
    const resolvedFinalQuote = nextFinal;
    const submissionSnapshot: SubmittedTradeSnapshot = {
      preview: refreshed.preview,
      quoteResult: refreshed.quoteResult,
      payAmount: input.payAmount,
      receiveAmount: input.receiveAmount,
    };
    input.setFinalQuote(resolvedFinalQuote);

    if (resolvedFinalQuote.needApprove) {
      if (input.batchGasSavingEnabled) {
        const batchSupported = await loadAtomicBatchSupport(activeWallet);
        if (batchSupported) {
          input.setStatus('batchSubmitting');
          const { submitBatchedFinalQuote } = await import('../../../domains/wallet/transactions');
          const result = await submitBatchedFinalQuote(activeWallet, resolvedFinalQuote, { gasOverrides: currentGasOverrides() });
          if (result.swapHash) recordSubmittedTrade(result.swapHash, submissionSnapshot, resolvedFinalQuote.swapTx.to);
          else {
            const title = t('Batch Transaction');
            notifyTxSubmitted({
              chainId: input.chainId,
              title,
              description: result.batchId,
            });
            input.onTradeRecorded?.({
              id: `${Date.now()}-${result.batchId}`,
              chainId: input.chainId,
              wallet: activeWallet.account,
              type: 'batch',
              status: 'submitted',
              title,
              description: result.batchId,
              createdAt: Date.now(),
            });
            markSwapSubmittedSuccess(activeWallet, result.swapHash, undefined, undefined, input.tokenIn
              ? { token: input.tokenIn.address, spender: resolvedFinalQuote.swapTx.to }
              : undefined);
          }
          return;
        }
      }
      input.setStatus('approveReady');
      return;
    }

    input.setStatus('swapSubmitting');
    const { submitSwapTx } = await import('../../../domains/wallet/transactions');
    const swapHash = await submitSwapTx(activeWallet, resolvedFinalQuote, { gasOverrides: currentGasOverrides() });
    recordSubmittedTrade(swapHash, submissionSnapshot, resolvedFinalQuote.swapTx.to);
  } catch (submitError) {
    if (submitError instanceof HandledRouteFiSubmitError) {
      if (submitError.message === 'ROUTEFI_APPROVE_REVERTED' && input.wallet && input.tokenIn) {
        const spender = routeFiSpender(input.quoteResult);
        if (spender) {
          markAllowanceStale({
            chainId: input.chainId,
            owner: input.wallet.account,
            token: input.tokenIn.address,
            spender,
          });
        }
        input.requestExecutableQuoteRefresh();
      }
      const message = friendlyError(submitError);
      input.setStatus(submitError.nextStatus);
      input.setError(message);
      return;
    }
    const routeFiCode = getRouteFiOnchainErrorCode(submitError);
    if (
      input.recoverHandlerTaxAfterGasFailure &&
      (routeFiCode === 'INSUFFICIENT_OUTPUT' || routeFiCode === 'ROUTEFI_ESTIMATE_GAS_FAILED') &&
      await input.recoverHandlerTaxAfterGasFailure()
    ) {
      return 'tax-retry';
    }
    const nativeAllowanceMismatch = input.tokenIn?.address.toLowerCase() === ZERO_ADDRESS
      && (routeFiCode === 'ROUTEFI_ALLOWANCE_CHANGED' || routeFiCode === 'ROUTEFI_ALLOWANCE_NOT_READY');
    const effectiveSubmitError = nativeAllowanceMismatch
      ? new Error('ROUTEFI_ESTIMATE_GAS_FAILED')
      : submitError;
    const owner = input.wallet?.account;
    if (owner && input.tokenIn) {
      if (nativeAllowanceMismatch) {
        input.requestExecutableQuoteRefresh();
      } else if (routeFiCode === 'ROUTEFI_ALLOWANCE_CHANGED' || routeFiCode === 'ROUTEFI_ALLOWANCE_NOT_READY') {
        const spender = routeFiSpender(input.quoteResult);
        if (spender) {
          markAllowanceStale({
            chainId: input.chainId,
            owner,
            token: input.tokenIn.address,
            spender,
          });
        }
        input.requestExecutableQuoteRefresh();
      } else if (
        routeFiCode === 'ROUTEFI_INSUFFICIENT_TOKEN_BALANCE'
        || routeFiCode === 'ROUTEFI_INSUFFICIENT_GAS_BALANCE'
      ) {
        markBalanceStale({ chainId: input.chainId, owner, token: input.tokenIn.address });
        input.triggerBalanceRefresh();
      } else if (routeFiCode === 'INSUFFICIENT_OUTPUT') {
        input.requestExecutableQuoteRefresh();
      }
    }
    const message = friendlyError(effectiveSubmitError);
    input.setStatus('error');
    input.setError(message);
    notifyTx({
      chainId: input.chainId,
      title: t('On-chain Request Failed'),
      description: message,
      status: 'failed',
    });
  }
}
