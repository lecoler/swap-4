import { useEffect, type StateUpdater } from 'preact/hooks';
import { t } from '../../../../../shared/i18n';
import { getChain } from '../../../config/chains';
import { type InternalPoolKind } from '../../../domains/quotes/internal/internal-pool-types';
import { isQuoteRateUsable, type QuoteRate } from '../../../domains/quotes/quote-estimate';
import { quoteSideFromEditedSide, resolveOnchainQuoteFeeModePolicy, type EditedSide } from '../core/quote-mode';
import { isStandardOnchainSwapMode } from '../orchestration/local-selection';
import { buildQuoteCacheKey, getCachedPreview } from '../quote/quote-cache';
import { buildPreviewRequest } from '../quote/quote-mapping';
import { resolveQuoteRequestDelay, type QuoteInputBurstState } from '../quote/quote-request-policy';
import { buildSwapAsyncContext } from './swap-async-context';
import { previewInput, previewOutput } from './swap-display-helpers';
import type { SwapRefreshEffectInput } from './swap-refresh-types';
import { preloadSwapRefreshRuntime } from './use-swap-refresh-effect';
interface SwapQuoteRequestInput extends Pick<SwapRefreshEffectInput,
  | 'activeSwapMode'
  | 'chainId'
  | 'tokenIn'
  | 'tokenOut'
  | 'wallet'
  | 'quoteResult'
  | 'currentQuoteKey'
  | 'pendingSwapRefreshRunKeyRef'
  | 'readinessPrecheckKeyRef'
  | 'swapRefreshHandleRef'
  | 'latestSwapAsyncContextRef'
  | 'setFinalQuote'
  | 'setExecutablePreviewKey'
  | 'setQuoteResult'
  | 'setStatus'
  | 'setPreview'
  | 'setReceiveAmount'
  | 'setPayAmount'
  | 'setEstimatedQuoteActive'
  | 'setPreviewKey'
  | 'setCurrentQuoteKey'
  | 'setQuoteBlockingMessage'
> {
  activeAmount: string;
  editedSide: EditedSide;
  exactOutTaxBps?: number;
  internalIntentKey?: string;
  internalAggregatorIntent?: import('../../../domains/quotes/quote-source').QuoteRequestContext['internalAggregatorIntent'];
  internalModeKind?: InternalPoolKind;
  receiveInputReadonly: boolean;
  quoteRequestSlippageBps: number;
  onchainFeeModePolicy?: ReturnType<typeof resolveOnchainQuoteFeeModePolicy>;
  v2SelectionRevision: number;
  payAmount: string;
  receiveAmount: string;
  quoteRateRef: {
    current: QuoteRate | undefined;
  };
  quoteInputBurstRef: {
    current: QuoteInputBurstState | undefined;
  };
  setError: (value: string) => void;
  clearQuoteBlockingMessage: () => void;
  setQuoteRefreshRequestRevision: (value: StateUpdater<number>) => void;
}
/** Owns request identity, execution invalidation, debounce and scheduler wakeups.
 * Display snapshots remain usable only under the existing hard-expiry policy;
 * final transaction construction and submission are owned by their controllers.
 */
export function useSwapQuoteRequest(input: SwapQuoteRequestInput) {
  const {
    activeAmount, activeSwapMode, chainId, editedSide,
    exactOutTaxBps, internalIntentKey, internalAggregatorIntent, internalModeKind,
    receiveInputReadonly, quoteRequestSlippageBps, onchainFeeModePolicy, tokenIn,
    tokenOut, v2SelectionRevision, wallet, payAmount,
    receiveAmount, quoteResult, currentQuoteKey, quoteRateRef,
    pendingSwapRefreshRunKeyRef, readinessPrecheckKeyRef, quoteInputBurstRef, swapRefreshHandleRef,
    latestSwapAsyncContextRef, setFinalQuote, setExecutablePreviewKey, setError,
    clearQuoteBlockingMessage, setQuoteResult, setStatus, setPreview,
    setReceiveAmount, setPayAmount, setEstimatedQuoteActive, setPreviewKey,
    setCurrentQuoteKey, setQuoteBlockingMessage, setQuoteRefreshRequestRevision,
  } = input;
  useEffect(() => {
    const previousQuoteResult = quoteResult;
    pendingSwapRefreshRunKeyRef.current = '';
    setFinalQuote(undefined);
    // 金额变化只释放 amount-specific 预检运行 key；稳定 allowance readiness 继续按 owner/token/spender 复用。
    readinessPrecheckKeyRef.current = '';
    setExecutablePreviewKey('');
    setError('');
    clearQuoteBlockingMessage();
    setQuoteResult(undefined);
    if (!tokenIn || !tokenOut) {
      return;
    }
    if (receiveInputReadonly && editedSide === 'receive') {
      setStatus('idle');
      setPreview(undefined);
      setReceiveAmount('');
      setEstimatedQuoteActive(false);
      return;
    }
    if (!activeAmount || Number(activeAmount) <= 0) {
      quoteInputBurstRef.current = undefined;
      setStatus('idle');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setEstimatedQuoteActive(false);
      return;
    }
    const feeMode = isStandardOnchainSwapMode(activeSwapMode)
      ? onchainFeeModePolicy?.allowed
        ? onchainFeeModePolicy.feeMode
        : undefined
      : 'FROM_INPUT';
    if (!feeMode) {
      setStatus('quoteUnavailable');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setEstimatedQuoteActive(false);
      setQuoteBlockingMessage(t('At least one side of the trading pair must be a common token.'));
      return;
    }
    const quoteSide = quoteSideFromEditedSide(editedSide);
    let request;
    try {
      request = buildPreviewRequest({
        chainId,
        tokenIn,
        tokenOut,
        payAmount,
        receiveAmount,
        quoteSide,
        slippageBps: quoteRequestSlippageBps,
        feeMode,
        feeConfigVersion: getChain(chainId).feeConfigVersion,
        exactOutTaxBps,
        internalIntentKey,
      });
    } catch (requestError) {
      setStatus('quoteUnavailable');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setEstimatedQuoteActive(false);
      setQuoteBlockingMessage(requestError instanceof Error ? requestError.message : t('Enter a valid number'));
      return;
    }
    const quoteKey = buildQuoteCacheKey(request);
    setCurrentQuoteKey(quoteKey);
    const projectionCandidate = previousQuoteResult?.raw as {
      executionProvider?: string;
      effectiveSlippageBps?: number;
    } | undefined;
    if (internalAggregatorIntent
      && projectionCandidate?.executionProvider === 'bsc-internal-aggregator-v1'
      && projectionCandidate.effectiveSlippageBps !== quoteRequestSlippageBps) {
      let cancelled = false;
      const refreshAfterProjectionFailure = () => {
        if (!cancelled)
          requestExecutableQuoteRefresh(quoteKey);
      };
      void preloadSwapRefreshRuntime()
        .then(({ reprojectFreshBscInternalAggregatorQuote }) => {
        if (cancelled)
          return;
        const locallyReprojected = reprojectFreshBscInternalAggregatorQuote({
          quote: previousQuoteResult,
          requestKey: quoteKey,
          amountIn: request.amountIn,
          slippageBps: quoteRequestSlippageBps,
          inputTokenAddress: tokenIn.address,
          outputTokenAddress: tokenOut.address,
          account: wallet?.account,
          intent: internalAggregatorIntent,
        });
        if (!locallyReprojected?.preview) {
          refreshAfterProjectionFailure();
          return;
        }
        setQuoteResult(locallyReprojected);
        setPreview(locallyReprojected.preview);
        setPreviewKey(quoteKey);
        setExecutablePreviewKey(quoteKey);
      })
        .catch(refreshAfterProjectionFailure);
      return () => {
        cancelled = true;
      };
    }
    let cancelled = false;
    setStatus('previewLoading');
    const cachedPreview = getCachedPreview(quoteKey);
    if (cachedPreview) {
      setPreview(cachedPreview);
      setPreviewKey(quoteKey);
      if (quoteSide === 'EXACT_INPUT')
        setReceiveAmount(previewOutput(cachedPreview, tokenIn, tokenOut));
      else
        setPayAmount(previewInput(cachedPreview, tokenIn, tokenOut));
    }
    const pairKey = `${chainId}:${tokenIn.address.toLowerCase()}:${tokenOut.address.toLowerCase()}`;
    const delayDecision = resolveQuoteRequestDelay({
      hasUsableRate: isQuoteRateUsable(quoteRateRef.current, {
        chainId,
        tokenIn: tokenIn.address,
        tokenOut: tokenOut.address,
        quoteSide,
      }),
      pairKey,
      now: Date.now(),
      previousBurst: quoteInputBurstRef.current,
    });
    quoteInputBurstRef.current = delayDecision.nextBurst;
    const timeout = window.setTimeout(() => {
      if (cancelled)
        return;
      const handle = swapRefreshHandleRef.current;
      if (handle) {
        handle.runNow();
        return;
      }
      // 极端情况下 effect 注册顺序晚于 debounce，到任务注册后补跑同一个 quote key。
      pendingSwapRefreshRunKeyRef.current = quoteKey;
    }, delayDecision.delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (pendingSwapRefreshRunKeyRef.current === quoteKey)
        pendingSwapRefreshRunKeyRef.current = '';
    };
  }, [
    activeAmount,
    activeSwapMode,
    chainId,
    editedSide,
    exactOutTaxBps,
    internalIntentKey,
    internalAggregatorIntent,
    internalModeKind,
    receiveInputReadonly,
    quoteRequestSlippageBps,
    onchainFeeModePolicy,
    tokenIn,
    tokenOut,
    v2SelectionRevision,
    wallet?.account,
  ]);
  function requestExecutableQuoteRefresh(expectedQuoteKey?: string): void {
    const requestedQuoteKey = expectedQuoteKey || currentQuoteKey;
    readinessPrecheckKeyRef.current = '';
    setFinalQuote(undefined);
    setExecutablePreviewKey('');
    setStatus('previewLoading');
    if (requestedQuoteKey)
      pendingSwapRefreshRunKeyRef.current = requestedQuoteKey;
    if (expectedQuoteKey && expectedQuoteKey !== currentQuoteKey) {
      latestSwapAsyncContextRef.current = buildSwapAsyncContext({
        quoteKey: expectedQuoteKey,
        tokenIn,
        tokenOut,
        account: wallet?.account,
      });
      setCurrentQuoteKey(expectedQuoteKey);
    }
    // 通过独立 revision 唤醒稳定注册的报价任务；任务在执行时读取最新状态，
    // 避免状态刷新期间替换 scheduler handle 或重复建立报价周期。
    setQuoteRefreshRequestRevision((revision) => revision + 1);
  }
  ;
  return requestExecutableQuoteRefresh;
}
