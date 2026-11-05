import { getChain, ZERO_ADDRESS } from '../../../../config/chains';
import { getMarketClient } from '../../../../domains/swap-aggregator/market-client';
import { mapMarketDetails, marketPairTokens } from '../../../../domains/swap-aggregator/market-mapper';
import type { MarketDetailsContext } from '../../../../domains/trading/market-details';
import type { Token } from '../../../../domains/trading/types';
import { readTokenMetadataInfoMulticall } from '../../../../domains/wallet/token-metadata-reader';
import { checkAborted } from '../../../../../../shared/async/abort';
import { waitForQuoteConfig } from '../../../../domains/swap-aggregator/adapter-config';
const knownTokens = new Map<string, Token>();
export async function loadAggregatorMarketDetails(context:MarketDetailsContext, revision:string, signal:AbortSignal) {
  await waitForQuoteConfig(context.chainId);
  checkAborted(signal);const client = getMarketClient(context.chainId);if (!client) throw new Error('MARKET_DEPLOYMENT_UNAVAILABLE');
  const tokens = [context.tokenIn, context.tokenOut];const classification = await client.classify(tokens.map((t) => t.address));
  checkAborted(signal);const info = await client.inspect(classification);checkAborted(signal);
  const metadataTokens = new Map<string, Token>([[ZERO_ADDRESS, { ...getChain(context.chainId).nativeCurrency, chainId: context.chainId, address: ZERO_ADDRESS }],
    ...tokens.map((t):[string, Token] => [t.address.toLowerCase(), t])]);
  const missing = [...new Set(info.flatMap((v) => [v.classification.quoteToken, v.availableToken]))].filter((a) => !metadataTokens.has(a.toLowerCase()));
  for (const a of missing) { const token = knownTokens.get(`${context.chainId}:${a.toLowerCase()}`);if (token) metadataTokens.set(a.toLowerCase(), token); }
  const need = missing.filter((a) => !metadataTokens.has(a.toLowerCase()));
  if (need.length) {
    const metadata = await readTokenMetadataInfoMulticall(context.chainId, need).catch(() => ({}));
    for (const value of Object.values(metadata)) if (value.decimals !== undefined) {
      const token = { ...value, decimals: value.decimals };
      metadataTokens.set(value.address.toLowerCase(), token);knownTokens.set(`${context.chainId}:${value.address.toLowerCase()}`, token);
    }
    while (knownTokens.size > 128) knownTokens.delete(knownTokens.keys().next().value!);
  }
  checkAborted(signal);
  const decimals = new Map([...metadataTokens].map(([address, token]) => [address, token.decimals]));
  return { ...mapMarketDetails(info, tokens, revision, decimals), pairTokens: marketPairTokens(info.map((v) => v.classification), [...metadataTokens.values()]) };
}
