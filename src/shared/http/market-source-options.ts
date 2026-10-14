import type { SourceRequestOptions } from './source-transport';

const PROXY = 'https://api.muskswap.club/market';

/** Only the public data paths implemented by our fixed upstream proxy opt in. */
export function marketSourceOptions(input: string): SourceRequestOptions {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return {};
  // Keep path syntax aligned with backend/proxy/market-maps.conf; support is decided upstream.
  const source = url.hostname === 'api.dexscreener.com' && /^\/token-pairs\/v1\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._~:-]+$/.test(url.pathname) && !url.search ? 'dexscreener'
    : url.hostname === 'api.geckoterminal.com' && /^\/api\/v2\/networks\/[a-zA-Z0-9_-]+\/(tokens\/[a-zA-Z0-9._~:-]+\/pools|pools\/[a-zA-Z0-9._~:-]+\/ohlcv\/(minute|hour|day))$/.test(url.pathname) ? 'geckoterminal' : undefined;
  return source ? { source, proxyUrl: `${PROXY}/${source}${url.pathname}${url.search}`,
    directTimeoutMs: 2000, proxyCacheMs: 5000, retry429: true } : {};
}
