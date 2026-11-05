import type { Address } from 'viem';
import type { Token } from '../../../../domains/trading/types';
import { AggregatorClient, stableHash } from '../../../../domains/swap-aggregator/client';
import { getAggregatorDeployment } from '../../../../domains/swap-aggregator/config';
import { getMarketClient } from '../../../../domains/swap-aggregator/market-client';
import { pricePath, pricePathState, pricePoolScope, subscribePricePools, waitForPricePoolDiscovery, waitForPricePools } from '../../../../domains/swap-aggregator/price-pools';
import { createDiscoveryRequest } from '../../../../domains/swap-aggregator/candidate-request';
import type { Classification, PricePool } from '../../../../domains/swap-aggregator/market-types';
import { hasMarketField, MarketField } from '../../../../domains/swap-aggregator/market-types';
import type { QuoteResult } from '../../../../domains/quotes/quote-source';
import { isAggregatorQuote } from '../../../../domains/swap-aggregator/types';
import { quotedPriceLegs, quotePricePath, quotePriceBridgeTokens } from '../../../../domains/swap-aggregator/quote-price-path';
import { quoteConfigReady, waitForQuoteConfig } from '../../../../domains/swap-aggregator/adapter-config';

type PriceContext = { quoteResult?: QuoteResult };
function quotedRoute(chainId:number, context?:PriceContext) {
  const raw = context?.quoteResult?.raw;
  return isAggregatorQuote(raw) && raw.deployment.chainId === chainId ? raw : undefined;
}
const parentCurrencies = (tokens:readonly Token[]) => [...new Set(tokens.flatMap((t) => t.v2Routing?.additionalBaseAddresses ?? []).map((t) => t.toLowerCase() as Address))].sort();
function pathReader(chainId:number, scope:string, anchors:readonly Address[], wrapped:Address, context?:PriceContext, parents:readonly Address[] = []) {
  const quote = quotedRoute(chainId, context), legs = quote ? quotedPriceLegs(quote) : undefined;
  return (token:Address, market?:Classification):readonly PricePool[] | undefined => {
    if (!legs) return withMarketPool(market, pricePath(scope, priceStart(token, market), anchors, wrapped));
    const start = market?.readStatus === 1 && market.executionProtocol === 4 ? market.quoteToken : token;
    const route = quotePricePath(legs, start, anchors, wrapped, (from, excluded) => pricePath(scope, from, anchors, wrapped, excluded), parents);
    // A curve supplies its own first conversion. If its fundraising currency is
    // a route endpoint, only that currency's USD bridge needs a separate source.
    return route ?? (start !== token ? pricePath(scope, start, anchors, wrapped) : undefined);
  };
}

const fixedMarket = (market?:Classification):boolean => market?.readStatus === 1 && market.launchStage === 1
  && [1, 2, 3].includes(market.executionProtocol) && hasMarketField(market, MarketField.market);
// Curves are consumed by the Lens. Verified launch pools precede the fundraising-currency path.
const priceStart = (token:Address, market?:Classification):Address => market?.readStatus === 1 && (market.executionProtocol === 4 || fixedMarket(market)) ? market.quoteToken : token;
const withMarketPool = (market:Classification | undefined, path:readonly PricePool[] | undefined):readonly PricePool[] | undefined =>
  path && fixedMarket(market) ? [market!.pool, ...path] : path;
const priceBasis = (scope:string, market:Classification | undefined, path:readonly PricePool[] | undefined) =>
  stableHash([market?.marketRef ?? null, market?.readStatus ?? 0, market?.launchStage ?? 0,
    market?.executionProtocol ?? 0, market?.quoteToken ?? null, path ?? null, pricePathState(scope, path)]);
export function subscribePriceChanges(chainId:number, tokens:readonly Token[], listener:() => void, context?:PriceContext):() => void {
  if (!quoteConfigReady()) {
    let stopped = false, unsubscribe: (() => void) | undefined;
    void waitForQuoteConfig(chainId).then(() => {
      if (!stopped) { unsubscribe = subscribePriceChanges(chainId, tokens, listener, context);listener(); }
    }).catch(() => undefined);
    return () => { stopped = true;unsubscribe?.(); };
  }
  const client = getMarketClient(chainId), deployment = getAggregatorDeployment(chainId);
  if (!client || !deployment) return () => undefined;
  const scope = pricePoolScope(deployment);
  const pathFor = pathReader(chainId, scope, client.config.priceBases, client.config.priceSources.wrappedNative, context, parentCurrencies(tokens));
  const identity = () => stableHash(tokens.map((t) => {
    const market = client.peek(t.address);
    return priceBasis(scope, market, pathFor(t.address, market));
  }));
  let previous = identity();
  return subscribePricePools(scope, () => {
    const next = identity();if (previous === next) return;
    previous = next;listener();
  });
}

const cache = new Map<string, { at: number;prices: Record<string, number>; paths: Map<string, string> }>();
const pending = new Map<string, Promise<Record<string, number>>>();
const discovery = new Map<string, { at: number;task: Promise<unknown> }>();
export async function getTokenPrices(chainId:number, tokens:readonly Token[], context?:PriceContext):Promise<Record<string, number>> {
  await waitForQuoteConfig(chainId);
  const client = getMarketClient(chainId), deployment = getAggregatorDeployment(chainId);
  if (!client || !deployment) return {};
  const addresses = [...new Set(tokens.map((t) => t.address.toLowerCase() as Address))].sort();
  if (!addresses.length) return {};
  const quote = quotedRoute(chainId, context), parentTokens = parentCurrencies(tokens);
  const key = stableHash([chainId, client.config, deployment.revision, addresses, quote?.routeHash ?? null, parentTokens]);
  const poolScope = pricePoolScope(deployment);
  const markets = new Map(addresses.map((token) => [token, client.peek(token)]));
  const marketFor = (token:Address) => client.peek(token) ?? markets.get(token);
  const startFor = (token:Address) => priceStart(token, marketFor(token));
  const parents = new Set<string>(parentTokens);
  const readPath = pathReader(chainId, poolScope, client.config.priceBases, client.config.priceSources.wrappedNative, context, parentTokens);
  const quotedLegs = quote ? quotedPriceLegs(quote) : undefined;
  const pathFor = (token:Address) => readPath(token, marketFor(token));
  const pathKey = (token:Address) => priceBasis(poolScope, marketFor(token), pathFor(token));
  const previous = cache.get(key);
  const fresh = previous && Date.now() >= previous.at && Date.now() - previous.at < AGGREGATOR_PRICE_MAX_AGE_MS ? previous : undefined;
  // Different quoted routes never share a cached price or an in-flight Lens request.
  let requested = fresh ? addresses.filter((token) => fresh.paths.get(token) !== pathKey(token)) : addresses;
  if (!requested.length) return fresh!.prices;
  const active = pending.get(key);if (active) return active;
  const task = (async () => {
    const attemptedPaths = new Map(fresh?.paths);
    const prices:Record<string, number> = { ...fresh?.prices };
    // A light/full change during a Lens RPC must be consumed before any caller
    // publishes the result, even if the page coalesced its refresh notification.
    for (let attempt = 0; attempt < 3; attempt++) {
      const values = await client.classify(requested);
      requested.forEach((token, i) => markets.set(token, values[i]));
      const paths = new Map<string, readonly PricePool[]>();
      // Missing normal-price sources use a bounded, amount-independent lookup. No route quotes are run.
      await Promise.all(requested.map(async (token, i) => {
        if (values[i].readStatus !== 0 && startFor(token) === token || pathFor(token)) return;
        await waitForPricePoolDiscovery(poolScope, token, () => Boolean(pathFor(token)));
        if (pathFor(token)) return;
        const start = startFor(token), targets = [...(quotedLegs && start === token ? quotePriceBridgeTokens(quotedLegs, start,
          client.config.priceBases, client.config.priceSources.wrappedNative) : [start])]
          .sort((a, b) => Number(parents.has(b.toLowerCase())) - Number(parents.has(a.toLowerCase())));
        // Endpoints share an in-flight parent bridge. A start-currency fallback
        // gets its own lookup only if the preceding bridge cannot price this token.
        for (const from of targets) {
          if (pathFor(token)) return;
          const scope = stableHash([poolScope, client.revision, from]);
          let job = discovery.get(scope);
          if (!job || Date.now() - job.at >= 60_000) {
            job = { at: Date.now(), task: new AggregatorClient(deployment).discover(createDiscoveryRequest(chainId, from, client.config.priceSources.wrappedNative,
              { intermediates: client.config.priceBases, maxHops: 2n })) };
            discovery.set(scope, job);while (discovery.size > 64)discovery.delete(discovery.keys().next().value!);
          }
          await waitForPricePools(poolScope, () => Boolean(pathFor(token)), job.task.catch(() => undefined));
        }
      }));
      for (const token of requested) {
        const path = pathFor(token);if (path)paths.set(token, path);
        attemptedPaths.set(token, pathKey(token));
      }
      const readable = quote ? requested.filter((token) => paths.has(token)) : requested;
      const result = readable.length ? await client.prices(readable, paths) : [];
      for (const token of requested) delete prices[token];
      for (const value of result) {
        const price = Number(value.usdPrice.mantissa) * 10 ** value.usdPrice.exponent10;
        if (value.usdValid && Number.isFinite(price) && price > 0)prices[value.token.toLowerCase()] = price;
      }
      requested = addresses.filter((token) => attemptedPaths.get(token) !== pathKey(token));
      if (requested.length) continue;
      cache.set(key, { at: fresh?.at ?? Date.now(), prices, paths: attemptedPaths });while (cache.size > 64)cache.delete(cache.keys().next().value!);
      return prices;
    }
    throw new Error('AGGREGATOR_PRICE_SOURCE_SUPERSEDED');
  })();
  pending.set(key, task);void task.finally(() => pending.delete(key)).catch(() => undefined);return task;
}
import { AGGREGATOR_PRICE_MAX_AGE_MS } from '../../../../config/timing';
