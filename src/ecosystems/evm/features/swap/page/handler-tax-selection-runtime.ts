import { getChain } from '../../../config/chains';
import {
  getHandlerTaxSampleWei,
  handlerSupportsIndependentTaxProtocols,
} from '../../../domains/handler/handler-config';
import {
  buildHandlerTaxBuyQuoteFromRouteItem,
  buildHandlerTaxBuyQuoteFromSellHashItem,
  buildHandlerTaxBuyQuoteItem,
  buildHandlerTaxBuyRouteHashFromSellQuoteItem,
  buildHandlerTaxReverseHashItem,
  buildHandlerTaxReverseQuoteItem,
  type HandlerTaxBuyQuoteFromSellEntry,
  type HandlerTaxBuyRouteHashFromSellEntry,
} from '../../../domains/handler/handler-tax-quotes';
import { getCachedHandlerTaxReverseRoute, setCachedHandlerTaxReverseRoute } from '../../../domains/handler/handler-tax-route-cache';
import { inspectHandlerTaxBuyRoute } from '../../../domains/handler/handler-tax-route-pair';
import type {
  HandlerPreparedTaxRoutes,
  HandlerTaxReverseRouteCache,
  HandlerTaxReverseRouteHashEntry,
} from '../../../domains/handler/handler-types';
import { executeAggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import { createRouteFiQuoteRpcClient } from '../../../domains/routefi/onchain/quote-rpc-client';
import { getRouteFiOnchainConfig } from '../../../domains/routefi/onchain/config';
import type { RouteFiOnchainQuoteResult } from '../../../domains/routefi/onchain/types';
import type { FeeMode, Token } from '../../../domains/trading/types';
import { uniqueRouteFiTaxTargets } from '../modes/routefi/routefi-mode-init';

export interface HandlerTaxSelectionPreparationInput {
  chainId: number;
  feeMode: FeeMode;
  isCancelled: () => boolean;
  rawSeed?: RouteFiOnchainQuoteResult;
  reverseRouteCache: HandlerTaxReverseRouteCache;
  slippageBps: number;
  tokenIn: Token;
  tokenOut: Token;
}

export async function prepareHandlerTaxRoutesForSelection(
  input: HandlerTaxSelectionPreparationInput,
): Promise<Record<string, HandlerPreparedTaxRoutes> | undefined> {
  const nextTaxRoutes: Record<string, HandlerPreparedTaxRoutes> = {};
  const taxBuyItems: Array<NonNullable<ReturnType<typeof buildHandlerTaxBuyQuoteItem>>> = [];
  const seedSellHashItems: Array<NonNullable<ReturnType<typeof buildHandlerTaxBuyRouteHashFromSellQuoteItem>>> = [];
  const baseToken = getChain(input.chainId).wrappedNative?.address;
  const routeFiConfig = getRouteFiOnchainConfig(input.chainId);
  const handlerTaxSampleWei = getHandlerTaxSampleWei(input.chainId);
  const taxTargets = uniqueRouteFiTaxTargets([input.tokenIn, input.tokenOut]);
  const routeFiQuoteClient = createRouteFiQuoteRpcClient(input.chainId);

  for (const target of taxTargets) {
    const address = target.address.toLowerCase();
    const seedClassification = input.rawSeed?.ok && baseToken
      ? inspectHandlerTaxBuyRoute(input.rawSeed.route, baseToken, address)
      : undefined;
    const canReuseSeedDirection = Boolean(
      input.rawSeed?.ok
      && baseToken
      && input.tokenOut.address.toLowerCase() === address
      && seedClassification
      && (
        seedClassification.family === 'paired-route-candidate'
        || (
          seedClassification.family === 'independent-route-candidate'
          && handlerSupportsIndependentTaxProtocols(
            input.chainId,
            seedClassification.independentProtocolTypes,
          )
        )
      ),
    );
    if (canReuseSeedDirection && input.rawSeed && baseToken) {
      if (seedClassification?.family === 'independent-route-candidate') {
        nextTaxRoutes[address] = { buyQuote: input.rawSeed };
        continue;
      }
      if (
        handlerTaxSampleWei !== undefined
        && input.rawSeed.amountIn === handlerTaxSampleWei
        && input.feeMode === 'FROM_INPUT'
        && routeFiConfig.enabled
        && input.slippageBps === routeFiConfig.defaultSlippageBps
      ) {
        nextTaxRoutes[address] = { buyQuote: input.rawSeed };
        continue;
      }
      const routeItem = buildHandlerTaxBuyQuoteFromRouteItem({
        chainId: input.chainId,
        targetToken: target,
        route: input.rawSeed.route,
        allowFailure: true,
      });
      if (routeItem) taxBuyItems.push(routeItem);
      continue;
    }
    if (input.rawSeed?.ok && baseToken && input.tokenIn.address.toLowerCase() === address) {
      const sellHashItem = buildHandlerTaxBuyRouteHashFromSellQuoteItem({
        chainId: input.chainId,
        targetToken: target,
        sellQuote: input.rawSeed,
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
    if (input.isCancelled()) return undefined;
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
      if (input.isCancelled()) return undefined;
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
    if (input.isCancelled()) return undefined;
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
    const token = taxTargets.find((candidate) => candidate.address.toLowerCase() === address);
    if (!token) continue;
    const cached = getCachedHandlerTaxReverseRoute(
      input.reverseRouteCache,
      input.chainId,
      token,
      prepared.buyQuote,
    );
    if (cached) {
      hashedRoutes.push(cached);
      continue;
    }
    const hashItem = buildHandlerTaxReverseHashItem({
      chainId: input.chainId,
      targetToken: token,
      buyQuote: prepared.buyQuote,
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
    if (input.isCancelled()) return undefined;
    for (const [id, value] of Object.entries(hashes.values)) {
      if (!id.startsWith('handler.taxReverseHash.')) continue;
      const entry = value as HandlerTaxReverseRouteHashEntry;
      setCachedHandlerTaxReverseRoute(input.reverseRouteCache, input.chainId, entry);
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
    if (input.isCancelled()) return undefined;
    for (const [id, value] of Object.entries(reverseQuotes.values)) {
      if (!id.startsWith('handler.taxReverseQuote.')) continue;
      const entry = value as { token?: Token; quote?: RouteFiOnchainQuoteResult };
      if (!entry.token || !entry.quote?.ok) continue;
      const prepared = nextTaxRoutes[entry.token.address.toLowerCase()];
      if (prepared) prepared.sellQuote = entry.quote;
    }
  }
  return nextTaxRoutes;
}
