import { useEffect } from 'preact/hooks';
import { PRICE_ACTIVE_POLL_INTERVAL_MS, PRICE_IDLE_POLL_INTERVAL_MS } from '../../../hooks/useTokenPricePolling';
import { globalRefreshScheduler } from '../../../shared/scheduler/global-refresh-scheduler';
import type { SwapRefreshEffectInput } from './swap-refresh-runtime';

let swapRefreshRuntimePromise: Promise<typeof import('./swap-refresh-runtime')> | undefined;

function loadSwapRefreshRuntime() {
  swapRefreshRuntimePromise ??= import('./swap-refresh-runtime').catch((error) => {
    swapRefreshRuntimePromise = undefined;
    throw error;
  });
  return swapRefreshRuntimePromise;
}

export function useSwapRefreshEffect(input: SwapRefreshEffectInput) {
  useEffect(() => {
    const hasPendingBalanceDirty = () => Boolean(input.balanceDirtyKey && input.balanceDirtyKeyRef.current !== input.balanceDirtyKey);
    const hasPendingReadinessPrecheck = () => Boolean(input.readinessPrecheckKey && input.readinessPrecheckKeyRef.current !== input.readinessPrecheckKey);
    const hasAmountRefreshWork = input.hasActiveAmount && (
      Boolean(input.tokenPriceKey) ||
      Boolean(input.pollingQuoteContext && input.currentQuoteKey)
    );
    const hasSwapRefreshWork = () => hasAmountRefreshWork || hasPendingBalanceDirty() || hasPendingReadinessPrecheck();

    // 当前价只跟随 swap-refresh 批次刷新，避免输入金额时额外产生独立 Handler 价格请求。
    // 授权预检和余额都是 swap-refresh 的 dirty 子任务，只标记状态，不在 effect 内额外抢跑链上请求。
    if (!input.readinessPrecheckKey) input.readinessPrecheckKeyRef.current = '';
    if (!input.balanceDirtyKey) {
      input.balanceDirtyKeyRef.current = '';
      input.setPayBalance(undefined);
      input.setReceiveBalance(undefined);
    } else if (input.balanceDirtyKeyRef.current !== input.balanceDirtyKey) {
      // 余额是 swap-refresh 的 dirty 子任务；选币/钱包变化或显式刷新 key 变化时只读一次。
      input.setPayBalance(undefined);
      input.setReceiveBalance(undefined);
    }

    if (!hasSwapRefreshWork()) return undefined;

    let stopped = false;
    const quoteControllerRef: { current: AbortController | undefined } = { current: undefined };
    const intervalMs = input.hasActiveAmount ? PRICE_ACTIVE_POLL_INTERVAL_MS : PRICE_IDLE_POLL_INTERVAL_MS;

    const runSwapRefresh = async () => {
      try {
        const runtime = await loadSwapRefreshRuntime();
        if (stopped) return;
        await runtime.runSwapRefreshRuntime(input, {
          isStopped: () => stopped,
          quoteControllerRef,
        });
      } catch {
        input.setQuotePollingActive(false);
      }
    };

    const handle = globalRefreshScheduler.register({
      id: `swap-refresh:${input.chainId}:${input.tokenPriceKey || 'no-price'}:${input.currentQuoteKey || 'no-quote'}`,
      intervalMs,
      run: runSwapRefresh,
      enabled: hasSwapRefreshWork,
      visibleOnly: true,
      runImmediately: false,
      skipIfInFlight: true,
      dependencyKey: () =>
        `${input.tokenPriceKey}:${input.currentQuoteKey}:${input.hasActiveAmount}:${input.isPreviewFresh}:${input.readinessPrecheckKey}:${input.balanceDirtyKey}`,
    });
    input.swapRefreshHandleRef.current = handle;
    if (input.currentQuoteKey && input.pendingSwapRefreshRunKeyRef.current === input.currentQuoteKey) {
      input.pendingSwapRefreshRunKeyRef.current = '';
      // 输入 debounce 到期但任务尚未注册时，注册完成后立即补跑首个 swap-refresh。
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
    input.activePriceTokens,
    input.activeSwapMode,
    input.balanceDirtyKey,
    input.balanceDirtyKeyRef,
    input.buildFinalQuoteForSource,
    input.chainId,
    input.currentQuoteKey,
    input.displayQuoteResult,
    input.estimatedQuoteActive,
    input.hasActiveAmount,
    input.internalModeInitKey,
    input.internalModeInitState,
    input.isPreviewFresh,
    input.knownPricePoolKinds,
    input.latestSwapAsyncContextRef,
    input.latestSwapStatusRef,
    input.pendingSwapRefreshRunKeyRef,
    input.pollingQuoteContext,
    input.previewKey,
    input.quotePollingSubmitting,
    input.quoteRegistry,
    input.quoteResult,
    input.readinessPrecheckKey,
    input.readinessPrecheckKeyRef,
    input.routeFiExecutionMode,
    input.selectionPoolKinds,
    input.status,
    input.swapRefreshHandleRef,
    input.tokenIn,
    input.tokenOut,
    input.tokenPriceKey,
    input.wallet,
  ]);
}
