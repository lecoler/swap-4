import { useEffect, useRef } from 'preact/hooks';
import type { SelectionOrchestratorRuntimeInput } from './selection-orchestrator-runtime';
import { scheduleSelectionOrchestrator } from './selection-idle';
import { preloadSelectionOrchestratorRuntime } from './selection-runtime-loader';
export { preloadSelectionOrchestratorRuntime } from './selection-runtime-loader';

export interface SelectionOrchestratorEffectInput extends Omit<SelectionOrchestratorRuntimeInput, 'isCancelled' | 'tokenIn' | 'tokenOut'> {
  tokenIn?: SelectionOrchestratorRuntimeInput['tokenIn'];
  tokenOut?: SelectionOrchestratorRuntimeInput['tokenOut'];
  tokenSelectionReady: boolean;
  interactiveRevision: number;
  primaryContentReady: boolean;
}

export function useSelectionOrchestratorEffect(input: SelectionOrchestratorEffectInput): void {
  const previousInteractiveRevisionRef = useRef(0);
  const routingKey = JSON.stringify([input.tokenIn?.v2Routing, input.tokenOut?.v2Routing]);

  useEffect(() => {
    if (!input.tokenSelectionReady || !input.tokenIn || !input.tokenOut) return undefined;
    const { tokenIn, tokenOut } = input;
    let cancelled = false;
    const controller = new AbortController();
    input.setSelectionPoolKinds({});
    input.setSelectionPoolKindReadyKey('');
    input.setSelectionTaxRoutesByToken({});
    input.setSelectionTaxRoutesReadyKey('');
    const interactive = previousInteractiveRevisionRef.current !== input.interactiveRevision;
    previousInteractiveRevisionRef.current = input.interactiveRevision;
    if (__DEV_EVENT_LOG__ && interactive) {
      void import('../../../domains/quotes/quote-timing').then((timing) => {
        timing.recordSwapQuoteTiming('token:selected', {
          contextKey: timing.buildSwapQuoteTimingContextKey({
            chainId: input.chainId,
            tokenIn: tokenIn.address,
            tokenOut: tokenOut.address,
            quoteSide: input.quoteSide,
          }),
        });
      });
    }
    const activeAmount = input.activeAmountRef.current;
    const hasActiveAmount = Boolean(activeAmount && Number(activeAmount) > 0);
    if (!interactive && !hasActiveAmount && !input.primaryContentReady) return undefined;
    const runtimeInput: SelectionOrchestratorRuntimeInput = { ...input, signal: controller.signal, interactiveSelection: interactive, tokenIn, tokenOut, isCancelled: () => cancelled };
    if (hasActiveAmount) {
      // 历史 Rate 恢复不进入 selection 调度队列，切币后先恢复显示估算，再并行检测池类型与余额。
      void preloadSelectionOrchestratorRuntime(input.chainId)
        .then((runtime) => runtime.restoreSelectionDisplayRate(runtimeInput))
        .catch(() => undefined);
    }
    const cancelWarmup = scheduleSelectionOrchestrator(async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const runtime = await preloadSelectionOrchestratorRuntime(input.chainId);
        if (cancelled) return;
        await runtime.runSelectionOrchestratorRuntime(runtimeInput);
      } catch {
        // Runtime failures follow the chain policy inside the loaded module.
        // If the module itself cannot load, keep this selection uninitialized.
        if (!cancelled) input.setQuoteRate(undefined);
      }
    }, interactive || hasActiveAmount);

    return () => {
      cancelled = true;
      controller.abort();
      cancelWarmup();
    };
  }, [
    input.activeAmountRef,
    input.balanceDirtyKeyRef,
    input.chainId,
    input.tokenIn?.address,
    input.tokenOut?.address,
    input.owner,
    input.recipient,
    input.quoteSide,
    input.interactiveRevision,
    input.primaryContentReady,
    input.tokenSelectionReady,
    input.selectionPoolTypeKey,
    input.selectionTaxRoutesKey,
    input.selectionTaxReverseRouteCacheRef,
    input.balanceDirtyKey,
    routingKey,
  ]);
}
