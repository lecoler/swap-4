import { useEffect } from 'preact/hooks';
import { getChainRefreshIntervalMs } from '../../../config/chains';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';
import type { SwapRefreshEffectInput } from './swap-refresh-runtime';
import { buildHandlerPriceContextKey } from '../../../domains/handler/handler-price-context';

let swapRefreshRuntimePromise: Promise<typeof import('./swap-refresh-runtime')> | undefined;

function loadSwapRefreshRuntime() {
  swapRefreshRuntimePromise ??= import('./swap-refresh-runtime').catch((error) => {
    swapRefreshRuntimePromise = undefined;
    throw error;
  });
  return swapRefreshRuntimePromise;
}

export function useSwapRefreshEffect(input: SwapRefreshEffectInput) {
  const handlerPriceContextKey = buildHandlerPriceContextKey(input.chainId, input.quoteResult);
  useEffect(() => {
    const hasPendingBalanceDirty = () => Boolean(input.balanceDirtyKey && input.balanceDirtyKeyRef.current !== input.balanceDirtyKey);
    const hasPendingReadinessPrecheck = () => Boolean(input.readinessPrecheckKey && input.readinessPrecheckKeyRef.current !== input.readinessPrecheckKey);
    const hasAmountRefreshWork = input.hasActiveAmount && Boolean(input.pollingQuoteContext && input.currentQuoteKey);
    const hasSwapRefreshWork = () => hasAmountRefreshWork || hasPendingBalanceDirty() || hasPendingReadinessPrecheck();

    // quote、授权预检和余额属于交易刷新；Handler 当前价使用下方独立调度器，互不等待。
    if (!input.readinessPrecheckKey) {
      input.readinessPrecheckKeyRef.current = '';
    }
    if (!input.balanceDirtyKey) {
      input.balanceDirtyKeyRef.current = '';
    }

    if (!hasSwapRefreshWork()) return undefined;

    let stopped = false;
    let skipQuoteOnNextRun = false;
    const quoteControllerRef: { current: AbortController | undefined } = { current: undefined };

    const runSwapRefresh = async () => {
      try {
        const runtime = await loadSwapRefreshRuntime();
        if (stopped) return;
        const skipQuote = skipQuoteOnNextRun;
        skipQuoteOnNextRun = false;
        await runtime.runSwapRefreshRuntime(input, {
          isStopped: () => stopped,
          quoteControllerRef,
        }, { skipQuote });
      } catch {
        input.setQuotePollingActive(false);
      }
    };

    const handle = globalRefreshScheduler.register({
      id: `swap-refresh:${input.chainId}:${input.currentQuoteKey || 'no-quote'}`,
      intervalMs: getChainRefreshIntervalMs(input.chainId),
      run: runSwapRefresh,
      enabled: hasSwapRefreshWork,
      visibleOnly: true,
      runImmediately: false,
      skipIfInFlight: true,
      dependencyKey: () =>
        `${input.currentQuoteKey}:${input.hasActiveAmount}:${input.isPreviewFresh}:${input.allowanceReadinessKey}:${input.readinessPrecheckKey}:${input.balanceDirtyKey}`,
    });
    input.swapRefreshHandleRef.current = handle;
    if (input.currentQuoteKey && input.pendingSwapRefreshRunKeyRef.current === input.currentQuoteKey) {
      input.pendingSwapRefreshRunKeyRef.current = '';
      // 输入 debounce 到期但任务尚未注册时，注册完成后立即补跑首个 swap-refresh。
      handle.runNow();
    } else if (hasPendingReadinessPrecheck()) {
      skipQuoteOnNextRun = true;
      handle.runNow();
    }
    return () => {
      stopped = true;
      if (input.swapRefreshHandleRef.current === handle) input.swapRefreshHandleRef.current = null;
      handle.unregister();
      input.setQuotePollingActive(false);
      quoteControllerRef.current?.abort();
    };
  }, [
    input.activeSwapMode,
    input.approvalMode,
    input.allowanceReadinessKey,
    input.baseSlippageBps,
    input.balanceDirtyKey,
    input.balanceDirtyKeyRef,
    input.chainId,
    input.currentQuoteKey,
    input.estimatedQuoteActive,
    input.hasActiveAmount,
    input.internalModeInitKey,
    input.internalModeInitState,
    input.isPreviewFresh,
    input.latestSwapAsyncContextRef,
    input.latestSwapStatusRef,
    input.submitAttemptRef,
    input.pendingSwapRefreshRunKeyRef,
    input.pollingQuoteContext,
    input.previewKey,
    input.quotePollingSubmitting,
    input.quoteResult,
    input.readinessPrecheckKey,
    input.routeFiRecipient,
    input.readinessPrecheckKeyRef,
    input.status,
    input.swapRefreshHandleRef,
    input.tokenIn,
    input.tokenOut,
    input.wallet,
  ]);

  useEffect(() => {
    const hasHandlerPriceWork = input.activePriceTokens.length > 0 && Boolean(input.tokenPriceKey);
    const hasDefaultGasPriceWork = Boolean(input.refreshDefaultGasPrice);
    const hasAllowanceWork = Boolean(input.allowanceContext);
    if (!input.hasActiveAmount || (!hasHandlerPriceWork && !hasDefaultGasPriceWork && !hasAllowanceWork)) {
      return undefined;
    }

    let stopped = false;
    const runPriceRefresh = async () => {
      const refreshHandlerPrices = async () => {
        const runtime = await loadSwapRefreshRuntime();
        if (stopped) return;
        await runtime.runSwapPriceRefreshRuntime(input, { isStopped: () => stopped });
      };
      await Promise.allSettled([
        ...(hasHandlerPriceWork ? [refreshHandlerPrices()] : []),
        ...(input.refreshDefaultGasPrice ? [input.refreshDefaultGasPrice()] : []),
        ...(hasAllowanceWork
          ? [loadSwapRefreshRuntime().then((runtime) =>
              runtime.runSwapAllowancePeriodicRefresh(input, { isStopped: () => stopped }))]
          : []),
      ]);
    };

    const handle = globalRefreshScheduler.register({
      id: `swap-price:${input.chainId}:${input.tokenPriceKey || 'gas-default'}`,
      intervalMs: getChainRefreshIntervalMs(input.chainId),
      run: runPriceRefresh,
      enabled: () => input.hasActiveAmount
        && (
          Boolean(input.tokenPriceKey)
          || Boolean(input.refreshDefaultGasPrice)
          || Boolean(input.allowanceContext)
        ),
      visibleOnly: true,
      runImmediately: true,
      skipIfInFlight: true,
      dependencyKey: () =>
        `${input.chainId}:${input.tokenPriceKey}:${input.refreshDefaultGasPrice ? 'default-gas' : 'fixed-gas'}:${input.allowanceReadinessKey}:${input.approvalMode}`,
    });
    return () => {
      stopped = true;
      handle.unregister();
    };
  }, [
    input.activePriceTokens,
    input.allowanceContext,
    input.allowanceReadinessKey,
    input.allowanceRefreshIntervalMs,
    input.approvalMode,
    input.chainId,
    input.hasActiveAmount,
    handlerPriceContextKey,
    input.refreshDefaultGasPrice,
    input.tokenPriceKey,
  ]);
}
