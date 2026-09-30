import { loadEvmChainRegistration } from '../../../config/chain-registry';
import {
  loadEvmChainFeatureProfiles,
  type EvmLoadedFeatureProfiles,
} from '../../../config/chain-feature-profiles';
import { logDevEvent } from '../../../../../shared/debug/dev-event-log';
import { executeAggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import type { Token } from '../../../domains/trading/types';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { collectTokenBalanceReadValues } from '../../../domains/wallet/balance-read-items';
import {
  getTokenBalanceSnapshot,
  setCachedTokenBalance,
} from '../../../domains/wallet/token-balances';
import { collectTokenMetadataReadValues } from '../../../domains/wallet/token-metadata-reader';
import type { EvmChainSelectionCapability } from './chain-selection-capability';
import {
  resolveInternalMatchFromPoolKinds,
  resolveLocalSelectionContext,
  resolveSelectionMode,
} from './local-selection';
import { buildSelectionReadPlan } from './selection-read-items';
import type { SelectionOrchestratorResult } from './selection-orchestrator-types';

export type { SwapMode } from './local-selection';
export type { SelectionOrchestratorResult } from './selection-orchestrator-types';

export interface SelectionOrchestratorInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  owner?: `0x${string}`;
  execute?: typeof executeAggregateReadPlan;
  capability?: EvmChainSelectionCapability;
}

const chainSelectionCapabilityPromises = new Map<number, Promise<EvmChainSelectionCapability>>();

function isChainSelectionCapability(value: unknown): value is EvmChainSelectionCapability {
  if (!value || typeof value !== 'object') return false;
  const capability = value as Partial<EvmChainSelectionCapability>;
  return typeof capability.buildPoolSelectionPlan === 'function'
    && typeof capability.resolvePoolSelection === 'function';
}

export function loadChainSelectionCapability(chainId: number): Promise<EvmChainSelectionCapability> {
  const cached = chainSelectionCapabilityPromises.get(chainId);
  if (cached) return cached;
  const promise = loadEvmChainRegistration(chainId).then(async (registration) => {
    const loader = registration.loaders.selection;
    if (!loader) throw new Error(`Selection capability is not registered for chain ${chainId}`);
    const capability = await loader();
    if (!isChainSelectionCapability(capability)) {
      throw new Error(`Invalid selection capability registered for chain ${chainId}`);
    }
    return capability;
  });
  chainSelectionCapabilityPromises.set(chainId, promise);
  void promise.catch(() => {
    if (chainSelectionCapabilityPromises.get(chainId) === promise) {
      chainSelectionCapabilityPromises.delete(chainId);
    }
  });
  return promise;
}

export async function runSelectionOrchestrator(input: SelectionOrchestratorInput): Promise<SelectionOrchestratorResult> {
  const execute = input.execute ?? executeAggregateReadPlan;
  const tokens = [input.tokenIn, input.tokenOut];
  const local = resolveLocalSelectionContext(input);
  const hasV2Metadata = tokens.some((token) => token.v2Routing);
  const [capability, profiles] = await Promise.all([
    input.capability ?? loadChainSelectionCapability(input.chainId),
    hasV2Metadata
      ? loadEvmChainFeatureProfiles(input.chainId, ['handlerProfile'])
      : Promise.resolve({} as EvmLoadedFeatureProfiles),
  ]);
  const v2RoutingEnabled =
    profiles.handlerProfile?.v2RoutingHandler?.status === 'deployed';
  const balanceSnapshot = input.owner
    ? getTokenBalanceSnapshot(input.owner, tokens)
    : { balances: {}, states: {} };
  const freshBalances = Object.fromEntries(
    Object.entries(balanceSnapshot.balances).filter(([key]) => balanceSnapshot.states[key] === 'fresh'),
  );
  const poolPlan = capability.buildPoolSelectionPlan({
    chainId: input.chainId,
    tokens,
    skipPoolDetection: Boolean(local.nativeWrapPair),
  });
  const buildResult = buildSelectionReadPlan({
    chainId: input.chainId,
    owner: input.owner,
    tokens,
    chainItems: poolPlan.items,
    skipBalanceKeys: new Set(Object.keys(freshBalances)),
  });

  if (__DEV_EVENT_LOG__) {
    logDevEvent('swap-mode', 'selection:start', () => ({
      chainId: input.chainId,
      tokenIn: input.tokenIn.address,
      tokenOut: input.tokenOut.address,
      owner: input.owner,
      nativeWrap: Boolean(local.nativeWrapPair),
      itemCount: buildResult.plan.items.length,
      detectTokens: poolPlan.detectTokens,
    }));
  }

  const selectionResult = await execute({
    chainId: input.chainId,
    source: 'selection-orchestrator',
    plan: buildResult.plan,
  });
  const poolSelection = await capability.resolvePoolSelection({
    chainId: input.chainId,
    tokens,
    plan: poolPlan,
    result: selectionResult,
    execute,
  });
  const { poolKinds, warning } = poolSelection;
  const mode = local.nativeWrapPair ? 'native-wrap' : poolSelection.mode ?? resolveSelectionMode({
    chainId: input.chainId,
    local,
    tokenIn: input.tokenIn,
    tokenOut: input.tokenOut,
    poolKinds,
    v2RoutingEnabled,
  });
  const readBalances = collectTokenBalanceReadValues(selectionResult.values);
  if (input.owner) {
    for (const token of tokens) {
      const balance = readBalances[tokenKey(token)];
      if (balance) setCachedTokenBalance(input.owner, token, balance);
    }
  }
  const result: SelectionOrchestratorResult = {
    mode,
    internalMatch: resolveInternalMatchFromPoolKinds({
      mode,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      poolKinds,
    }),
    poolKinds,
    balances: { ...freshBalances, ...readBalances },
    metadata: collectTokenMetadataReadValues(selectionResult.values, input.chainId),
    warning,
    executionReady: poolSelection.executionReady,
    recipientPolicy: poolSelection.recipientPolicy,
  };

  if (__DEV_EVENT_LOG__) {
    logDevEvent('swap-mode', warning ? 'selection:error' : 'selection:end', () => ({
      chainId: input.chainId,
      mode,
      poolKinds,
      balanceCount: Object.keys(result.balances).length,
      metadataCount: Object.keys(result.metadata).length,
      warning,
    }));
  }
  return result;
}
