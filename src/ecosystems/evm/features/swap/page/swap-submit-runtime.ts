import type { Dispatch, StateUpdater } from 'preact/hooks';
import { getChain, ZERO_ADDRESS } from '../../../config/chains';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { GasSpeedOverrides } from '../../../domains/wallet/gas-overrides';
import { switchWalletChain } from '../../../domains/wallet/eip1193';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { SwapApprovalMode } from '../../../domains/wallet/swap-approval-mode';
import { formatOnChainError, isUserRejectedError } from '../../../../../shared/errors/onchain-error';
import { t } from '../../../../../shared/i18n';
import { friendlyError } from '../../../domains/routefi/errors';
import { resolveRouteFiContractError } from '../../../domains/routefi/onchain/contract-error';
import { isRetryableRouteFiRpcError } from '../../../domains/routefi/onchain/rpc-error-policy';
import type { Address, FinalQuote, PreviewQuote, Token } from '../../../domains/routefi/types';
import { getRouteFiOnchainErrorCode } from '../../../domains/routefi/onchain/errors';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import { isUnifiedV7RawQuote } from '../../../domains/unified/core/types';
import { requestQuoteFromRegistry } from '../../../domains/quotes/quote-polling';
import { getNativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { notifyTx, notifyTxSubmitted } from '../../../domains/tx/tx-notifications';
import {
  markSwapAllowanceSnapshotStale,
  refreshSwapAllowanceSnapshot,
} from '../../../domains/wallet/swap-allowance-snapshot';
import { markBalanceStale } from '../../../domains/wallet/balance-readiness';
import type { SwapStatus } from '../tx/swap-status';
import type { EditedSide } from '../core/quote-mode';
import { inferRouteFiQuoteFeeMode, quoteSideFromEditedSide } from '../core/quote-mode';
import { buildQuoteCacheKey, setCachedPreview } from '../quote/quote-cache';
import { buildQuoteRate, type QuoteRate } from '../quote/quote-estimate';
import { buildQuoteRateCacheKey, setCachedQuoteRate } from '../quote/quote-rate-cache';
import { buildPreviewRequest } from '../quote/quote-mapping';
import { buildSwapAsyncContext, sameSwapAsyncContext } from './swap-async-context';
import { nativeWrapRouteFallback, nativeWrapTxTitle } from './swap-native-wrap-helpers';
import { resolveQuoteReadyStatus, toSourceQuoteSide } from './swap-quote-status-helpers';
import { previewInput, previewOutput } from './swap-display-helpers';
import type { InternalPoolKind, InternalQuoteIntent } from '../../../domains/quotes/internal/internal-pool-types';
import {
  isBscInternalAggregatorRawQuote,
  type BscInternalAggregatorIntent,
} from '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-types';
import type { RiskSeverity } from '../../../domains/risk/token-risk';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import { getSwapQuoteRegistry } from './quote-registry-runtime';
import type { SwapAsyncContext } from './swap-page-types';
import { buildExpectedSwapSubmitQuoteKey } from './swap-submit-quote-key';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import {
  HandledRouteFiSubmitError,
  routeFiSpender,
  type SubmittedAllowanceTarget,
} from './swap-routefi-submit-shared';
import {
  type SubmittedTradeSnapshot,
} from './swap-routefi-submit-runtime';
import type { SwapSubmitIntent } from '../tx/swap-submit-attempt';
import { quoteAllowanceSpender } from './swap-allowance-readiness';

function hasContractRevertEvidence(error: unknown, depth = 0): boolean {
  if (!error || depth > 6) return false;
  if (typeof error === 'string') {
    return /execution reverted|reverted with reason|insufficient allowance|insufficient output/i.test(error);
  }
  if (typeof error !== 'object') return false;
  const value = error as Record<string, unknown>;
  return ['message', 'shortMessage', 'details', 'cause', 'error'].some((key) => (
    hasContractRevertEvidence(value[key], depth + 1)
  ));
}

function formatInternalAggregatorExecutionError(error: unknown): string {
  const contractError = resolveRouteFiContractError(error);
  const reason = contractError?.rawReason
    ?? contractError?.code
    ?? formatOnChainError(error);
  return t('{{reason}}, this route is currently unavailable. Switch to another pair and try again.', {
    reason,
  });
}

function isBscInternalAggregatorExecutionRefreshError(error: unknown): boolean {
  return error instanceof Error && [
    'BSC_INTERNAL_AGGREGATOR_CONFIG_CHANGED',
    'BSC_INTERNAL_AGGREGATOR_EXECUTION_IDENTITY_CHANGED',
    'BSC_INTERNAL_AGGREGATOR_PROTECTION_CHANGED',
  ].includes(error.message);
}

let finalQuoteRuntimePromise: Promise<typeof import('./swap-final-quote-runtime')> | undefined;
let tradeExecutionPriceRuntimePromise: Promise<typeof import('./trade-execution-price-runtime')> | undefined;

function loadFinalQuoteRuntime() {
  finalQuoteRuntimePromise ??= import('./swap-final-quote-runtime').catch((error) => {
    finalQuoteRuntimePromise = undefined;
    throw error;
  });
  return finalQuoteRuntimePromise;
}

function loadTradeExecutionPriceRuntime() {
  tradeExecutionPriceRuntimePromise ??= import('./trade-execution-price-runtime').catch((error) => {
    tradeExecutionPriceRuntimePromise = undefined;
    throw error;
  });
  return tradeExecutionPriceRuntimePromise;
}

export interface UseSwapSubmitInput {
  activeSwapMode: SwapMode;
  approvalMode: SwapApprovalMode;
  submitIntent?: SwapSubmitIntent;
  batchGasSavingEnabled: boolean;
  chainId: number;
  currentQuoteKey: string;
  executablePreviewKey: string;
  defaultGasPriceWei?: string;
  gasPriceWei?: string;
  atomicBatchSupported?: boolean;
  routeFiRecipient?: Address;
  routeFiRecipientRequired?: boolean;
  balanceReady?: boolean;
  allowanceReady?: boolean;
  capabilityReady?: boolean;
  gasPriceReady?: boolean;
  gasPriceBlocked?: boolean;
  editedSide: EditedSide;
  finalQuote?: FinalQuote;
  hasActiveAmount: boolean;
  payBalance?: string;
  currentHandlerTaxDetails: HandlerTaxResult | null;
  isPreviewFresh: boolean;
  payAmount: string;
  preview?: PreviewQuote;
  quoteBlockingMessage: string;
  quoteResult?: QuoteResult;
  receiveAmount: string;
  selectedGasSpeed: import('../../../domains/wallet/gas-speed').GasSpeedKey;
  slippageBps: number;
  quoteSlippageBps?: number;
  accountProtectionRequired?: boolean;
  accountProtectionReady?: boolean;
  accountProtectionIdentity?: string;
  accountProtectionSource?: string;
  latestAccountAwareOutputIdentityRef?: { current: string };
  autoSlippageActive?: boolean;
  exactOutTaxBps?: number;
  internalIntent?: InternalQuoteIntent;
  internalAggregatorIntent?: BscInternalAggregatorIntent;
  internalIntentKey?: string;
  selectionPoolKinds?: Record<string, HandlerPoolKind>;
  taxKey?: string;
  status: SwapStatus;
  tokenIn?: Token;
  tokenOut?: Token;
  tokenOutRiskSeverity?: RiskSeverity;
  wallet?: WalletState;
  latestSwapAsyncContextRef: { current: SwapAsyncContext };
  clearQuoteBlockingMessage: () => void;
  recoverHandlerTaxAfterGasFailure?: () => Promise<boolean>;
  routeFiQuoteRecoveryAttempt?: 0 | 1;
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

export type SwapSubmitPreloadMode = 'routefi' | 'standard';

export async function preloadSwapSubmitDependencies(mode: SwapSubmitPreloadMode): Promise<void> {
  const submitRuntimePromise = mode === 'routefi'
    ? import('./swap-routefi-submit-runtime')
    : import('./swap-standard-submit-runtime');
  await Promise.all([
    loadFinalQuoteRuntime(),
    submitRuntimePromise,
    import('../../../domains/wallet/transactions'),
  ]);
}

export type SwapSubmitOutcome = void | 'quote-retry' | 'tax-retry' | 'user-rejected';

export async function runSwapSubmit(input: UseSwapSubmitInput): Promise<SwapSubmitOutcome> {
  const currentGasOverrides = (): GasSpeedOverrides => (
    input.gasPriceWei ? { gasPrice: input.gasPriceWei } : {}
  );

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
    if (allowanceTarget && allowanceTarget.token.toLowerCase() !== ZERO_ADDRESS) {
      markSwapAllowanceSnapshotStale({
        chainId: input.chainId,
        account: activeWallet.account,
        ...allowanceTarget,
      });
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
      if (allowanceTarget
        && allowanceTarget.token.toLowerCase() !== ZERO_ADDRESS) {
        // 终态后 allowance 可能已被消费，或节点才完成状态收敛；后台重读，不阻塞交易反馈。
        void refreshSwapAllowanceSnapshot({
          chainId: input.chainId,
          account: activeWallet.account,
          ...allowanceTarget,
        }).catch(() => undefined);
      }
      onReceiptStatus?.(receiptStatus);
    });
  }

  const buildCurrentPreviewRequest = (user?: `0x${string}`) => {
    if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
    const quoteSide = quoteSideFromEditedSide(input.editedSide);
    const feeMode = input.activeSwapMode === 'routefi'
      ? inferRouteFiQuoteFeeMode(input.chainId, input.tokenIn.address, input.tokenOut.address)
      : 'FROM_INPUT';
    return buildPreviewRequest({
      chainId: input.chainId,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      payAmount: input.payAmount,
      receiveAmount: input.receiveAmount,
      quoteSide,
      slippageBps: input.quoteSlippageBps ?? input.slippageBps,
      feeMode,
      feeConfigVersion: getChain(input.chainId).feeConfigVersion,
      exactOutTaxBps: input.exactOutTaxBps,
      internalIntentKey: input.internalIntentKey,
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
        slippageBps: request.slippageBps,
        feeMode: request.feeMode,
        feeConfigVersion: getChain(input.chainId).feeConfigVersion,
        exactOutTaxBps: input.exactOutTaxBps,
        internalIntent: input.internalIntent,
        internalAggregatorIntent: input.internalAggregatorIntent,
      },
      { requestKey: quoteKey },
    );
    const nextPreview = quoteResult.preview;
    if (!nextPreview) throw new Error(t('Quote preview is unavailable. Please try again.'));
    if (expectedContext && !sameSwapAsyncContext(expectedContext, input.latestSwapAsyncContextRef.current)) {
      throw new Error('ROUTEFI_SUBMIT_CONTEXT_CHANGED');
    }
    setCachedPreview(input.chainId, quoteKey, nextPreview);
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
  let submittedQuoteResult = input.quoteResult;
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

    const enrichConfirmedTradeExecutionPrice = (
      record: TradeRecord,
      snapshot: SubmittedTradeSnapshot,
    ) => {
      if (
        !input.onTradeRecorded
        || record.status !== 'success'
        || (record.type !== 'swap' && record.type !== 'batch')
        || !input.tokenIn
        || !input.tokenOut
        || !record.amountIn
        || !record.amountOut
      ) return;

      const tokenIn = input.tokenIn;
      const tokenOut = input.tokenOut;
      const amountIn = record.amountIn;
      const amountOut = record.amountOut;
      const onTradeRecorded = input.onTradeRecorded;
      const additionalReferenceTokenAddresses = [
        input.internalIntent?.actualRaisedTokenAddress,
        input.internalAggregatorIntent?.actualRaisedTokenAddress,
        snapshot.quoteResult?.internalDetails?.raisedTokenAddress,
      ].filter((address): address is string => Boolean(address));
      void loadTradeExecutionPriceRuntime()
        .then((runtime) => runtime.resolveConfirmedTradeExecutionPrice({
          chainId: input.chainId,
          tokenIn,
          tokenOut,
          amountIn,
          amountOut,
          quoteResult: snapshot.quoteResult,
          selectionPoolKinds: input.selectionPoolKinds,
          additionalReferenceTokenAddresses,
        }))
        .then((executionPrice) => {
          if (!executionPrice) return;
          onTradeRecorded({
            ...record,
            executionPriceTokenSymbol: executionPrice.tokenSymbol,
            executionPriceSide: executionPrice.side,
            executionPriceUsd: executionPrice.priceUsd,
          });
        })
        .catch(() => {
          // 成交价格属于可选展示数据；读取失败不能影响已确认的历史记录。
        });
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
        recipient: input.routeFiRecipient,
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
        recipient: input.routeFiRecipient,
        createdAt,
      };
      input.onTradeRecorded?.(submittedRecord);
      markSwapSubmittedSuccess(activeWallet, swapHash, notification.id, (status) => {
        const settledRecord: TradeRecord = { ...submittedRecord, status };
        input.onTradeRecorded?.(settledRecord);
        if (status === 'success') enrichConfirmedTradeExecutionPrice(settledRecord, snapshot);
      }, input.tokenIn && allowanceSpender
        ? { token: input.tokenIn.address, spender: allowanceSpender }
        : undefined);
    };

    const submitRouteFi = (initialRefreshed: {
      request: ReturnType<typeof buildCurrentPreviewRequest>;
      preview: PreviewQuote;
      quoteResult: QuoteResult;
    }) => import('./swap-routefi-submit-runtime').then(({ runRouteFiSubmitRuntime }) =>
      runRouteFiSubmitRuntime({
        input,
        activeWallet,
        initialRefreshed,
        loadFinalQuoteRuntime,
        submittedDisplayAmounts,
        recordSubmittedTrade,
        enrichConfirmedTradeExecutionPrice,
        markSwapSubmittedSuccess,
      }));

    const routeFiKnown = input.quoteResult?.sourceId === 'routefi'
      || input.finalQuote?.finalQuoteId.startsWith('onchain-');
    if (routeFiKnown) {
      // 精准/重置授权只依赖当前报价给出的 token、spender 与 required amount；
      // account-aware output 是 Swap calldata 的保护证据，不能阻断独立授权 intent。
      const protectionCurrent = (input.submitIntent ?? 'swap') !== 'swap'
        || !input.accountProtectionRequired || (
        input.accountProtectionReady !== false
        && Boolean(input.accountProtectionIdentity)
        && input.latestAccountAwareOutputIdentityRef?.current === input.accountProtectionIdentity
      );
      if (!protectionCurrent) {
        input.setFinalQuote(undefined);
        input.setExecutablePreviewKey('');
        input.setStatus('previewLoading');
        input.requestExecutableQuoteRefresh();
        return;
      }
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
      await submitRouteFi(initialRefreshed);
      return;
    }

    const standardRuntime = await import('./swap-standard-submit-runtime');
    const standardDependencies = {
      input,
      activeWallet,
      currentGasOverrides,
      loadFinalQuoteRuntime,
      recordSubmittedTrade,
      markSwapSubmittedSuccess,
    };
    if (
      standardRuntime.canSubmitExistingBscInternalAggregatorApproval(input)
      && await standardRuntime.runExistingStandardSubmit(standardDependencies)
    ) return;
    if (
      input.activeSwapMode === 'fourmeme'
      || input.activeSwapMode === 'flap'
      || input.activeSwapMode === 'openfour'
    ) {
      const currentInternal = input.isPreviewFresh
        && input.preview
        && input.quoteResult
        && input.quoteResult.sourceId === input.activeSwapMode
        && input.quoteResult.requestKey === input.currentQuoteKey
        && input.executablePreviewKey === input.currentQuoteKey
        && sameSwapAsyncContext(
          buildSwapAsyncContext({
            quoteKey: input.currentQuoteKey,
            tokenIn: input.tokenIn,
            tokenOut: input.tokenOut,
            account: activeWallet.account,
          }),
          input.latestSwapAsyncContextRef.current,
        )
        ? { preview: input.preview, quoteResult: input.quoteResult }
        : undefined;
      // 内盘报价本身已经绑定当前账户和可执行 key 时直接复用。点击交易再重复询价
      // 会把一次可直接 estimateGas 的卖出操作暴露给额外的 RPC 超时窗口。
      const executableInternal = currentInternal ?? await refreshExecutablePreview(activeWallet.account);
      if (executableInternal.quoteResult.sourceId !== input.activeSwapMode) {
        throw new Error('INTERNAL_EXECUTION_IDENTITY_CHANGED');
      }
      submittedQuoteResult = executableInternal.quoteResult;
      await standardRuntime.runQuotedStandardSubmit({
        ...standardDependencies,
        refreshed: {
          preview: executableInternal.preview,
          quoteResult: executableInternal.quoteResult,
        },
      });
      return;
    }
    if (await standardRuntime.runExistingStandardSubmit(standardDependencies)) return;

    const refreshed = input.isPreviewFresh
      ? { request: buildCurrentPreviewRequest(activeWallet.account), preview: input.preview as PreviewQuote, quoteResult: input.quoteResult }
      : await refreshExecutablePreview(activeWallet.account);
    if (!refreshed.quoteResult) throw new Error(t('Quote preview is unavailable. Please try again.'));
    submittedQuoteResult = refreshed.quoteResult;
    if (refreshed.quoteResult.sourceId === 'routefi') {
      await submitRouteFi(refreshed as {
        request: ReturnType<typeof buildCurrentPreviewRequest>;
        preview: PreviewQuote;
        quoteResult: QuoteResult;
      });
      return;
    }
    await standardRuntime.runQuotedStandardSubmit({
      ...standardDependencies,
      refreshed: {
        preview: refreshed.preview,
        quoteResult: refreshed.quoteResult,
      },
    });
  } catch (submitError) {
    if (isUserRejectedError(submitError)) {
      const message = friendlyError(submitError);
      // 所有 EVM 来源共用这一恢复入口。钱包在广播前取消不产生 pending 事实，
      // 也不能先被 RouteFi/RPC 错误分类拦截而留下未释放的 SubmitAttempt。
      input.setStatus('previewReady');
      input.setError(message);
      notifyTx({
        chainId: input.chainId,
        title: t('On-chain Request Failed'),
        description: message,
        status: 'failed',
      });
      return 'user-rejected';
    }
    const routeFiQuoteRecoveryAvailable = submittedQuoteResult?.sourceId === 'routefi'
      && (input.submitIntent ?? 'swap') === 'swap'
      && (input.routeFiQuoteRecoveryAttempt ?? 0) === 0;
    if (
      isBscInternalAggregatorExecutionRefreshError(submitError)
      && isBscInternalAggregatorRawQuote(submittedQuoteResult?.raw)
    ) {
      // identity/protection 变化属于重新获取可执行报价的控制流，不向用户暴露内部错误码。
      // 钱包请求尚未发送或授权已完成时都只刷新 Route，不会自动继续提交交易。
      input.setFinalQuote(undefined);
      input.setExecutablePreviewKey('');
      input.setStatus('previewLoading');
      input.setError('');
      input.requestExecutableQuoteRefresh(input.currentQuoteKey);
      return;
    }
    if (
      routeFiQuoteRecoveryAvailable
      && submitError instanceof Error
      && submitError.message === 'ROUTEFI_ACCOUNT_OUTPUT_STALE'
    ) {
      input.setFinalQuote(undefined);
      input.setExecutablePreviewKey('');
      input.setStatus('previewLoading');
      input.setError('');
      input.requestExecutableQuoteRefresh();
      return 'quote-retry';
    }
    if (submitError instanceof HandledRouteFiSubmitError) {
      if (submitError.message === 'ROUTEFI_APPROVE_REVERTED' && input.wallet && input.tokenIn) {
        const spender = routeFiSpender(input.quoteResult);
        if (spender) {
          markSwapAllowanceSnapshotStale({
            chainId: input.chainId,
            account: input.wallet.account,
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
    // 只认 precheck 的顶层包装，避免把钱包发送阶段的模糊 RPC 错误自动重试成第二次签名。
    const routeFiEstimateGasFailed = typeof submitError === 'object'
      && submitError !== null
      && (submitError as { message?: unknown }).message === 'ROUTEFI_ESTIMATE_GAS_FAILED';
    const unifiedV7EstimateGasFailed = routeFiEstimateGasFailed
      && isUnifiedV7RawQuote(submittedQuoteResult?.raw);
    const allowanceNotReady = routeFiCode === 'ROUTEFI_ALLOWANCE_CHANGED'
      || routeFiCode === 'ROUTEFI_ALLOWANCE_NOT_READY'
      || (submitError instanceof Error && submitError.message === 'SWAP_ALLOWANCE_NOT_READY');
    if (
      !unifiedV7EstimateGasFailed &&
      routeFiQuoteRecoveryAvailable
      && isRetryableRouteFiRpcError(submitError)
      && !hasContractRevertEvidence(submitError)
      && routeFiEstimateGasFailed
    ) {
      input.setFinalQuote(undefined);
      input.setExecutablePreviewKey('');
      input.setStatus('previewLoading');
      input.setError(friendlyError(submitError));
      input.requestExecutableQuoteRefresh();
      return 'quote-retry';
    }
    if (input.gasPriceBlocked) {
      input.setError(t('The configured gas price is below the current network requirement.'));
      return;
    }
    if (
      !unifiedV7EstimateGasFailed &&
      input.recoverHandlerTaxAfterGasFailure &&
      (routeFiCode === 'INSUFFICIENT_OUTPUT' || routeFiCode === 'ROUTEFI_ESTIMATE_GAS_FAILED') &&
      await input.recoverHandlerTaxAfterGasFailure()
    ) {
      return 'tax-retry';
    }
    const contractResolution = routeFiQuoteRecoveryAvailable && !unifiedV7EstimateGasFailed
      && routeFiEstimateGasFailed
      ? resolveRouteFiContractError(submitError)
      : undefined;
    if (contractResolution?.action === 'refresh_quote') {
      input.setFinalQuote(undefined);
      input.setExecutablePreviewKey('');
      input.setStatus('previewLoading');
      input.setError('');
      input.requestExecutableQuoteRefresh(input.currentQuoteKey);
      return 'quote-retry';
    }
    const nativeAllowanceMismatch = input.tokenIn?.address.toLowerCase() === ZERO_ADDRESS
      && (routeFiCode === 'ROUTEFI_ALLOWANCE_CHANGED' || routeFiCode === 'ROUTEFI_ALLOWANCE_NOT_READY');
    const effectiveSubmitError = nativeAllowanceMismatch
      ? new Error('ROUTEFI_FINAL_QUOTE_INVALID')
      : submitError;
    const owner = input.wallet?.account;
    if (owner && input.tokenIn) {
      if (nativeAllowanceMismatch) {
        input.requestExecutableQuoteRefresh();
      } else if (allowanceNotReady) {
        const spender = submittedQuoteResult ? quoteAllowanceSpender(submittedQuoteResult) : undefined;
        if (spender) {
          markSwapAllowanceSnapshotStale({
            chainId: input.chainId,
            account: owner,
            token: input.tokenIn.address,
            spender,
          });
          const aggregatorRaw = submittedQuoteResult?.raw;
          if (isBscInternalAggregatorRawQuote(aggregatorRaw)) {
            const refreshedAllowance = await refreshSwapAllowanceSnapshot({
              chainId: input.chainId,
              account: owner,
              token: input.tokenIn.address,
              spender,
            }).catch(() => undefined);
            if (
              refreshedAllowance?.status === 'ready'
              && refreshedAllowance.allowance >= aggregatorRaw.params.amountIn
            ) {
              const message = formatInternalAggregatorExecutionError(submitError);
              input.setStatus('error');
              input.setError(message);
              notifyTx({
                chainId: input.chainId,
                title: t('On-chain Request Failed'),
                description: message,
                status: 'failed',
              });
              return;
            }
          }
        }
        input.requestExecutableQuoteRefresh();
        input.setError('');
        return;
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
