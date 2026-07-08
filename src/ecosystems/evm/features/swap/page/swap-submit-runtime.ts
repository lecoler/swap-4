import type { Dispatch, StateUpdater } from 'preact/hooks';
import { getChain } from '../../../config/chains';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { GasSpeedOverrides } from '../../../domains/wallet/gas-overrides';
import { resolveGasSpeedOverrides } from '../../../domains/wallet/gas-overrides';
import { switchWalletChain } from '../../../domains/wallet/eip1193';
import { loadAtomicBatchSupport } from '../../../domains/wallet/wallet-capabilities-cache';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { formatOnChainError } from '../../../../../shared/errors/onchain-error';
import { t } from '../../../../../shared/i18n';
import { friendlyError } from '../../../domains/routefi/errors';
import type { RouteFiExecutionMode } from '../../../domains/routefi/onchain/final-quote';
import type { FinalQuote, PreviewQuote, Token } from '../../../domains/routefi/types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import { requestQuoteFromRegistry } from '../../../domains/quotes/quote-polling';
import { getNativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { notifyTx, notifyTxSubmitted } from '../../../domains/tx/tx-notifications';
import { writeApprovedAllowanceFromTx } from '../../../domains/wallet/allowance-readiness';
import type { SwapStatus } from '../tx/swap-machine';
import type { EditedSide } from '../core/quote-mode';
import { quoteSideFromEditedSide } from '../core/quote-mode';
import { buildQuoteCacheKey, setCachedPreview } from '../quote/quote-cache';
import { buildQuoteRate, type QuoteRate } from '../quote/quote-estimate';
import { buildPreviewRequest } from '../quote/quote-mapping';
import { buildSwapAsyncContext, sameSwapAsyncContext } from './swap-async-context';
import { nativeWrapRouteFallback, nativeWrapTxTitle } from './swap-native-wrap-helpers';
import { resolveQuoteReadyStatus, toSourceQuoteSide } from './swap-quote-status-helpers';
import { previewInput, previewOutput } from './swap-display-helpers';
import type { InternalPoolKind } from '../../../domains/quotes/internal/internal-pool-types';
import type { RiskSeverity } from '../../../domains/risk/token-risk';
import { getSwapQuoteRegistry } from './quote-registry-runtime';
import type { SwapAsyncContext } from './swap-page-types';

let finalQuoteRuntimePromise: Promise<typeof import('./swap-final-quote-runtime')> | undefined;

function loadFinalQuoteRuntime() {
  finalQuoteRuntimePromise ??= import('./swap-final-quote-runtime').catch((error) => {
    finalQuoteRuntimePromise = undefined;
    throw error;
  });
  return finalQuoteRuntimePromise;
}

export interface UseSwapSubmitInput {
  batchGasSavingEnabled: boolean;
  chainId: number;
  currentQuoteKey: string;
  defaultGasPriceWei?: string;
  editedSide: EditedSide;
  finalQuote?: FinalQuote;
  hasActiveAmount: boolean;
  isPreviewFresh: boolean;
  payAmount: string;
  preview?: PreviewQuote;
  quoteBlockingMessage: string;
  quoteResult?: QuoteResult;
  receiveAmount: string;
  routeFiExecutionMode: RouteFiExecutionMode;
  selectedGasSpeed: Parameters<typeof resolveGasSpeedOverrides>[0]['selectedGasSpeed'];
  slippageBps: number;
  status: SwapStatus;
  tokenIn?: Token;
  tokenOut?: Token;
  tokenOutRiskSeverity?: RiskSeverity;
  wallet?: WalletState;
  latestSwapAsyncContextRef: { current: SwapAsyncContext };
  clearQuoteBlockingMessage: () => void;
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

export async function runSwapSubmit(input: UseSwapSubmitInput): Promise<void> {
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
  ) {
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
    input.triggerPostTxRefresh(activeWallet, swapHash, notificationId, onReceiptStatus);
  }

  const buildCurrentPreviewRequest = (user?: `0x${string}`) => {
    if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
    return buildPreviewRequest({
      chainId: input.chainId,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      payAmount: input.payAmount,
      receiveAmount: input.receiveAmount,
      quoteSide: quoteSideFromEditedSide(input.editedSide),
      slippageBps: input.slippageBps,
      feeMode: 'FROM_INPUT',
      feeConfigVersion: getChain(input.chainId).feeConfigVersion,
      user,
    });
  };

  const refreshExecutablePreview = async (user?: `0x${string}`) => {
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
        feeMode: 'FROM_INPUT',
        feeConfigVersion: getChain(input.chainId).feeConfigVersion,
      },
      { requestKey: quoteKey },
    );
    const nextPreview = quoteResult.preview;
    if (!nextPreview) throw new Error(t('RouteFi did not return a preview quote.'));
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
    if (nextRate) input.setQuoteRate(nextRate);
    if (request.quoteSide === 'EXACT_INPUT') input.setReceiveAmount(previewOutput(nextPreview, input.tokenOut));
    else input.setPayAmount(previewInput(nextPreview, input.tokenIn));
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

    const recordSubmittedTrade = (swapHash: `0x${string}`, snapshot = currentTradeSnapshot()) => {
      const submittedNativeWrapPair =
        snapshot.quoteResult?.sourceId === 'native-wrap' && input.tokenIn && input.tokenOut
          ? getNativeWrapPair(input.chainId, input.tokenIn, input.tokenOut)
          : undefined;
      const title = submittedNativeWrapPair ? nativeWrapTxTitle(submittedNativeWrapPair) : t('Swap Transaction');
      const routeLabel = submittedNativeWrapPair
        ? nativeWrapRouteFallback(submittedNativeWrapPair)
        : snapshot.preview?.route?.label ?? snapshot.quoteResult?.routeLabel ?? snapshot.preview?.route?.protocols?.join(', ');
      const amountIn = previewInput(snapshot.preview, input.tokenIn) || snapshot.payAmount;
      const amountOut = previewOutput(snapshot.preview, input.tokenOut) || snapshot.receiveAmount;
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
      });
    };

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
      if (!sameSwapAsyncContext(approveContext, input.latestSwapAsyncContextRef.current)) {
        // 用户在 approve 等待期间切换了金额/代币/钱包，过期授权结果不能覆盖新的报价状态。
        return;
      }
      writeApprovedAllowanceFromTx({
        chainId: input.chainId,
        owner: activeWallet.account,
        approveTx: input.finalQuote.approveTx,
      });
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
            routeFiExecutionMode: input.routeFiExecutionMode,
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
      recordSubmittedTrade(swapHash);
      return;
    }

    input.setStatus('finalLoading');
    const refreshed = input.isPreviewFresh
      ? { request: buildCurrentPreviewRequest(activeWallet.account), preview: input.preview as PreviewQuote, quoteResult: input.quoteResult }
      : await refreshExecutablePreview(activeWallet.account);
    if (!refreshed.quoteResult) throw new Error(t('RouteFi did not return a preview quote.'));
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
        routeFiExecutionMode: input.routeFiExecutionMode,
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
          if (result.swapHash) recordSubmittedTrade(result.swapHash, submissionSnapshot);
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
            markSwapSubmittedSuccess(activeWallet, result.swapHash);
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
    recordSubmittedTrade(swapHash, submissionSnapshot);
  } catch (submitError) {
    const message = friendlyError(submitError);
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
