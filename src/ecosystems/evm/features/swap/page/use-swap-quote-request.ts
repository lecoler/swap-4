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
interface SwapQuoteRequestInput extends Pick<SwapRefreshEffectInput,
  | 'quoteActions'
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
  | 'setStatus'
  | 'setReceiveAmount'
  | 'setPayAmount'
  | 'setQuoteBlockingMessage'
> {
  activeAmount: string;
  recipient?: `0x${string}`;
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
    activeAmount, activeSwapMode, chainId, editedSide, recipient,
    exactOutTaxBps, internalIntentKey, internalAggregatorIntent, internalModeKind,
    receiveInputReadonly, quoteRequestSlippageBps, onchainFeeModePolicy, tokenIn,
    tokenOut, v2SelectionRevision, wallet, payAmount,
    receiveAmount, currentQuoteKey, quoteRateRef,
    pendingSwapRefreshRunKeyRef, readinessPrecheckKeyRef, quoteInputBurstRef,
    latestSwapAsyncContextRef, quoteActions, setError, clearQuoteBlockingMessage, setStatus,
    setReceiveAmount, setPayAmount, setQuoteBlockingMessage, setQuoteRefreshRequestRevision,
  } = input;
  useEffect(() => {
    pendingSwapRefreshRunKeyRef.current = '';
    quoteActions.inputChanged();
    // 金额变化只释放 amount-specific 预检运行 key；稳定 allowance readiness 继续按 owner/token/spender 复用。
    readinessPrecheckKeyRef.current = '';
    setError('');
    clearQuoteBlockingMessage();
    if (!tokenIn || !tokenOut) {
      return;
    }
    if (receiveInputReadonly && editedSide === 'receive') {
      setStatus('idle');
      quoteActions.clear('amount');
      setReceiveAmount('');
      return;
    }
    if (!activeAmount || Number(activeAmount) <= 0) {
      quoteInputBurstRef.current = undefined;
      setStatus('idle');
      quoteActions.clear('amount');
      return;
    }
    const feeMode = isStandardOnchainSwapMode(activeSwapMode)
      ? onchainFeeModePolicy?.allowed
        ? onchainFeeModePolicy.feeMode
        : undefined
      : 'FROM_INPUT';
    if (!feeMode) {
      setStatus('quoteUnavailable');
      quoteActions.clear('amount');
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
        recipient,
        internalIntentKey,
      });
    } catch (requestError) {
      setStatus('quoteUnavailable');
      quoteActions.clear('amount');
      setQuoteBlockingMessage(requestError instanceof Error ? requestError.message : t('Enter a valid number'));
      return;
    }
    const quoteKey = buildQuoteCacheKey(request);
    let cancelled = false;
    setStatus('previewLoading');
    const cachedPreview = getCachedPreview(quoteKey);
    quoteActions.request(quoteKey, cachedPreview);
    if (cachedPreview) {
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
      // Auto-slippage/tax can change the key before the old scheduler handle is
      // replaced. Let the refresh effect consume this key after registration.
      pendingSwapRefreshRunKeyRef.current = quoteKey;
      setQuoteRefreshRequestRevision((revision) => revision + 1);
    }, delayDecision.delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (pendingSwapRefreshRunKeyRef.current === quoteKey)
        pendingSwapRefreshRunKeyRef.current = '';
    };
  }, [
    activeAmount,
    recipient,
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
    quoteActions.invalidateExecution();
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
      quoteActions.request(expectedQuoteKey);
    }
    // 通过独立 revision 唤醒稳定注册的报价任务；任务在执行时读取最新状态，
    // 避免状态刷新期间替换 scheduler handle 或重复建立报价周期。
    setQuoteRefreshRequestRevision((revision) => revision + 1);
  }
  return requestExecutableQuoteRefresh;
}
