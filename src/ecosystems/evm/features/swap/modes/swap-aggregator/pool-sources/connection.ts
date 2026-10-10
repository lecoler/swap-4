export const POOL_QUOTE_ENDPOINT = 'https://api.muskswap.club/pools/quote';

/** Overlap DNS/TLS setup with selection; no pool, balance or RPC request. */
export function warmPoolQuoteConnection(endpoint = POOL_QUOTE_ENDPOINT) {
  if (typeof document === 'undefined') return;
  const origin = new URL(endpoint).origin;
  if ([...document.querySelectorAll<HTMLLinkElement>('link[rel="preconnect"]')].some((link) => link.href === `${origin}/`)) return;
  const link = document.createElement('link');
  link.rel = 'preconnect';link.href = origin;link.crossOrigin = 'anonymous';document.head.appendChild(link);
}
