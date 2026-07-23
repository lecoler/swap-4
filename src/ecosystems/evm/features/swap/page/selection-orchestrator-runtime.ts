import type { Dispatch, StateUpdater } from 'preact/hooks';
import { getChain } from '../../../config/chains';
import {
  buildHandlerTaxBuyQuoteFromSellHashItem,
  buildHandlerTaxBuyQuoteFromRouteItem,
  buildHandlerTaxBuyQuoteItem,
  buildHandlerTaxBuyRouteHashFromSellQuoteItem,
  buildHandlerTaxReverseHashItem,
  buildHandlerTaxReverseQuoteItem,
  type HandlerTaxBuyQuoteFromSellEntry,
  type HandlerTaxBuyRouteHashFromSellEntry,
} from '../../../domains/handler/handler-tax-quotes';
import { classifyHandlerTaxBuyRoute } from '../../../domains/handler/handler-tax-route-pair';
import { getHandlerTaxSampleWei } from '../../../domains/handler/handler-config';
import {
  getCachedHandlerTaxReverseRoute,
  setCachedHandlerTaxReverseRoute,
} from '../../../domains/handler/handler-tax-route-cache';
import type {
  HandlerPoolKind,
  HandlerPreparedTaxRoutes,
  HandlerTaxReverseRouteCache,
  HandlerTaxReverseRouteHashEntry,
} from '../../../domains/handler/handler-types';
import type { InternalPoolKind, InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import { buildRouteFiQuoteReadItem, buildRouteFiQuoteResultFromRaw } from '../../../domains/quotes/routefi-onchain-quote-source';
import { createRouteFiQuoteRpcClient } from '../../../domains/routefi/onchain/quote-rpc-client';
import type { QuoteSide } from '../../../domains/quotes/quote-source';
import {
  executeAggregateReadPlan,
  type AggregateReadPlan,
  type AggregateReadResult,
} from '../../../domains/rpc/aggregate-read-plan';
import type { RouteFiOnchainQuoteResult } from '../../../domains/routefi/onchain/types';
import { getRouteFiOnchainConfig } from '../../../domains/routefi/onchain/config';
import type { Address, Token } from '../../../domains/routefi/types';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { resolveSeedAmount } from '../core/seed-amount';
import { resolveRouteFiQuoteFeeModePolicy } from '../core/quote-mode';
import {
  uniqueRouteFiTaxTargets,
} from '../modes/routefi/routefi-mode-init';
import { runSelectionOrchestrator, type SwapMode } from '../orchestration/swap-mode-orchestrator';
import { buildQuoteCacheKey, setCachedPreview } from '../quote/quote-cache';
import { buildQuoteRate, type QuoteRate } from '../quote/quote-estimate';
import { buildQuoteRateCacheKey, getCachedQuoteRate, setCachedQuoteRate } from '../quote/quote-rate-cache';
import {
  buildRouteFiBestRefreshAmountKey,
  buildQuoteRateFromRouteFiRouteEntry,
  buildRouteFiRouteCacheContext,
  getRouteFiDisplayRateCacheEntry,
  requestRouteFiBestRefresh,
} from '../quote/routefi-route-cache';
import { buildPreviewRequest } from '../quote/quote-mapping';
import {
  buildSwapQuoteTimingContextKey,
  recordSwapQuoteTiming,
} from '../quote/swap-quote-timing';
import type { InternalModeInitState } from './swap-page-types';

export interface SelectionOrchestratorRuntimeInput {
  activeAmountRef: { current: string };
  balanceDirtyKey: string;
  balanceDirtyKeyRef: { current: string };
  chainId: number;
  isCancelled: () => boolean;
  owner?: Address;
  quoteSide: QuoteSide;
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
  setQuoteRate: Dispatch<StateUpdater<QuoteRate | undefined>>;
  setReceiveBalance: (balance: string | undefined) => void;
  setSelectionPoolKindReadyKey: Dispatch<StateUpdater<string>>;
  setSelectionPoolKinds: Dispatch<StateUpdater<Record<string, HandlerPoolKind>>>;
  setSelectionTaxRoutesByToken: Dispatch<StateUpdater<Record<string, HandlerPreparedTaxRoutes>>>;
  setSelectionTaxRoutesReadyKey: Dispatch<StateUpdater<string>>;
}

export interface SelectionDisplayRateInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  owner?: Address;
  quoteSide: QuoteSide;
  slippageBps: number;
  activeAmount: string;
}

export async function loadRouteFiDisplayRateForSelection(
  input: SelectionDisplayRateInput,
): Promise<QuoteRate | undefined> {
  if (!input.activeAmount || Number(input.activeAmount) <= 0) return undefined;
  const feeModePolicy = resolveRouteFiQuoteFeeModePolicy(
    input.chainId,
    input.tokenIn.address,
    input.tokenOut.address,
  );
  if (!feeModePolicy.allowed) return undefined;
  const context = {
    chainId: input.chainId,
    inputToken: input.tokenIn,
    outputToken: input.tokenOut,
    payAmount: input.quoteSide === 'exactIn' ? input.activeAmount : '',
    receiveAmount: input.quoteSide === 'exactOut' ? input.activeAmount : '',
    quoteSide: input.quoteSide,
    slippageBps: input.slippageBps,
    feeMode: feeModePolicy.feeMode,
    feeConfigVersion: getChain(input.chainId).feeConfigVersion,
    account: input.owner,
  } satisfies import('../../../domains/quotes/quote-source').QuoteRequestContext;
  const entry = await getRouteFiDisplayRateCacheEntry(buildRouteFiRouteCacheContext(context));
  return entry ? buildQuoteRateFromRouteFiRouteEntry(entry) : undefined;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function isInternalSwapMode(mode: SwapMode): mode is InternalPoolKind {
  return mode === 'fourmeme' || mode === 'flap' || mode === 'openfour';
}

function isPositiveAmount(value: string): boolean {
  const amount = Number(value);
  return Boolean(value) && Number.isFinite(amount) && amount > 0;
}

const routeFiSeedQuoteInFlight = new Map<string, Promise<AggregateReadResult>>();

export function clearRouteFiSeedQuoteInFlight(): void {
  routeFiSeedQuoteInFlight.clear();
}

function executeRouteFiSeedQuote(input: {
  chainId: number;
  quoteKey: string;
  plan: AggregateReadPlan;
}): Promise<AggregateReadResult> {
  const existing = routeFiSeedQuoteInFlight.get(input.quoteKey);
  if (existing) return existing;
  const request = executeAggregateReadPlan({
    chainId: input.chainId,
    source: 'routefi:init',
    client: createRouteFiQuoteRpcClient(input.chainId),
    plan: input.plan,
  });
  routeFiSeedQuoteInFlight.set(input.quoteKey, request);
  const cleanup = () => {
    if (routeFiSeedQuoteInFlight.get(input.quoteKey) === request) routeFiSeedQuoteInFlight.delete(input.quoteKey);
  };
  void request.then(cleanup, cleanup);
  return request;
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
  const timingContextKey = buildSwapQuoteTimingContextKey({
    chainId: input.chainId,
    tokenIn: tokenIn.address,
    tokenOut: tokenOut.address,
    quoteSide: input.quoteSide,
  });
  try {
    const seedAmount = resolveSeedAmount(tokenIn);
    const feeConfigVersion = getChain(input.chainId).feeConfigVersion;
    const feeModePolicy = resolveRouteFiQuoteFeeModePolicy(input.chainId, tokenIn.address, tokenOut.address);
    const displayContext = feeModePolicy.allowed
      ? {
          chainId: input.chainId,
          inputToken: tokenIn,
          outputToken: tokenOut,
          payAmount: '',
          receiveAmount: '',
          quoteSide: input.quoteSide,
          slippageBps: input.slippageBps,
          feeMode: feeModePolicy.feeMode,
          feeConfigVersion,
          account: input.owner,
        } satisfies import('../../../domains/quotes/quote-source').QuoteRequestContext
      : undefined;
    const displayCacheContext = displayContext
      ? buildRouteFiRouteCacheContext(displayContext)
      : undefined;
    // display Rate 不依赖 pool 检测结果；先并行恢复，历史 RouteFi 币对无需等待 selection RPC 才显示估算。
    const persistedRoutePromise = displayCacheContext
      ? getRouteFiDisplayRateCacheEntry(displayCacheContext).catch(() => undefined)
      : Promise.resolve(undefined);
    void persistedRoutePromise.then((persistedRoute) => {
      if (!persistedRoute || input.isCancelled()) return;
      input.setQuoteRate(buildQuoteRateFromRouteFiRouteEntry(persistedRoute));
    });
    if (__DEV_EVENT_LOG__) recordSwapQuoteTiming('selection:start', { contextKey: timingContextKey });
    const selectionPromise = runSelectionOrchestrator({
      chainId: input.chainId,
      tokenIn,
      tokenOut,
      owner: input.owner,
    });
    const selection = await selectionPromise;
    if (input.isCancelled()) {
      if (__DEV_EVENT_LOG__) {
        recordSwapQuoteTiming('selection:resolved', { contextKey: timingContextKey, terminal: true });
      }
      return;
    }
    if (__DEV_EVENT_LOG__) {
      recordSwapQuoteTiming('selection:resolved', {
        contextKey: timingContextKey,
        terminal: selection.mode !== 'routefi',
      });
    }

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
    const activeAmount = input.activeAmountRef.current;
    const hasActiveAmount = isPositiveAmount(activeAmount);
    const discoveryAmount = hasActiveAmount ? activeAmount : seedAmount;
    const discoveryQuoteSide = hasActiveAmount ? input.quoteSide : 'exactIn';
    const discoveryContext = {
      chainId: input.chainId,
      inputToken: tokenIn,
      outputToken: tokenOut,
      payAmount: discoveryQuoteSide === 'exactIn' ? discoveryAmount : '',
      receiveAmount: discoveryQuoteSide === 'exactOut' ? discoveryAmount : '',
      quoteSide: discoveryQuoteSide,
      slippageBps: input.slippageBps,
      feeMode: feeModePolicy.feeMode,
      feeConfigVersion,
      account: input.owner,
    } satisfies import('../../../domains/quotes/quote-source').QuoteRequestContext;
    const discoveryCacheContext = buildRouteFiRouteCacheContext(discoveryContext);
    const feeMode = feeModePolicy.feeMode;
    const routeFiQuoteClient = createRouteFiQuoteRpcClient(input.chainId);
    let rawSeed: RouteFiOnchainQuoteResult | undefined;
    const request = buildPreviewRequest({
      chainId: input.chainId,
      tokenIn,
      tokenOut,
      payAmount: discoveryContext.payAmount,
      receiveAmount: discoveryContext.receiveAmount,
      quoteSide: discoveryQuoteSide === 'exactIn' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
      slippageBps: input.slippageBps,
      feeMode,
      feeConfigVersion,
    });
    const quoteKey = buildQuoteCacheKey(request);
    const initPlan: AggregateReadPlan = {
      items: [buildRouteFiQuoteReadItem({ context: discoveryContext, id: 'routefi.seedQuote', allowFailure: true })],
    };
    const discoverBest = async () => {
      const init = await executeRouteFiSeedQuote({ chainId: input.chainId, quoteKey, plan: initPlan });
      return init.values['routefi.seedQuote'] as RouteFiOnchainQuoteResult | undefined;
    };
    const requestBest = () => requestRouteFiBestRefresh({
      context: discoveryCacheContext,
      amountKey: buildRouteFiBestRefreshAmountKey(discoveryContext),
      priority: hasActiveAmount ? 'user' : 'seed',
      task: discoverBest,
    });
    if (!hasActiveAmount) {
      const rateCacheKey = buildQuoteRateCacheKey(request, 'routefi');
      const cachedRate = getCachedQuoteRate(rateCacheKey);
      if (cachedRate) input.setQuoteRate(cachedRate);
      const discovery = await requestBest();
      rawSeed = discovery.status === 'completed' ? discovery.quote : undefined;
      if (input.isCancelled()) return;
      if (rawSeed?.ok) {
        const seedResult = buildRouteFiQuoteResultFromRaw({
          context: discoveryContext,
          requestKey: quoteKey,
          quote: rawSeed,
        });
        if (input.isCancelled()) return;

        const seedPreview = seedResult.preview;
        if (seedPreview) {
          const nextRate = buildQuoteRate(request, seedPreview, 'seed');
          if (nextRate) {
            setCachedQuoteRate(rateCacheKey, nextRate);
            if (!input.activeAmountRef.current) input.setQuoteRate(nextRate);
          }
          setCachedPreview(input.chainId, quoteKey, seedPreview);
        }
      }
    } else {
      void requestBest().catch(() => undefined);
    }

    const nextTaxRoutes: Record<string, HandlerPreparedTaxRoutes> = {};
    const taxBuyItems: Array<NonNullable<ReturnType<typeof buildHandlerTaxBuyQuoteItem>>> = [];
    const seedSellHashItems: Array<NonNullable<ReturnType<typeof buildHandlerTaxBuyRouteHashFromSellQuoteItem>>> = [];
    const baseToken = getChain(input.chainId).wrappedNative?.address;
    const routeFiConfig = getRouteFiOnchainConfig(input.chainId);
    const handlerTaxSampleWei = getHandlerTaxSampleWei(input.chainId);
    const taxTargets = uniqueRouteFiTaxTargets([tokenIn, tokenOut]);
    for (const target of taxTargets) {
      const address = target.address.toLowerCase();
      const canReuseSeedDirection = Boolean(
        rawSeed?.ok
        && baseToken
        && tokenOut.address.toLowerCase() === address
        && classifyHandlerTaxBuyRoute(rawSeed.route, baseToken, address) !== 'unsupported',
      );
      if (canReuseSeedDirection && rawSeed && baseToken) {
        const family = classifyHandlerTaxBuyRoute(rawSeed.route, baseToken, address);
        if (family === 'v4-family') {
          nextTaxRoutes[address] = { buyQuote: rawSeed };
          continue;
        }
        if (
          handlerTaxSampleWei !== undefined
          && rawSeed.amountIn === handlerTaxSampleWei
          && feeMode === 'FROM_INPUT'
          && routeFiConfig.enabled
          && input.slippageBps === routeFiConfig.defaultSlippageBps
        ) {
          nextTaxRoutes[address] = { buyQuote: rawSeed };
          continue;
        }
        const routeItem = buildHandlerTaxBuyQuoteFromRouteItem({
          chainId: input.chainId,
          targetToken: target,
          route: rawSeed.route,
          allowFailure: true,
        });
        if (routeItem) taxBuyItems.push(routeItem);
        continue;
      }
      if (rawSeed?.ok && baseToken && tokenIn.address.toLowerCase() === address) {
        const sellHashItem = buildHandlerTaxBuyRouteHashFromSellQuoteItem({
          chainId: input.chainId,
          targetToken: target,
          sellQuote: rawSeed,
          baseToken,
          allowFailure: true,
        });
        if (sellHashItem) {
          seedSellHashItems.push(sellHashItem);
          continue;
        }
      }
      const item = buildHandlerTaxBuyQuoteItem({
        chainId: input.chainId,
        targetToken: target,
        allowFailure: true,
      });
      if (item) taxBuyItems.push(item);
    }
    if (seedSellHashItems.length) {
      const seedSellHashes = await executeAggregateReadPlan({
        chainId: input.chainId,
        source: 'routefi:tax-seed-sell-hashes',
        client: routeFiQuoteClient,
        plan: { items: seedSellHashItems },
      });
      if (input.isCancelled()) return;
      const seedSellBuyQuoteItems: Array<NonNullable<ReturnType<typeof buildHandlerTaxBuyQuoteFromSellHashItem>>> = [];
      for (const value of Object.values(seedSellHashes.values)) {
        const hashedRoute = value as HandlerTaxBuyRouteHashFromSellEntry;
        const item = buildHandlerTaxBuyQuoteFromSellHashItem({
          chainId: input.chainId,
          hashedRoute,
          allowFailure: true,
        });
        if (item) seedSellBuyQuoteItems.push(item);
      }
      if (seedSellBuyQuoteItems.length) {
        const seedSellBuyQuotes = await executeAggregateReadPlan({
          chainId: input.chainId,
          source: 'routefi:tax-seed-sell-buy-quotes',
          client: routeFiQuoteClient,
          plan: { items: seedSellBuyQuoteItems },
        });
        if (input.isCancelled()) return;
        for (const value of Object.values(seedSellBuyQuotes.values)) {
          const entry = value as HandlerTaxBuyQuoteFromSellEntry;
          if (!entry.token || !entry.quote?.ok || entry.quote.amountOut <= 0n) continue;
          nextTaxRoutes[entry.token.address.toLowerCase()] = {
            buyQuote: entry.quote,
            sellQuote: entry.sellQuote,
          };
        }
      }
    }
    if (taxBuyItems.length) {
      const taxBuyQuotes = await executeAggregateReadPlan({
        chainId: input.chainId,
        source: 'routefi:tax-buy-routes',
        client: routeFiQuoteClient,
        plan: { items: taxBuyItems },
      });
      if (input.isCancelled()) return;
      for (const [id, value] of Object.entries(taxBuyQuotes.values)) {
        if (!id.startsWith('handler.taxBuyQuote.') && !id.startsWith('handler.taxBuyRouteQuote.')) continue;
        const entry = value as { token?: Token; quote?: RouteFiOnchainQuoteResult };
        if (!entry.token || !entry.quote?.ok || entry.quote.amountOut <= 0n) continue;
        nextTaxRoutes[entry.token.address.toLowerCase()] = { buyQuote: entry.quote };
      }
    }
    const hashItems: Array<NonNullable<ReturnType<typeof buildHandlerTaxReverseHashItem>>> = [];
    const hashedRoutes: HandlerTaxReverseRouteHashEntry[] = [];
    for (const [address, prepared] of Object.entries(nextTaxRoutes)) {
      if (prepared.sellQuote) continue;
      const entry = {
        token: taxTargets.find((token) => token.address.toLowerCase() === address),
        quote: prepared.buyQuote,
      };
      if (!entry.token) continue;
      const cached = getCachedHandlerTaxReverseRoute(
        input.selectionTaxReverseRouteCacheRef.current,
        input.chainId,
        entry.token,
        entry.quote,
      );
      if (cached) {
        hashedRoutes.push(cached);
        continue;
      }
      const hashItem = buildHandlerTaxReverseHashItem({
        chainId: input.chainId,
        targetToken: entry.token,
        buyQuote: entry.quote,
        allowFailure: true,
      });
      if (hashItem) hashItems.push(hashItem);
    }
    if (hashItems.length) {
      const hashes = await executeAggregateReadPlan({
        chainId: input.chainId,
        source: 'routefi:tax-reverse-hashes',
        client: routeFiQuoteClient,
        plan: { items: hashItems },
      });
      if (input.isCancelled()) return;
      for (const [id, value] of Object.entries(hashes.values)) {
        if (!id.startsWith('handler.taxReverseHash.')) continue;
        const entry = value as HandlerTaxReverseRouteHashEntry;
        setCachedHandlerTaxReverseRoute(input.selectionTaxReverseRouteCacheRef.current, input.chainId, entry);
        hashedRoutes.push(entry);
      }
    }

    const reverseQuoteItems = hashedRoutes
      .map((hashedRoute) => buildHandlerTaxReverseQuoteItem({
        chainId: input.chainId,
        hashedRoute,
        allowFailure: true,
      }))
      .filter((item): item is NonNullable<ReturnType<typeof buildHandlerTaxReverseQuoteItem>> => Boolean(item));
    if (reverseQuoteItems.length) {
      const reverseQuotes = await executeAggregateReadPlan({
        chainId: input.chainId,
        source: 'routefi:tax-reverse-routes',
        client: routeFiQuoteClient,
        plan: { items: reverseQuoteItems },
      });
      if (input.isCancelled()) return;
      for (const [id, value] of Object.entries(reverseQuotes.values)) {
        if (!id.startsWith('handler.taxReverseQuote.')) continue;
        const entry = value as { token?: Token; quote?: RouteFiOnchainQuoteResult };
        if (!entry.token || !entry.quote?.ok) continue;
        const address = entry.token.address.toLowerCase();
        const prepared = nextTaxRoutes[address];
        if (prepared) prepared.sellQuote = entry.quote;
      }
    }
    input.setSelectionTaxRoutesByToken(nextTaxRoutes);
    input.setSelectionTaxRoutesReadyKey(input.selectionTaxRoutesKey);
  } catch (selectionError) {
    if (!input.isCancelled() && !isAbortError(selectionError)) fallbackToRouteFi(input);
  }
}
