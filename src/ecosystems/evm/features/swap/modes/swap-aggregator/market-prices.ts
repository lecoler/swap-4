import type { Address } from 'viem';
import type { Token } from '../../../../domains/trading/types';
import { AggregatorClient, stableHash } from '../../../../domains/swap-aggregator/client';
import { getAggregatorDeployment } from '../../../../domains/swap-aggregator/config';
import { getMarketClient } from '../../../../domains/swap-aggregator/market-client';
import { pricePath, pricePoolScope, waitForPricePoolDiscovery } from '../../../../domains/swap-aggregator/price-pools';
import { createRobinhoodDiscoveryRequest } from '../../../../domains/swap-aggregator/candidate-request';
import type { PricePool } from '../../../../domains/swap-aggregator/market-types';

const cache = new Map<string, { at: number;prices: Record<string, number> }>();
const pending = new Map<string, Promise<Record<string, number>>>();
const discovery = new Map<string, { at: number;task: Promise<unknown> }>();
export async function getTokenPrices(chainId:number, tokens:readonly Token[]):Promise<Record<string, number>> {
  const client = getMarketClient(chainId), deployment = getAggregatorDeployment(chainId);
  if (!client || !deployment) return {};
  const addresses = [...new Set(tokens.map((t) => t.address.toLowerCase() as Address))].sort();
  if (!addresses.length) return {};
  const key = stableHash([chainId, client.config, deployment.revision, addresses]);
  const previous = cache.get(key);if (previous && Date.now() - previous.at < 15_000) return previous.prices;
  const active = pending.get(key);if (active) return active;
  const task = (async () => {
    const values = await client.classify(addresses);
    const paths = new Map<string, readonly PricePool[]>();
    const poolScope = pricePoolScope(deployment);
    const pathFor = (token:Address) => pricePath(poolScope, token, client.config.priceBases, client.config.priceSources.wrappedNative);
    // Missing normal-price sources use a bounded, amount-independent lookup. No route quotes are run.
    for (let i = 0;i < addresses.length;i++) {
      const token = addresses[i];if (values[i].readStatus !== 0 || pathFor(token)) continue;
      await waitForPricePoolDiscovery(poolScope, token);
      if (pathFor(token)) continue;
      const scope = stableHash([poolScope, client.revision, token]);
      let job = discovery.get(scope);
      if (!job || Date.now() - job.at >= 60_000) {
        job = { at: Date.now(), task: new AggregatorClient(deployment).discover(createRobinhoodDiscoveryRequest(token, client.config.priceSources.wrappedNative,
          { intermediates: client.config.priceBases, maxHops: 2n })) };
        discovery.set(scope, job);while (discovery.size > 64)discovery.delete(discovery.keys().next().value!);
      }
      await job.task.catch(() => undefined);
    }
    for (const token of addresses) { const path = pathFor(token);if (path)paths.set(token, path); }
    const result = await client.prices(addresses, paths);
    const prices:Record<string, number> = {};
    for (const value of result) {
      const price = Number(value.usdPrice.mantissa) * 10 ** value.usdPrice.exponent10;
      if (value.usdValid && Number.isFinite(price) && price > 0)prices[value.token.toLowerCase()] = price;
    }
    cache.set(key, { at: Date.now(), prices });while (cache.size > 64)cache.delete(cache.keys().next().value!);
    return prices;
  })();
  pending.set(key, task);void task.finally(() => pending.delete(key)).catch(() => undefined);return task;
}
