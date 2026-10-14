import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import { useEffect, useRef } from 'preact/hooks';
import { getSwapRefreshIntervalMs } from '../../../config/quote-lifetime';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';
import type { SwapRefreshEffectInput } from './swap-refresh-runtime';
import { buildHandlerPriceContextKey } from '../../../domains/handler/handler-price-context';
import { isUnifiedSwapChain } from '../../../domains/unified/core/chain-engine';

const loadSwapRefreshRuntime = /* @__PURE__ */ createLazyModuleLoader(() => import('./swap-refresh-runtime'));

export function preloadSwapRefreshRuntime(chainId?: number) {
  // Begin loading the selected quote engine on input intent, in parallel with the
  // scheduler runtime. Awaiting it here would delay unrelated readiness work.
  if (chainId !== undefined && isUnifiedSwapChain(chainId)) {
    void import('../../../domains/unified/versions/single-plan-v7/quote-source').catch(() => undefined);
  }
  return loadSwapRefreshRuntime();
}

export function useSwapRefreshEffect(input: SwapRefreshEffectInput) {
  const latestInput = useRef(input);
  latestInput.current = input;
  const handlerPriceContextKey = buildHandlerPriceContextKey(input.chainId, input.priceQuoteResult ?? input.quoteResult);
  const hasPriceContext = input.hasActiveAmount || Boolean(input.priceQuoteResult);
  const hasAnyPriceRefreshWork = Boolean(
    (input.activePriceTokens.length > 0 && input.tokenPriceKey)
    || input.allowanceContext,
  );
  const hasQuoteRefreshRegistrationWork = Boolean(
    input.hasActiveAmount && input.pollingQuoteContext && input.currentQuoteKey,
  );

  useEffect(() => {
    if (!input.readinessPrecheckKey) input.readinessPrecheckKeyRef.current = '';
    if (!input.balanceDirtyKey) input.balanceDirtyKeyRef.current = '';
  }, [
    input.balanceDirtyKey,
    input.balanceDirtyKeyRef,
    input.readinessPrecheckKey,
    input.readinessPrecheckKeyRef,
  ]);

  useEffect(() => {
    const hasAmountRefreshWork = () => {
      const current = latestInput.current;
      return current.hasActiveAmount && Boolean(current.pollingQuoteContext && current.currentQuoteKey);
    };
    if (!hasAmountRefreshWork()) return undefined;

    let stopped = false;
    const quoteControllerRef: { current: AbortController | undefined } = { current: undefined };

    const runSwapRefresh = async () => {
      try {
        const runtime = await loadSwapRefreshRuntime();
        if (stopped) return;
        await runtime.runSwapRefreshRuntime(latestInput.current, {
          isStopped: () => stopped,
          quoteControllerRef,
        }, { skipReadiness: true });
      } catch {
        latestInput.current.quoteActions.refreshing(false);
      }
    };

    const handle = globalRefreshScheduler.register({
      id: `swap-refresh:${input.chainId}:${input.activeSwapMode}:${input.currentQuoteKey}`,
      intervalMs: getSwapRefreshIntervalMs(input.chainId, 'quote'),
      run: runSwapRefresh,
      enabled: hasAmountRefreshWork,
      visibleOnly: true,
      runImmediately: false,
      skipIfInFlight: true,
      dependencyKey: () => {
        const current = latestInput.current;
        return `${current.chainId}:${current.currentQuoteKey}:${current.activeSwapMode}:${current.hasActiveAmount}`;
      },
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
      input.quoteActions.refreshing(false);
      quoteControllerRef.current?.abort();
    };
  }, [
    input.activeSwapMode,
    input.chainId,
    input.currentQuoteKey,
    hasQuoteRefreshRegistrationWork,
    input.pendingSwapRefreshRunKeyRef,
    input.swapRefreshHandleRef,
  ]);

  useEffect(() => {
    const current = latestInput.current;
    if (!current.currentQuoteKey
      || current.pendingSwapRefreshRunKeyRef.current !== current.currentQuoteKey) return;
    const handle = current.swapRefreshHandleRef.current;
    if (!handle) return;
    current.pendingSwapRefreshRunKeyRef.current = '';
    handle.runNow();
  }, [input.currentQuoteKey, input.quoteRefreshRequestRevision]);

  useEffect(() => {
    if (!input.balanceDirtyKey && !input.readinessPrecheckKey) return undefined;
    const readinessIdentity = `${input.currentQuoteKey}:${input.readinessPrecheckKey}:${input.balanceDirtyKey}`;
    let stopped = false;
    const quoteControllerRef: { current: AbortController | undefined } = { current: undefined };
    const hasReadinessWork = () => {
      const current = latestInput.current;
      const currentIdentity = `${current.currentQuoteKey}:${current.readinessPrecheckKey}:${current.balanceDirtyKey}`;
      return currentIdentity === readinessIdentity && Boolean(
        (current.balanceDirtyKey && current.balanceDirtyKeyRef.current !== current.balanceDirtyKey)
        || (current.readinessPrecheckKey
          && current.readinessPrecheckKeyRef.current !== current.readinessPrecheckKey),
      );
    };
    const runReadinessRefresh = async () => {
      try {
        const runtime = await loadSwapRefreshRuntime();
        if (stopped) return;
        const current = latestInput.current;
        if (`${current.currentQuoteKey}:${current.readinessPrecheckKey}:${current.balanceDirtyKey}` !== readinessIdentity) return;
        await runtime.runSwapRefreshRuntime(latestInput.current, {
          isStopped: () => stopped,
          quoteControllerRef,
        }, { skipQuote: true });
      } catch {
        // readiness 失败由各自状态机保持最近可用值或等待下一次上下文变化。
      }
    };
    const handle = globalRefreshScheduler.register({
      id: `swap-readiness:${input.chainId}:${readinessIdentity}`,
      intervalMs: getSwapRefreshIntervalMs(input.chainId, 'quote'),
      run: runReadinessRefresh,
      enabled: hasReadinessWork,
      visibleOnly: true,
      runImmediately: false,
      skipIfInFlight: true,
      dependencyKey: () => readinessIdentity,
    });
    handle.runNow();
    return () => {
      stopped = true;
      handle.unregister();
    };
  }, [
    input.chainId,
    input.balanceDirtyKey,
    input.currentQuoteKey,
    input.readinessPrecheckKey,
  ]);

  useEffect(() => {
    if (!hasPriceContext || !hasAnyPriceRefreshWork) {
      return undefined;
    }

    let stopped = false;
    const runPriceRefresh = async () => {
      const current = latestInput.current;
      const refreshHandlerPrices = async () => {
        const runtime = await loadSwapRefreshRuntime();
        if (stopped) return;
        await runtime.runSwapPriceRefreshRuntime(current, { isStopped: () => stopped
          || handlerPriceContextKey !== buildHandlerPriceContextKey(latestInput.current.chainId,
            latestInput.current.priceQuoteResult ?? latestInput.current.quoteResult) });
      };
      await Promise.allSettled([
        ...(current.activePriceTokens.length > 0 && current.tokenPriceKey ? [refreshHandlerPrices()] : []),
        ...(current.allowanceContext
          ? [loadSwapRefreshRuntime().then((runtime) =>
              runtime.runSwapAllowancePeriodicRefresh(current, { isStopped: () => stopped }))]
          : []),
      ]);
    };

    const handle = globalRefreshScheduler.register({
      id: `swap-price:${input.chainId}:${input.tokenPriceKey || 'allowance'}`,
      intervalMs: getSwapRefreshIntervalMs(input.chainId, 'price'),
      run: runPriceRefresh,
      enabled: () => {
        const current = latestInput.current;
        return (current.hasActiveAmount || Boolean(current.priceQuoteResult))
          && Boolean(current.tokenPriceKey || current.allowanceContext);
      },
      visibleOnly: true,
      runImmediately: true,
      skipIfInFlight: true,
      dependencyKey: () => {
        const current = latestInput.current;
        return `${current.chainId}:${current.tokenPriceKey}:${handlerPriceContextKey}:${current.allowanceReadinessKey}:${current.approvalMode}`;
      },
    });
    let unsubscribe:(() => void) | undefined;
    if (input.tokenPriceKey) void loadSwapRefreshRuntime().then(async (runtime) => {
      if (stopped) return;
      const release = await runtime.subscribeSwapPriceChanges(input, () => { if (!stopped) handle.runNow(); });
      if (stopped) release();else unsubscribe = release;
    }).catch(() => undefined);
    return () => {
      stopped = true;
      unsubscribe?.();
      handle.unregister();
    };
  }, [
    input.chainId,
    input.hasActiveAmount,
    handlerPriceContextKey,
    hasPriceContext,
    hasAnyPriceRefreshWork,
    input.tokenPriceKey,
  ]);

  useEffect(() => {
    if (!input.hasActiveAmount || !input.refreshDefaultGasPrice) return;
    const handle = globalRefreshScheduler.register({
      id: `swap-gas:${input.chainId}`,
      intervalMs: getSwapRefreshIntervalMs(input.chainId, 'gasPrice'),
      run: () => latestInput.current.refreshDefaultGasPrice?.().then(() => undefined),
      enabled: () => latestInput.current.hasActiveAmount && Boolean(latestInput.current.refreshDefaultGasPrice),
      visibleOnly: true,
      runImmediately: true,
      skipIfInFlight: true,
    });
    return () => handle.unregister();
  }, [input.chainId, input.hasActiveAmount, input.refreshDefaultGasPrice]);
}
