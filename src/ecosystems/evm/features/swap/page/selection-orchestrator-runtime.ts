import type { Dispatch, StateUpdater } from 'preact/hooks';
import type {
  HandlerPoolKind,
} from '../../../domains/handler/handler-types';
import type { QuoteRate } from '../../../domains/quotes/quote-estimate';
import type { QuoteSide } from '../../../domains/quotes/quote-source';
import {
  buildSwapQuoteTimingContextKey,
  recordSwapQuoteTiming,
} from '../../../domains/quotes/quote-timing';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import type { Address, Token } from '../../../domains/trading/types';
import { resolveOnchainQuoteFeeModePolicy } from '../core/quote-mode';
import { selectionPolicyForMode } from '../modes/standard-mode-policy';
import {
  isStandardOnchainSwapMode,
  standardSwapModeForChain,
} from '../orchestration/local-selection';
import {
  type SwapMode,
} from '../orchestration/swap-mode-orchestrator';
import type { SelectionDisplayRateInput } from './selection-display-rate';
import { recoverSelectionFailure } from './selection-failure';

export type { SelectionDisplayRateInput };

export function loadOnchainDisplayRateForSelection(input: SelectionDisplayRateInput) {
  const policy = selectionPolicyForMode(standardSwapModeForChain(input.chainId));
  if (!policy.displayRate) return Promise.resolve(undefined);
  if (policy.selectionSource) return import('../modes/selection-quote').then((m) => m.readSelectionQuoteRate(policy.selectionSource!, input));
  return Promise.resolve(undefined);
}

function loadPersistedOnchainDisplayRateForSelection(
  input: Omit<SelectionDisplayRateInput, 'activeAmount'>,
) {
  const policy = selectionPolicyForMode(standardSwapModeForChain(input.chainId));
  if (!policy.displayRate) return Promise.resolve(undefined);
  if (policy.selectionSource) return import('../modes/selection-quote').then((m) => m.readSelectionQuoteRate(policy.selectionSource!, input));
  return Promise.resolve(undefined);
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
  selectionPoolTypeKey: string;
  slippageBps: number;
  tokenIn: Token;
  tokenOut: Token;
  setActiveSwapMode: Dispatch<StateUpdater<SwapMode>>;
  setError: Dispatch<StateUpdater<string>>;
  setPayBalance: (balance: string | undefined) => void;
  setQuoteRate: (rate: QuoteRate | undefined) => void;
  setReceiveBalance: (balance: string | undefined) => void;
  setSelectionPoolKindReadyKey: Dispatch<StateUpdater<string>>;
  setSelectionPoolKinds: Dispatch<StateUpdater<Record<string, HandlerPoolKind>>>;
  setRecipientPolicy?: (policy: 'custom' | 'payer') => void;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export async function restoreSelectionDisplayRate(input: SelectionOrchestratorRuntimeInput):Promise<void> {
  const rate = await loadOnchainDisplayRateForSelection({ chainId: input.chainId, tokenIn: input.tokenIn, tokenOut: input.tokenOut,
    owner: input.owner, recipient: input.recipient, quoteSide: input.quoteSide, slippageBps: input.slippageBps, activeAmount: input.activeAmountRef.current });
  if (!input.isCancelled() && rate) input.setQuoteRate(rate);
}

export async function preloadSelectionChainRuntime(chainId: number): Promise<void> {
  const runtime = await import('../orchestration/swap-mode-orchestrator');
  await runtime.loadChainSelectionCapability(chainId);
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
    if (input.isCancelled()) return;
    const { runSelectionOrchestrator } = await import('../orchestration/swap-mode-orchestrator');
    const selection = await runSelectionOrchestrator({
      chainId: input.chainId,
      tokenIn,
      tokenOut,
      owner: input.owner,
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
    input.setSelectionPoolKinds(selection.poolKinds);
    input.setSelectionPoolKindReadyKey(selection.executionReady === false ? '' : input.selectionPoolTypeKey);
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
      return;
    }
    if (!feeModePolicy.allowed) {
      return;
    }
    const selectionSource = selectionPolicyForMode(selection.mode).selectionSource;
    if (selectionSource && input.signal) {
      // Optional preparation cannot turn a successful classification into a failure.
      void import('../modes/selection-quote').then((m) => m.warmSelectionQuote(selectionSource, { ...input, balances: selection.balances }, {
        signal: input.signal!, hasAmount: () => input.isCancelled() || Number(input.activeAmountRef.current) > 0,
        onRate: (rate) => { if (!input.isCancelled()) input.setQuoteRate(rate); },
      })).catch(() => undefined);
    }
  } catch (selectionError) {
    if (!input.isCancelled() && !isAbortError(selectionError)) {
      await recoverSelectionFailure(input);
    }
  }
}
