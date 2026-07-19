import { useEffect, useRef } from 'preact/hooks';
import type { SelectionOrchestratorRuntimeInput } from './selection-orchestrator-runtime';
import { scheduleSelectionOrchestrator } from './selection-idle';
import {
  buildSwapQuoteTimingContextKey,
  recordSwapQuoteTiming,
} from '../quote/swap-quote-timing';

interface SelectionOrchestratorEffectInput extends Omit<SelectionOrchestratorRuntimeInput, 'isCancelled' | 'tokenIn' | 'tokenOut'> {
  tokenIn?: SelectionOrchestratorRuntimeInput['tokenIn'];
  tokenOut?: SelectionOrchestratorRuntimeInput['tokenOut'];
  tokenSelectionReady: boolean;
  interactiveRevision: number;
}

let selectionRuntimePromise: Promise<typeof import('./selection-orchestrator-runtime')> | undefined;

export function preloadSelectionOrchestratorRuntime() {
  selectionRuntimePromise ??= import('./selection-orchestrator-runtime').catch((error) => {
    selectionRuntimePromise = undefined;
    throw error;
  });
  return selectionRuntimePromise;
}

export function useSelectionOrchestratorEffect(input: SelectionOrchestratorEffectInput): void {
  const previousInteractiveRevisionRef = useRef(input.interactiveRevision);

  useEffect(() => {
    if (!input.tokenSelectionReady || !input.tokenIn || !input.tokenOut) return undefined;
    const { tokenIn, tokenOut } = input;
    let cancelled = false;
    input.setSelectionPoolKinds({});
    input.setSelectionPoolKindReadyKey('');
    input.setSelectionTaxRoutesByToken({});
    input.setSelectionTaxRoutesReadyKey('');
    const interactive = previousInteractiveRevisionRef.current !== input.interactiveRevision;
    previousInteractiveRevisionRef.current = input.interactiveRevision;
    if (__DEV_EVENT_LOG__ && interactive) {
      recordSwapQuoteTiming('token:selected', {
        contextKey: buildSwapQuoteTimingContextKey({
          chainId: input.chainId,
          tokenIn: tokenIn.address,
          tokenOut: tokenOut.address,
          quoteSide: input.quoteSide,
        }),
      });
    }
    const activeAmount = input.activeAmountRef.current;
    if (activeAmount && Number(activeAmount) > 0) {
      // 历史 Rate 恢复不进入 selection 调度队列，切币后先恢复显示估算，再并行检测池类型与余额。
      void preloadSelectionOrchestratorRuntime()
        .then((runtime) => runtime.loadRouteFiDisplayRateForSelection({
          chainId: input.chainId,
          tokenIn,
          tokenOut,
          owner: input.owner,
          quoteSide: input.quoteSide,
          slippageBps: input.slippageBps,
          activeAmount,
        }))
        .then((rate) => {
          if (!cancelled && rate) input.setQuoteRate(rate);
        })
        .catch(() => undefined);
    }
    const cancelWarmup = scheduleSelectionOrchestrator(async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const runtime = await preloadSelectionOrchestratorRuntime();
        if (cancelled) return;
        const runtimeInput: SelectionOrchestratorRuntimeInput = {
          ...input,
          tokenIn,
          tokenOut,
          isCancelled: () => cancelled,
        };
        await runtime.runSelectionOrchestratorRuntime(runtimeInput);
      } catch {
        if (cancelled) return;
        input.setActiveSwapMode('routefi');
        input.setActiveInternalMatch(undefined);
        input.setInternalModeInitState(undefined);
        input.setSelectionPoolKinds({});
        input.setSelectionPoolKindReadyKey(input.selectionPoolTypeKey);
      }
    }, interactive);

    return () => {
      cancelled = true;
      cancelWarmup();
    };
  }, [
    input.activeAmountRef,
    input.balanceDirtyKeyRef,
    input.chainId,
    input.tokenIn?.address,
    input.tokenOut?.address,
    input.owner,
    input.quoteSide,
    input.interactiveRevision,
    input.tokenSelectionReady,
    input.selectionPoolTypeKey,
    input.selectionTaxRoutesKey,
    input.selectionTaxReverseRouteCacheRef,
    input.balanceDirtyKey,
    input.slippageBps,
  ]);
}
