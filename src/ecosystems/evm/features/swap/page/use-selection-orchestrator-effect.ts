import { useEffect, useRef } from 'preact/hooks';
import type { SelectionOrchestratorRuntimeInput } from './selection-orchestrator-runtime';
import { scheduleSelectionOrchestrator } from './selection-idle';

interface SelectionOrchestratorEffectInput extends Omit<SelectionOrchestratorRuntimeInput, 'isCancelled' | 'tokenIn' | 'tokenOut'> {
  tokenIn?: SelectionOrchestratorRuntimeInput['tokenIn'];
  tokenOut?: SelectionOrchestratorRuntimeInput['tokenOut'];
  tokenSelectionReady: boolean;
  interactiveRevision: number;
}

let selectionRuntimePromise: Promise<typeof import('./selection-orchestrator-runtime')> | undefined;

function loadSelectionOrchestratorRuntime() {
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
    const cancelWarmup = scheduleSelectionOrchestrator(async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const runtime = await loadSelectionOrchestratorRuntime();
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
    input.tokenIn,
    input.tokenOut,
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
