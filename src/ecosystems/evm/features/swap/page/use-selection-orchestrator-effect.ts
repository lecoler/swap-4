import { useEffect } from 'preact/hooks';
import type { SelectionOrchestratorRuntimeInput } from './selection-orchestrator-runtime';
import { scheduleSelectionOrchestratorIdle } from './selection-idle';

interface SelectionOrchestratorEffectInput extends Omit<SelectionOrchestratorRuntimeInput, 'isCancelled' | 'tokenIn' | 'tokenOut'> {
  tokenIn?: SelectionOrchestratorRuntimeInput['tokenIn'];
  tokenOut?: SelectionOrchestratorRuntimeInput['tokenOut'];
  tokenSelectionReady: boolean;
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
  useEffect(() => {
    if (!input.tokenSelectionReady || !input.tokenIn || !input.tokenOut) return undefined;
    const { tokenIn, tokenOut } = input;
    let cancelled = false;
    input.setSelectionPoolKinds({});
    input.setSelectionPoolKindReadyKey('');
    input.setSelectionTaxExpectedOutByToken({});
    input.setSelectionTaxExpectedOutReadyKey('');
    const cancelWarmup = scheduleSelectionOrchestratorIdle(async () => {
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
    });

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
    input.routeFiExecutionMode,
    input.tokenSelectionReady,
    input.selectionPoolTypeKey,
    input.selectionTaxExpectedOutKey,
    input.balanceDirtyKey,
    input.slippageBps,
  ]);
}
