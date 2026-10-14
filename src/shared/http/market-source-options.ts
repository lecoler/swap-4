import type { SourceRequestOptions } from './source-transport';

const PROXY = 'https://api.muskswap.club/market';

/** Only the public data paths implemented by our fixed upstream proxy opt in. */
export function marketSourceOptions(input: string): SourceRequestOptions {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return {};
  const source = url.hostname === 'api.dexscreener.com' && url.pathname.startsWith('/token-pairs/v1/') ? 'dexscreener'
    : url.hostname === 'api.geckoterminal.com' && /^\/api\/v2\/networks\/[^/]+\/(tokens\/[^/]+\/pools|pools\/[^/]+\/ohlcv\/(minute|hour|day))$/.test(url.pathname) ? 'geckoterminal' : undefined;
  return source ? { source, proxyUrl: `${PROXY}/${source}${url.pathname}${url.search}`,
    directTimeoutMs: 2000, proxyCacheMs: 5000, retry429: true } : {};
}
