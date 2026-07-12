import type { Dispatch, StateUpdater } from 'preact/hooks';
import { getChain } from '../../../config/chains';
import { buildHandlerTaxSellQuoteItem } from '../../../domains/handler/handler-tax-quotes';
import type { HandlerPoolKind, HandlerPreparedTaxRoutes } from '../../../domains/handler/handler-types';
import type { InternalPoolKind, InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import { buildRouteFiQuoteResultFromRaw } from '../../../domains/quotes/routefi-onchain-quote-source';
import { executeAggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import type { RouteFiOnchainQuoteResult } from '../../../domains/routefi/onchain/types';
import type { Address, Token } from '../../../domains/routefi/types';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { resolveSeedAmount } from '../core/seed-amount';
import { resolveRouteFiQuoteFeeModePolicy } from '../core/quote-mode';
import { buildRouteFiModeInitPlan, buildRouteFiSeedContext } from '../modes/routefi/routefi-mode-init';
import { runSelectionOrchestrator, type SwapMode } from '../orchestration/swap-mode-orchestrator';
import { buildQuoteCacheKey, setCachedPreview } from '../quote/quote-cache';
import { buildQuoteRate, type QuoteRate } from '../quote/quote-estimate';
import { buildPreviewRequest } from '../quote/quote-mapping';
import type { InternalModeInitState } from './swap-page-types';

export interface SelectionOrchestratorRuntimeInput {
  activeAmountRef: { current: string };
  balanceDirtyKey: string;
  balanceDirtyKeyRef: { current: string };
  chainId: number;
  isCancelled: () => boolean;
  owner?: Address;
  selectionPoolTypeKey: string;
  selectionTaxRoutesKey: string;
  slippageBps: number;
  tokenIn: Token;
  tokenOut: Token;
  setActiveInternalMatch: Dispatch<StateUpdater<InternalPoolMatch | undefined>>;
  setActiveSwapMode: Dispatch<StateUpdater<SwapMode>>;
  setError: Dispatch<StateUpdater<string>>;
  setInternalModeInitState: Dispatch<StateUpdater<InternalModeInitState | undefined>>;
  setInternalModeKind: Dispatch<StateUpdater<InternalPoolKind | undefined>>;
  setPayBalance: Dispatch<StateUpdater<string | undefined>>;
  setQuoteRate: Dispatch<StateUpdater<QuoteRate | undefined>>;
  setReceiveBalance: Dispatch<StateUpdater<string | undefined>>;
  setSeedQuoteResult: Dispatch<StateUpdater<QuoteResult | undefined>>;
  setSelectionPoolKindReadyKey: Dispatch<StateUpdater<string>>;
  setSelectionPoolKinds: Dispatch<StateUpdater<Record<string, HandlerPoolKind>>>;
  setSelectionTaxRoutesByToken: Dispatch<StateUpdater<Record<string, HandlerPreparedTaxRoutes>>>;
  setSelectionTaxRoutesReadyKey: Dispatch<StateUpdater<string>>;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function isInternalSwapMode(mode: SwapMode): mode is InternalPoolKind {
  return mode === 'fourmeme' || mode === 'flap' || mode === 'openfour';
}

function fallbackToRouteFi(input: SelectionOrchestratorRuntimeInput): void {
  input.setActiveSwapMode('routefi');
  input.setActiveInternalMatch(undefined);
  input.setInternalModeInitState(undefined);
  input.setSelectionPoolKinds({});
  input.setSelectionPoolKindReadyKey(input.selectionPoolTypeKey);
  input.setSelectionTaxRoutesByToken({});
  input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);
}

export async function runSelectionOrchestratorRuntime(input: SelectionOrchestratorRuntimeInput): Promise<void> {
  const { tokenIn, tokenOut } = input;
  const quoteSide = 'EXACT_INPUT' as const;
  try {
    const selection = await runSelectionOrchestrator({
      chainId: input.chainId,
      tokenIn,
      tokenOut,
      owner: input.owner,
    });
    if (input.isCancelled()) return;

    input.setActiveSwapMode(selection.mode);
    input.setActiveInternalMatch(selection.internalMatch);
    if (!selection.internalMatch) input.setInternalModeInitState(undefined);
    input.setInternalModeKind(isInternalSwapMode(selection.mode) ? selection.mode : undefined);
    input.setSelectionPoolKinds(selection.poolKinds);
    input.setSelectionPoolKindReadyKey(input.selectionPoolTypeKey);
    if (selection.warning) input.setError(selection.warning);

    const pay = selection.balances[tokenKey(tokenIn)]?.formatted;
    const receive = selection.balances[tokenKey(tokenOut)]?.formatted;
    if (pay !== undefined || receive !== undefined) {
      input.setPayBalance(pay);
      input.setReceiveBalance(receive);
      if (input.balanceDirtyKey) input.balanceDirtyKeyRef.current = input.balanceDirtyKey;
    }

    if (selection.mode !== 'routefi') {
      input.setSelectionTaxRoutesByToken({});
      input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);
      return;
    }

    const seedAmount = resolveSeedAmount(tokenIn);
    const feeConfigVersion = getChain(input.chainId).feeConfigVersion;
    const feeModePolicy = resolveRouteFiQuoteFeeModePolicy(input.chainId, tokenIn.address, tokenOut.address);
    if (!feeModePolicy.allowed) {
      input.setSelectionTaxRoutesByToken({});
      input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);
      return;
    }
    const feeMode = feeModePolicy.feeMode;
    const request = buildPreviewRequest({
      chainId: input.chainId,
      tokenIn,
      tokenOut,
      payAmount: seedAmount,
      receiveAmount: '',
      quoteSide,
      slippageBps: input.slippageBps,
      feeMode,
      feeConfigVersion,
    });
    const quoteKey = buildQuoteCacheKey(request);
    const initPlan = buildRouteFiModeInitPlan({
      chainId: input.chainId,
      tokenIn,
      tokenOut,
      seedAmount,
      slippageBps: input.slippageBps,
      feeMode,
      feeConfigVersion,
      account: input.owner,
    });
    const init = await executeAggregateReadPlan({
      chainId: input.chainId,
      source: 'routefi:init',
      plan: initPlan,
    });
    if (input.isCancelled()) return;

    const nextTaxRoutes: Record<string, HandlerPreparedTaxRoutes> = {};
    const sellQuoteItems = [];
    for (const [id, value] of Object.entries(init.values)) {
      if (!id.startsWith('handler.taxBuyQuote.')) continue;
      const entry = value as { token?: Token; quote?: RouteFiOnchainQuoteResult };
      if (!entry.token || !entry.quote?.ok || entry.quote.amountOut <= 0n) continue;
      const address = entry.token.address.toLowerCase();
      nextTaxRoutes[address] = { buyQuote: entry.quote };
      const sellItem = buildHandlerTaxSellQuoteItem({
        chainId: input.chainId,
        targetToken: entry.token,
        amountIn: entry.quote.amountOut,
        allowFailure: true,
      });
      if (sellItem) sellQuoteItems.push(sellItem);
    }
    if (sellQuoteItems.length) {
      const sellQuotes = await executeAggregateReadPlan({
        chainId: input.chainId,
        source: 'routefi:tax-sell-routes',
        plan: { items: sellQuoteItems },
      });
      if (input.isCancelled()) return;
      for (const [id, value] of Object.entries(sellQuotes.values)) {
        if (!id.startsWith('handler.taxSellQuote.')) continue;
        const entry = value as { token?: Token; quote?: RouteFiOnchainQuoteResult };
        if (!entry.token || !entry.quote?.ok) continue;
        const address = entry.token.address.toLowerCase();
        const prepared = nextTaxRoutes[address];
        if (prepared) prepared.sellQuote = entry.quote;
      }
    }
    input.setSelectionTaxRoutesByToken(nextTaxRoutes);
    input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);

    const rawSeed = init.values['routefi.seedQuote'] as RouteFiOnchainQuoteResult | undefined;
    if (!input.activeAmountRef.current && rawSeed?.ok) {
      const seedContext = buildRouteFiSeedContext({
        chainId: input.chainId,
        tokenIn,
        tokenOut,
        seedAmount,
        slippageBps: input.slippageBps,
        feeMode,
        feeConfigVersion,
        account: input.owner,
      });
      const seedResult = buildRouteFiQuoteResultFromRaw({
        context: seedContext,
        requestKey: quoteKey,
        quote: rawSeed,
      });
      if (input.isCancelled()) return;

      const seedPreview = seedResult.preview;
      if (seedPreview) {
        const nextRate = buildQuoteRate(request, seedPreview, 'seed');
        if (nextRate) input.setQuoteRate(nextRate);
        setCachedPreview(quoteKey, seedPreview);
        input.setSeedQuoteResult(undefined);
      }
    }
  } catch (selectionError) {
    if (!input.isCancelled() && !isAbortError(selectionError)) fallbackToRouteFi(input);
  }
}
