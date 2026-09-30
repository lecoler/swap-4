import { useSelectionOrchestratorEffect, type SelectionOrchestratorEffectInput } from './use-selection-orchestrator-effect';

/** Selection lifecycle loads independently of the first-paint Swap view. */
export function SelectionOrchestratorEffectHost(props:SelectionOrchestratorEffectInput):null {
  useSelectionOrchestratorEffect(props);
  return null;
}
