import type { Dispatch, StateUpdater } from 'preact/hooks';
import { getChain } from '../../../config/chains';
import { loadEvmChainRegistration } from '../../../config/chain-registry';
import type {
  HandlerPoolKind,
  HandlerPreparedTaxRoutes,
  HandlerTaxReverseRouteCache,
} from '../../../domains/handler/handler-types';
import type { InternalPoolKind, InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import type { QuoteSide } from '../../../domains/quotes/quote-source';
import type { Address, Token } from '../../../domains/trading/types';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { resolveOnchainQuoteFeeModePolicy } from '../core/quote-mode';
import {
  type SwapMode,
} from '../orchestration/swap-mode-orchestrator';
import type { SelectionOrchestratorResult } from '../orchestration/selection-orchestrator-types';
import type { QuoteRate } from '../../../domains/quotes/quote-estimate';
import {
  buildSwapQuoteTimingContextKey,
  recordSwapQuoteTiming,
} from '../../../domains/quotes/quote-timing';
import type { SelectionDisplayRateInput } from './selection-display-rate';
import type { InternalModeInitState } from './swap-page-types';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import { selectionPolicyForMode } from '../modes/standard-mode-policy';
import { recoverSelectionFailure } from './selection-failure';
import {
  isStandardOnchainSwapMode,
  standardSwapModeForChain,
} from '../orchestration/local-selection';

export type { SelectionDisplayRateInput };

export function loadOnchainDisplayRateForSelection(input: SelectionDisplayRateInput) {
  const policy = selectionPolicyForMode(standardSwapModeForChain(input.chainId));
  if (!policy.displayRate) return Promise.resolve(undefined);
  if (policy.selectionSource) return import('../modes/selection-quote').then((m) => m.readSelectionQuoteRate(policy.selectionSource!, input));
  return isUnifiedSwapRuntime(input.chainId)
    ? import('./unified-selection-display-rate')
        .then((runtime) => runtime.loadUnifiedDisplayRateForSelection(input))
    : import('./selection-display-rate')
        .then((runtime) => runtime.loadRouteFiDisplayRateForSelection(input));
}

function loadPersistedOnchainDisplayRateForSelection(
  input: Omit<SelectionDisplayRateInput, 'activeAmount'>,
) {
  const policy = selectionPolicyForMode(standardSwapModeForChain(input.chainId));
  if (!policy.displayRate) return Promise.resolve(undefined);
  if (policy.selectionSource) return import('../modes/selection-quote').then((m) => m.readSelectionQuoteRate(policy.selectionSource!, input));
  return isUnifiedSwapRuntime(input.chainId)
    ? import('./unified-selection-display-rate')
        .then((runtime) => runtime.loadUnifiedDisplayRateForSelection(input))
    : import('./selection-display-rate')
        .then((runtime) => runtime.loadPersistedRouteFiDisplayRateForSelection(input));
}

export interface SelectionOrchestratorRuntimeInput {
  activeAmountRef: { current: string };
  balanceDirtyKey: string;
  balanceDirtyKeyRef: { current: string };
  chainId: number;
  isCancelled: () => boolean;
  signal?: AbortSignal;
  owner?: Address;
  recipient?: Address;
  quoteSide: QuoteSide;
  interactiveSelection?: boolean;
  selectionPoolTypeKey: string;
  selectionTaxRoutesKey: string;
  selectionTaxReverseRouteCacheRef: { current: HandlerTaxReverseRouteCache };
  slippageBps: number;
  tokenIn: Token;
  tokenOut: Token;
  setActiveInternalMatch: Dispatch<StateUpdater<InternalPoolMatch | undefined>>;
  setActiveSwapMode: Dispatch<StateUpdater<SwapMode>>;
  setError: Dispatch<StateUpdater<string>>;
  setInternalModeInitState: Dispatch<StateUpdater<InternalModeInitState | undefined>>;
  setInternalModeKind: Dispatch<StateUpdater<InternalPoolKind | undefined>>;
  setPayBalance: (balance: string | undefined) => void;
  setQuoteRate: (rate: QuoteRate | undefined) => void;
  setReceiveBalance: (balance: string | undefined) => void;
  setSelectionPoolKindReadyKey: Dispatch<StateUpdater<string>>;
  setSelectionPoolKinds: Dispatch<StateUpdater<Record<string, HandlerPoolKind>>>;
  setSelectionTaxRoutesByToken: Dispatch<StateUpdater<Record<string, HandlerPreparedTaxRoutes>>>;
  setSelectionTaxRoutesReadyKey: Dispatch<StateUpdater<string>>;
  setV2Revision: Dispatch<StateUpdater<number>>;
  setRecipientPolicy?: (policy: 'custom' | 'payer') => void;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function isInternalSwapMode(mode: SwapMode): mode is InternalPoolKind {
  return mode === 'fourmeme' || mode === 'flap' || mode === 'openfour' || mode === 'cheese';
}

export async function restoreSelectionDisplayRate(input: SelectionOrchestratorRuntimeInput):Promise<void> {
  const rate = await loadOnchainDisplayRateForSelection({ chainId: input.chainId, tokenIn: input.tokenIn, tokenOut: input.tokenOut,
    owner: input.owner, recipient: input.recipient, quoteSide: input.quoteSide, slippageBps: input.slippageBps, activeAmount: input.activeAmountRef.current });
  if (!input.isCancelled() && rate) input.setQuoteRate(rate);
}

export function preloadSelectionChainRuntime(chainId: number): Promise<void> {
  return loadEvmChainRegistration(chainId).then(async (registration) => {
    if (!registration.core.capabilities.poolDetection) {
      await import('../orchestration/routefi-only-selection-orchestrator');
      return;
    }
    const runtime = await import('../orchestration/swap-mode-orchestrator');
    await runtime.loadChainSelectionCapability(chainId);
  });
}

async function runChainSelection(input: {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  owner?: Address;
  poolDetection: boolean;
}): Promise<SelectionOrchestratorResult> {
  if (!input.poolDetection) {
    const runtime = await import('../orchestration/routefi-only-selection-orchestrator');
    return runtime.runRouteFiOnlySelectionOrchestrator(input);
  }
  const runtime = await import('../orchestration/swap-mode-orchestrator');
  const capability = await runtime.loadChainSelectionCapability(input.chainId);
  return runtime.runSelectionOrchestrator({ ...input, capability });
}

export async function runSelectionOrchestratorRuntime(input: SelectionOrchestratorRuntimeInput): Promise<void> {
  const { tokenIn, tokenOut } = input;
  const timingContextKey = buildSwapQuoteTimingContextKey({
    chainId: input.chainId,
    tokenIn: tokenIn.address,
    tokenOut: tokenOut.address,
    quoteSide: input.quoteSide,
  });
  try {
    const feeConfigVersion = getChain(input.chainId).feeConfigVersion;
    const feeModePolicy = resolveOnchainQuoteFeeModePolicy(
      input.chainId,
      tokenIn.address,
      tokenOut.address,
      Boolean(tokenIn.v2Routing || tokenOut.v2Routing),
    );
    const persistedRoutePromise = feeModePolicy.allowed
      ? loadPersistedOnchainDisplayRateForSelection({
            chainId: input.chainId,
            tokenIn,
            tokenOut,
            owner: input.owner,
            recipient: input.recipient,
            quoteSide: input.quoteSide,
            slippageBps: input.slippageBps,
          }).catch(() => undefined)
      : Promise.resolve(undefined);
    void persistedRoutePromise.then((persistedRate) => {
      if (!persistedRate || input.isCancelled()) return;
      input.setQuoteRate(persistedRate);
    });

    if (__DEV_EVENT_LOG__) recordSwapQuoteTiming('selection:start', { contextKey: timingContextKey });
    const registration = await loadEvmChainRegistration(input.chainId);
    if (input.isCancelled()) return;
    const selection = await runChainSelection({
      chainId: input.chainId,
      tokenIn,
      tokenOut,
      owner: input.owner,
      poolDetection: registration.core.capabilities.poolDetection,
    });
    if (input.isCancelled()) {
      if (__DEV_EVENT_LOG__) {
        recordSwapQuoteTiming('selection:resolved', { contextKey: timingContextKey, terminal: true });
      }
      return;
    }
    if (__DEV_EVENT_LOG__) {
      recordSwapQuoteTiming('selection:resolved', {
        contextKey: timingContextKey,
        terminal: !isStandardOnchainSwapMode(selection.mode),
      });
    }

    input.setActiveSwapMode(selection.mode);
    input.setRecipientPolicy?.(selection.recipientPolicy ?? 'custom');
    input.setActiveInternalMatch(selection.internalMatch);
    if (!selection.internalMatch) input.setInternalModeInitState(undefined);
    input.setInternalModeKind(isInternalSwapMode(selection.mode) ? selection.mode : undefined);
    input.setSelectionPoolKinds(selection.poolKinds);
    input.setSelectionPoolKindReadyKey(selection.executionReady === false ? '' : input.selectionPoolTypeKey);
    if (selection.mode === 'evm-v2-child') {
      input.setV2Revision((revision) => revision + 1);
    }
    if (selection.warning) input.setError(selection.warning);
    if (selection.executionReady === false) { input.setQuoteRate(undefined);return; }

    const pay = selection.balances[tokenKey(tokenIn)]?.formatted;
    const receive = selection.balances[tokenKey(tokenOut)]?.formatted;
    if (pay !== undefined) input.setPayBalance(pay);
    if (receive !== undefined) input.setReceiveBalance(receive);
    if (pay !== undefined && receive !== undefined && input.balanceDirtyKey)
      input.balanceDirtyKeyRef.current = input.balanceDirtyKey;

    if (!isStandardOnchainSwapMode(selection.mode)) {
      input.setQuoteRate(undefined);
      input.setSelectionTaxRoutesByToken({});
      input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);
      return;
    }
    if (!feeModePolicy.allowed) {
      input.setSelectionTaxRoutesByToken({});
      input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);
      return;
    }
    const selectionSource = selectionPolicyForMode(selection.mode).selectionSource;
    if (selectionSource && input.signal) {
      // Optional preparation cannot turn a successful classification into a failure.
      void import('../modes/selection-quote').then((m) => m.warmSelectionQuote(selectionSource, input, {
        signal: input.signal!, hasAmount: () => input.isCancelled() || Number(input.activeAmountRef.current) > 0,
        onRate: (rate) => { if (!input.isCancelled()) input.setQuoteRate(rate); },
      })).catch(() => undefined);
    }
    if (!selectionPolicyForMode(selection.mode).prepareTaxRoutes) {
      input.setSelectionTaxRoutesByToken({});
      input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);
      return;
    }

    const routeFiRuntime = await import('./routefi-selection-runtime');
    const routeFiPreparation = await routeFiRuntime.prepareRouteFiSelection({
      activeAmountRef: input.activeAmountRef,
      chainId: input.chainId,
      feeConfigVersion,
      feeMode: feeModePolicy.feeMode,
      isCancelled: input.isCancelled,
      owner: input.owner,
      quoteSide: input.quoteSide,
      refreshActiveRoute: Boolean(input.interactiveSelection),
      slippageBps: input.slippageBps,
      tokenIn,
      tokenOut,
      setQuoteRate: input.setQuoteRate,
    });
    if (!routeFiPreparation || input.isCancelled()) return;

    const handlerLoader = registration.loaders.handlerStrategy;
    if (!handlerLoader) {
      input.setSelectionTaxRoutesByToken({});
      input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);
      return;
    }
    const handlerRuntime = await handlerLoader();
    if (input.isCancelled()) return;
    const nextTaxRoutes = await handlerRuntime.prepareHandlerTaxRoutesForSelection({
      chainId: input.chainId,
      feeMode: routeFiPreparation.feeMode,
      isCancelled: input.isCancelled,
      rawSeed: routeFiPreparation.rawSeed,
      reverseRouteCache: input.selectionTaxReverseRouteCacheRef.current,
      slippageBps: input.slippageBps,
      tokenIn,
      tokenOut,
    });
    if (!nextTaxRoutes || input.isCancelled()) return;
    input.setSelectionTaxRoutesByToken(nextTaxRoutes);
    input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);
  } catch (selectionError) {
    if (!input.isCancelled() && !isAbortError(selectionError)) {
      if (await recoverSelectionFailure(input)) {
        input.setSelectionTaxRoutesByToken({});input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);
      }
    }
  }
}
