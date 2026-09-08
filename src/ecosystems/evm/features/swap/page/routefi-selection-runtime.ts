import { buildRouteFiQuoteReadItem, buildRouteFiQuoteResultFromRaw } from '../../../domains/quotes/routefi-onchain-quote-source';
import type { QuoteRequestContext, QuoteSide } from '../../../domains/quotes/quote-source';
import {
  executeAggregateReadPlan,
  type AggregateReadPlan,
  type AggregateReadResult,
} from '../../../domains/rpc/aggregate-read-plan';
import { createRouteFiQuoteRpcClient } from '../../../domains/routefi/onchain/quote-rpc-client';
import type { RouteFiOnchainQuoteResult } from '../../../domains/routefi/onchain/types';
import type { Address, FeeMode, Token } from '../../../domains/trading/types';
import { resolveSeedAmount } from '../core/seed-amount';
import { buildQuoteCacheKey, setCachedPreview } from '../quote/quote-cache';
import { buildQuoteRate, type QuoteRate } from '../../../domains/quotes/quote-estimate';
import { buildQuoteRateCacheKey, getCachedQuoteRate, setCachedQuoteRate } from '../quote/quote-rate-cache';
import {
  buildRouteFiBestRefreshAmountKey,
  buildRouteFiRouteCacheContext,
  requestRouteFiBestRefresh,
} from '../../../domains/quotes/cache/routefi-route-cache';
import { buildPreviewRequest } from '../quote/quote-mapping';

export interface RouteFiSelectionPreparationInput {
  activeAmountRef: { current: string };
  chainId: number;
  feeConfigVersion: string;
  feeMode: FeeMode;
  isCancelled: () => boolean;
  owner?: Address;
  quoteSide: QuoteSide;
  refreshActiveRoute: boolean;
  slippageBps: number;
  tokenIn: Token;
  tokenOut: Token;
  setQuoteRate: (rate: QuoteRate | undefined) => void;
}

export interface RouteFiSelectionPreparationResult {
  feeMode: FeeMode;
  rawSeed?: RouteFiOnchainQuoteResult;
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
    if (routeFiSeedQuoteInFlight.get(input.quoteKey) === request) {
      routeFiSeedQuoteInFlight.delete(input.quoteKey);
    }
  };
  void request.then(cleanup, cleanup);
  return request;
}

export async function prepareRouteFiSelection(
  input: RouteFiSelectionPreparationInput,
): Promise<RouteFiSelectionPreparationResult | undefined> {
  const activeAmount = input.activeAmountRef.current;
  const hasActiveAmount = isPositiveAmount(activeAmount);
  const discoveryAmount = hasActiveAmount ? activeAmount : resolveSeedAmount(input.tokenIn);
  const discoveryQuoteSide = hasActiveAmount ? input.quoteSide : 'exactIn';
  const discoveryContext = {
    chainId: input.chainId,
    inputToken: input.tokenIn,
    outputToken: input.tokenOut,
    payAmount: discoveryQuoteSide === 'exactIn' ? discoveryAmount : '',
    receiveAmount: discoveryQuoteSide === 'exactOut' ? discoveryAmount : '',
    quoteSide: discoveryQuoteSide,
    slippageBps: input.slippageBps,
    feeMode: input.feeMode,
    feeConfigVersion: input.feeConfigVersion,
    account: input.owner,
  } satisfies QuoteRequestContext;
  const discoveryCacheContext = buildRouteFiRouteCacheContext(discoveryContext);
  const request = buildPreviewRequest({
    chainId: input.chainId,
    tokenIn: input.tokenIn,
    tokenOut: input.tokenOut,
    payAmount: discoveryContext.payAmount,
    receiveAmount: discoveryContext.receiveAmount,
    quoteSide: discoveryQuoteSide === 'exactIn' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
    slippageBps: input.slippageBps,
    feeMode: input.feeMode,
    feeConfigVersion: input.feeConfigVersion,
  });
  const quoteKey = buildQuoteCacheKey(request);
  const initPlan: AggregateReadPlan = {
    items: [
      buildRouteFiQuoteReadItem({
        context: discoveryContext,
        id: 'routefi.seedQuote',
        allowFailure: true,
      }),
    ],
  };
  const discoverBest = async (): Promise<RouteFiOnchainQuoteResult | undefined> => {
    const init = await executeRouteFiSeedQuote({
      chainId: input.chainId,
      quoteKey,
      plan: initPlan,
    });
    return init.values['routefi.seedQuote'] as RouteFiOnchainQuoteResult | undefined;
  };
  const requestBest = () => requestRouteFiBestRefresh({
    context: discoveryCacheContext,
    amountKey: buildRouteFiBestRefreshAmountKey(discoveryContext),
    priority: hasActiveAmount ? 'user' : 'seed',
    task: discoverBest,
  });

  if (hasActiveAmount) {
    if (input.refreshActiveRoute) void requestBest().catch(() => undefined);
    return { feeMode: input.feeMode };
  }

  const rateCacheKey = buildQuoteRateCacheKey(request, 'routefi');
  const cachedRate = getCachedQuoteRate(rateCacheKey);
  if (cachedRate) input.setQuoteRate(cachedRate);
  const discovery = await requestBest();
  const rawSeed = discovery.status === 'completed' ? discovery.quote : undefined;
  if (input.isCancelled()) return undefined;
  if (rawSeed?.ok) {
    const seedResult = buildRouteFiQuoteResultFromRaw({
      context: discoveryContext,
      requestKey: quoteKey,
      quote: rawSeed,
    });
    if (input.isCancelled()) return undefined;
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
  return { feeMode: input.feeMode, rawSeed };
}
