import { getChain, ZERO_ADDRESS } from '../../../../config/chains';
import { getMarketClient } from '../../../../domains/swap-aggregator/market-client';
import { mapMarketDetails } from '../../../../domains/swap-aggregator/market-mapper';
import type { MarketDetailsContext } from '../../../../domains/trading/market-details';
import { readTokenMetadataInfoMulticall } from '../../../../domains/wallet/token-metadata-reader';
const knownDecimals = new Map<string, number>();
export async function loadAggregatorMarketDetails(context:MarketDetailsContext, revision:string, signal:AbortSignal) {
  signal.throwIfAborted();const client = getMarketClient(context.chainId);if (!client) throw new Error('MARKET_DEPLOYMENT_UNAVAILABLE');
  const tokens = [context.tokenIn, context.tokenOut];const classification = await client.classify(tokens.map((t) => t.address));
  signal.throwIfAborted();const info = await client.inspect(classification);signal.throwIfAborted();
  const decimals = new Map(tokens.map((t) => [t.address.toLowerCase(), t.decimals]));
  decimals.set(ZERO_ADDRESS, getChain(context.chainId).nativeCurrency.decimals);
  const missing = [...new Set(info.flatMap((v) => [v.classification.quoteToken, v.availableToken]))].filter((a) => !decimals.has(a.toLowerCase()));
  for (const a of missing) { const d = knownDecimals.get(`${context.chainId}:${a.toLowerCase()}`);if (d !== undefined)decimals.set(a.toLowerCase(), d); }
  const need = missing.filter((a) => !decimals.has(a.toLowerCase()));
  if (need.length) {
    const metadata = await readTokenMetadataInfoMulticall(context.chainId, need).catch(() => ({}));
    for (const value of Object.values(metadata)) if (value.decimals !== undefined) { decimals.set(value.address.toLowerCase(), value.decimals);knownDecimals.set(`${context.chainId}:${value.address.toLowerCase()}`, value.decimals); }
  }
  signal.throwIfAborted();return mapMarketDetails(info, tokens, revision, decimals);
}
