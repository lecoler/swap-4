import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import { logDevEvent } from '../../../../../shared/debug/dev-event-log';
import { t } from '../../../../../shared/i18n';
import { buildQuoteRate } from '../../../domains/quotes/quote-estimate';
import { requestQuoteFromRegistry } from '../../../domains/quotes/quote-polling';
import { type QuoteResult } from '../../../domains/quotes/quote-source';
import { buildSwapQuoteTimingContextKey, recordSwapQuoteTiming } from '../../../domains/quotes/quote-timing';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import { setCachedPreview } from '../quote/quote-cache';
import { isTransientQuoteError } from '../quote/quote-error-policy';
import { buildQuoteRateCacheKey, setCachedQuoteRate } from '../quote/quote-rate-cache';
import { shouldPauseQuoteForSubmitAttempt } from '../tx/swap-submit-attempt';
import { getSwapQuoteRegistry } from './quote-registry-runtime';
import { buildSwapAsyncContext, isAbortError, sameSwapAsyncContext } from './swap-async-context';
import { previewInput, previewOutput } from './swap-display-helpers';
import { resolveQuoteReadyStatus } from './swap-quote-status-helpers';
import { canRefreshSwapQuote, shouldShowSwapQuoteRefreshLoading, shouldUseLegacyInternalAggregate } from './swap-refresh-policy';
import type { SwapRefreshEffectInput, SwapRefreshRuntimeControl } from './swap-refresh-types';
export { reprojectFreshBscInternalAggregatorQuote } from './bsc-internal-aggregator-protection-projection';
export { canRefreshSwapQuote, shouldShowSwapQuoteRefreshLoading, shouldUseLegacyInternalAggregate } from './swap-refresh-policy';
export type { SwapRefreshEffectInput, SwapRefreshRuntimeControl } from './swap-refresh-types';

const loadRouteFiErrorRuntime = /* @__PURE__ */ createLazyModuleLoader(() => import('../../../domains/routefi/errors'));

export async function runSwapPriceRefreshRuntime(input: SwapRefreshEffectInput, control: Pick<SwapRefreshRuntimeControl, 'isStopped'>) {
  const runtime = await import('./swap-price-refresh-runtime');
  if (!control.isStopped()) await runtime.runSwapPriceRefreshRuntime(input, control);
}

export async function runSwapAllowancePeriodicRefresh(input: SwapRefreshEffectInput, control: Pick<SwapRefreshRuntimeControl, 'isStopped'>) {
  const runtime = await import('./swap-price-refresh-runtime');
  if (!control.isStopped()) await runtime.runSwapAllowancePeriodicRefresh(input, control);
}

export async function runSwapRefreshRuntime(
  input: SwapRefreshEffectInput,
  control: SwapRefreshRuntimeControl,
  options: { skipQuote?: boolean; skipReadiness?: boolean } = {},
): Promise<void> {
    const quoteCanRefresh = () => canRefreshSwapQuote(input);

    const isCurrentQuoteContext = (requestKey: string) => sameSwapAsyncContext(
      buildSwapAsyncContext({
        quoteKey: requestKey,
        tokenIn: input.tokenIn,
        tokenOut: input.tokenOut,
        account: input.wallet?.account,
      }),
      input.latestSwapAsyncContextRef.current,
    );

    const applyQuoteRefreshResult = (result: QuoteResult, requestKey: string) => {
      if (
        control.isStopped()
        || result.requestKey !== requestKey
        || !result.preview
        || !isCurrentQuoteContext(requestKey)
      ) return;
      input.setQuoteBlockingMessage('');
      // 后台报价成功只能清理由报价请求自身产生的瞬时错误，不能覆盖用户刚刚
      // 点击交易后得到的 estimateGas / 合约错误。
      input.clearTransientQuoteError();
      setCachedPreview(input.chainId, requestKey, result.preview);
      input.setPreview(result.preview);
      input.setQuoteResult(result);
      input.setLastInternalQuoteResult(result.internalDetails ? result : undefined);
      input.setInternalModeKind(result.internalDetails?.kind);
      input.setPreviewKey(requestKey);
      input.setExecutablePreviewKey(requestKey);
      if (
        !shouldPauseQuoteForSubmitAttempt(input.submitAttemptRef.current.phase)
        && input.latestSwapStatusRef.current !== 'approveReady'
        && input.latestSwapStatusRef.current !== 'approvalPending'
      ) {
        input.setStatus(resolveQuoteReadyStatus(result));
      }
      input.setEstimatedQuoteActive(false);
      if (__DEV_EVENT_LOG__) {
        recordSwapQuoteTiming('quote:displayed', {
          contextKey: buildSwapQuoteTimingContextKey({
            chainId: input.chainId,
            tokenIn: input.tokenIn?.address,
            tokenOut: input.tokenOut?.address,
            quoteSide: input.pollingQuoteContext?.quoteSide,
          }),
          amountKey: requestKey,
          terminal: true,
        });
      }
      if (result.previewRequest) {
        const nextRate = buildQuoteRate(result.previewRequest, result.preview, 'confirmed');
        if (nextRate) {
          setCachedQuoteRate(buildQuoteRateCacheKey(result.previewRequest, result.sourceId), nextRate);
          input.setQuoteRate(nextRate);
        }
      }
      const previewQuoteSide = result.previewRequest?.quoteSide ?? result.preview.quoteSide;
      if (previewQuoteSide === 'EXACT_INPUT') input.setReceiveAmount(previewOutput(result.preview, input.tokenIn, input.tokenOut));
      else input.setPayAmount(previewInput(result.preview, input.tokenIn, input.tokenOut));
    };

    const canResetUnavailableQuote = (requestKey: string): boolean => {
      if (control.isStopped()) return false;
      if (!isCurrentQuoteContext(requestKey)) return false;
      if (shouldPauseQuoteForSubmitAttempt(input.submitAttemptRef.current.phase)) return false;
      if (input.latestSwapStatusRef.current !== 'previewLoading' && input.previewKey === requestKey) return false;
      return true;
    };

    const resetUnavailableQuote = async (quoteError: unknown, requestKey: string) => {
      if (!canResetUnavailableQuote(requestKey)) return;
      let message: string;
      try {
        const { friendlyError } = await loadRouteFiErrorRuntime();
        message = friendlyError(quoteError);
      } catch {
        message = t('Quote failed. Try again later.');
      }
      if (!canResetUnavailableQuote(requestKey)) return;
      if (__DEV_EVENT_LOG__) {
        const { getRouteFiOnchainErrorCode } = await import('../../../domains/routefi/onchain/errors');
        if (!canResetUnavailableQuote(requestKey)) return;
        if (getRouteFiOnchainErrorCode(quoteError) === 'TOKEN_TO_TOKEN_NOT_ALLOWED') {
          logDevEvent(
            'quote',
            'routefi:TOKEN_TO_TOKEN_NOT_ALLOWED',
            () => ({
              code: 'TOKEN_TO_TOKEN_NOT_ALLOWED',
              chainId: input.chainId,
              quoteSide: input.pollingQuoteContext?.quoteSide,
              tokenIn: input.pollingQuoteContext?.inputToken.address ?? input.tokenIn?.address,
              tokenOut: input.pollingQuoteContext?.outputToken.address ?? input.tokenOut?.address,
              requestKey,
              message: quoteError instanceof Error ? quoteError.message : String(quoteError),
              error: quoteError,
            }),
            'error',
          );
        }
      }
      if (isTransientQuoteError(quoteError)) {
        // 后台刷新遇到运输层抖动时，软过期报价在链级硬期限内继续可执行且静默重试，
        // 避免弱网把一次可提交交易降级成 loading。硬期限到达后才进入阻塞状态。
        if (input.isPreviewFresh && input.previewKey === requestKey) {
          input.clearTransientQuoteError();
          return;
        }
        input.setStatus('previewLoading');
        input.setQuoteBlockingMessage('');
        input.setTransientQuoteError(message);
        input.setExecutablePreviewKey('');
        input.setFinalQuote(undefined);
        return;
      }
      input.setStatus('quoteUnavailable');
      input.setQuoteBlockingMessage(message);
      input.clearTransientQuoteError();
      input.setPreview(undefined);
      input.setQuoteResult(undefined);
      input.setLastInternalQuoteResult(undefined);
      input.setInternalModeKind(undefined);
      input.setPreviewKey('');
      input.setExecutablePreviewKey('');
      input.setCurrentQuoteKey('');
      input.setFinalQuote(undefined);
      input.setQuoteRate(undefined);
      input.setEstimatedQuoteActive(false);
      if (input.pollingQuoteContext?.quoteSide === 'exactIn') input.setReceiveAmount('');
      else input.setPayAmount('');
    };

    const refreshRouteFiQuote = async () => {
      const runtime = await import('./routefi-quote-refresh-runtime');
      if (control.isStopped()) return;
      await runtime.refreshRouteFiQuote(input, { applyQuoteRefreshResult, resetUnavailableQuote, isCurrentQuoteContext });
    };

    const refreshInternalAggregate = async () => {
      const runtime = await import('./legacy-internal-quote-refresh-runtime');
      if (control.isStopped()) return;
      await runtime.refreshInternalAggregate(input, { applyQuoteRefreshResult, resetUnavailableQuote, isCurrentQuoteContext });
    };

    const refreshQuote = async () => {
      if (!input.pollingQuoteContext || !input.currentQuoteKey || !quoteCanRefresh() || control.quoteControllerRef.current) return;
      control.quoteControllerRef.current = new AbortController();
      const requestKey = input.currentQuoteKey;
      const showLoading = shouldShowSwapQuoteRefreshLoading(input, requestKey);
      if (showLoading) input.setQuotePollingActive(true);
      try {
        const result = await requestQuoteFromRegistry(getSwapQuoteRegistry(), input.pollingQuoteContext, {
          requestKey,
          signal: control.quoteControllerRef.current.signal,
          onProgress: (progressResult) => applyQuoteRefreshResult(progressResult, requestKey),
        });
        applyQuoteRefreshResult(result, requestKey);
      } catch (quoteError) {
        if (isAbortError(quoteError)) return;
        await resetUnavailableQuote(quoteError, requestKey);
      } finally {
        control.quoteControllerRef.current = undefined;
        if (showLoading && isCurrentQuoteContext(requestKey)) input.setQuotePollingActive(false);
      }
    };

    const runSwapRefresh = async () => {
      const startedAt = performance.now();
      if (__DEV_EVENT_LOG__) {
        logDevEvent('swap-refresh', 'tick:start', () => ({
          chainId: input.chainId,
          currentQuoteKey: input.currentQuoteKey,
          readinessPrecheckKey: input.readinessPrecheckKey,
          balanceDirtyKey: input.balanceDirtyKey,
          hasActiveAmount: input.hasActiveAmount,
        }));
      }
      try {
        const useRouteFiDirectQuote = !options.skipQuote &&
          input.activeSwapMode === 'routefi' &&
          !isUnifiedSwapRuntime(input.chainId) &&
          input.hasActiveAmount &&
          Boolean(input.pollingQuoteContext && input.currentQuoteKey);
        const useInternalAggregate = !options.skipQuote
          && shouldUseLegacyInternalAggregate(input);
        const results = await Promise.allSettled([
          options.skipQuote
            ? Promise.resolve()
            : useRouteFiDirectQuote
              ? refreshRouteFiQuote()
              : useInternalAggregate
                ? refreshInternalAggregate()
                : refreshQuote(),
          options.skipReadiness ? Promise.resolve() : import('./swap-readiness-runtime').then((runtime) => {
            if (!control.isStopped()) return runtime.runSwapReadiness(input, control);
          }),
        ]);
        if (__DEV_EVENT_LOG__) {
          logDevEvent('swap-refresh', 'tick:end', () => ({
            chainId: input.chainId,
            currentQuoteKey: input.currentQuoteKey,
            durationMs: Math.round(performance.now() - startedAt),
            results: results.map((result) => result.status),
          }));
        }
      } catch (error) {
        if (__DEV_EVENT_LOG__) {
          logDevEvent('swap-refresh', 'tick:error', () => ({
            chainId: input.chainId,
            currentQuoteKey: input.currentQuoteKey,
            durationMs: Math.round(performance.now() - startedAt),
            error: error instanceof Error ? error.message : String(error),
          }));
        }
        throw error;
      }
    };

  await runSwapRefresh();
}
