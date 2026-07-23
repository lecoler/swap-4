import { readStoredChainId } from '../chain-persistence';
import { getSelectableChains, SUPPORTED_CHAINS } from '../config/chains';
import { refreshRpcSelection, startQuickRpcSelection, startRpcSelection } from '../domains/rpc/rpc-selector';

const STARTUP_RPC_SELECTION_DEADLINE_MS = 1_400;

export interface StartupRpcSelectionResult {
  chainId: number;
  timedOut: boolean;
}

function resolveStartupChainId(chainId: number | undefined): number {
  const chains = getSelectableChains(SUPPORTED_CHAINS);
  if (chainId !== undefined && chains.some((chain) => chain.id === chainId)) return chainId;
  return readStoredChainId(chains);
}

export function startAppRpcStartupSelection(input: {
  chainId?: number;
  deadlineMs?: number;
}): Promise<StartupRpcSelectionResult> {
  const chainId = resolveStartupChainId(input.chainId);
  const selection = startQuickRpcSelection({ chainId });
  return new Promise((resolve) => {
    let settled = false;
    const finish = (timedOut: boolean) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      resolve({ chainId, timedOut });
    };
    const timer = globalThis.setTimeout(
      () => finish(true),
      input.deadlineMs ?? STARTUP_RPC_SELECTION_DEADLINE_MS,
    );
    void selection.then(() => finish(false), () => finish(false));
  });
}

export function startAppRpcSelection(input: { chainId: number }): ReturnType<typeof startRpcSelection> {
  return startRpcSelection(input);
}

export function refreshAppRpcSelection(input: { chainId: number }): ReturnType<typeof refreshRpcSelection> {
  return refreshRpcSelection(input);
}
