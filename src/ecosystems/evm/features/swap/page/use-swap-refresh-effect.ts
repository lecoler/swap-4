import { useEffect, useRef } from 'preact/hooks';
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

export function preloadSwapRefreshRuntime() {
  return loadSwapRefreshRuntime();
}

export function useSwapRefreshEffect(input: SwapRefreshEffectInput) {
  const latestInput = useRef(input);
  latestInput.current = input;
  const handlerPriceContextKey = buildHandlerPriceContextKey(input.chainId, input.quoteResult);
  const hasAnyPriceRefreshWork = Boolean(
    (input.activePriceTokens.length > 0 && input.tokenPriceKey)
    || input.refreshDefaultGasPrice
    || input.allowanceContext,
  );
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
        `${input.currentQuoteKey}:${input.hasActiveAmount}:${input.isPreviewFresh}:${input.allowanceReadinessKey}:${input.readinessPrecheckKey}:${input.balanceDirtyKey}:${input.quoteRefreshRequestRevision}:${input.latestAccountAwareOutputIdentityRef.current}`,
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
    input.accountAwareOutputRequest,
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
    input.quoteRefreshRequestRevision,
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
    if (!input.hasActiveAmount || !hasAnyPriceRefreshWork) {
      return undefined;
    }

    let stopped = false;
    const runPriceRefresh = async () => {
      const current = latestInput.current;
      const refreshHandlerPrices = async () => {
        const runtime = await loadSwapRefreshRuntime();
        if (stopped) return;
        await runtime.runSwapPriceRefreshRuntime(current, { isStopped: () => stopped });
      };
      await Promise.allSettled([
        ...(current.activePriceTokens.length > 0 && current.tokenPriceKey ? [refreshHandlerPrices()] : []),
        ...(current.refreshDefaultGasPrice ? [current.refreshDefaultGasPrice()] : []),
        ...(current.allowanceContext
          ? [loadSwapRefreshRuntime().then((runtime) =>
              runtime.runSwapAllowancePeriodicRefresh(current, { isStopped: () => stopped }))]
          : []),
      ]);
    };

    const handle = globalRefreshScheduler.register({
      id: `swap-price:${input.chainId}:${input.tokenPriceKey || 'gas-default'}`,
      intervalMs: getChainRefreshIntervalMs(input.chainId),
      run: runPriceRefresh,
      enabled: () => {
        const current = latestInput.current;
        return current.hasActiveAmount
          && Boolean(current.tokenPriceKey || current.refreshDefaultGasPrice || current.allowanceContext);
      },
      visibleOnly: true,
      runImmediately: true,
      skipIfInFlight: true,
      dependencyKey: () => {
        const current = latestInput.current;
        return `${current.chainId}:${current.tokenPriceKey}:${current.refreshDefaultGasPrice ? 'default-gas' : 'fixed-gas'}:${current.allowanceReadinessKey}:${current.approvalMode}`;
      },
    });
    return () => {
      stopped = true;
      handle.unregister();
    };
  }, [
    input.chainId,
    input.hasActiveAmount,
    handlerPriceContextKey,
    hasAnyPriceRefreshWork,
    input.refreshDefaultGasPrice,
    input.tokenPriceKey,
  ]);
}
