import { loadEvmChainRegistration } from '../../../config/chain-registry';
import { standardSwapModeForChain } from '../orchestration/local-selection';
import type { SelectionOrchestratorRuntimeInput } from './selection-orchestrator-runtime';

type Input = Pick<SelectionOrchestratorRuntimeInput, 'chainId' | 'isCancelled' | 'setSelectionPoolKindReadyKey' | 'setQuoteRate'
  | 'setActiveSwapMode' | 'setActiveInternalMatch' | 'setInternalModeInitState' | 'setSelectionPoolKinds' | 'selectionPoolTypeKey' | 'setRecipientPolicy'>;

/** Shared failure policy stays in deferred selection code, outside the Swap core. */
export async function recoverSelectionFailure(input:Input):Promise<boolean> {
  const registration = await loadEvmChainRegistration(input.chainId).catch(() => undefined);
  if (input.isCancelled()) return false;
  if (!registration || ('selectionFailurePolicy' in registration.core.capabilities && registration.core.capabilities.selectionFailurePolicy === 'block')) {
    input.setSelectionPoolKindReadyKey('');input.setQuoteRate(undefined);return false;
  }
  input.setRecipientPolicy?.('custom');
  input.setActiveSwapMode(standardSwapModeForChain(input.chainId));
  input.setActiveInternalMatch(undefined);input.setInternalModeInitState(undefined);
  input.setSelectionPoolKinds({});input.setSelectionPoolKindReadyKey(input.selectionPoolTypeKey);
  return true;
}
