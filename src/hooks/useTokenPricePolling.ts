import { useEffect, useRef } from 'preact/hooks';
import type { GeckoTerminalClient } from '../market/geckoterminal';
import { buildPriceCacheKey, getCachedPrices, setCachedPrices } from '../market/price-cache';
import type { Token } from '../routefi/types';
import { usePageVisibility } from './usePageVisibility';

export const PRICE_ACTIVE_POLL_INTERVAL_MS = 15_000;
export const PRICE_IDLE_POLL_INTERVAL_MS = 30_000;
export const PRICE_POLL_INTERVAL_MS = PRICE_ACTIVE_POLL_INTERVAL_MS;

export interface UseTokenPricePollingOptions {
  enabled: boolean;
  client: GeckoTerminalClient;
  network: string | null;
  tokens: Array<Token | undefined>;
  intervalMs?: number;
  onRefreshStart?: () => void;
  onPrices: (prices: Record<string, number>) => void;
}

export function useTokenPricePolling(options: UseTokenPricePollingOptions): void {
  const pageVisible = usePageVisibility();
  const pricesRef = useRef(options.onPrices);
  const refreshStartRef = useRef(options.onRefreshStart);
  pricesRef.current = options.onPrices;
  refreshStartRef.current = options.onRefreshStart;

  const addresses = options.tokens
    .filter((token): token is Token => Boolean(token))
    .map((token) => token.address);
  const priceKey = options.network && addresses.length ? buildPriceCacheKey(options.network, addresses) : '';

  useEffect(() => {
    if (!options.enabled || !options.network || !addresses.length) {
      pricesRef.current({});
      return undefined;
    }
    if (!pageVisible) return undefined;

    let stopped = false;
    const cached = getCachedPrices(priceKey);
    if (cached) pricesRef.current(cached);
    else pricesRef.current({});

    const load = async () => {
      try {
        refreshStartRef.current?.();
        const nextPrices = await options.client.getTokenPrices(options.network as string, addresses);
        if (stopped) return;
        setCachedPrices(priceKey, nextPrices);
        pricesRef.current(nextPrices);
      } catch {
        // USD 价格只用于展示，轮询失败保持静默，避免扰动交易主流程。
      }
    };

    void load();
    const interval = window.setInterval(load, options.intervalMs ?? PRICE_POLL_INTERVAL_MS);
    return () => {
      stopped = true;
      window.clearInterval(interval);
    };
  }, [options.client, options.enabled, options.intervalMs, options.network, pageVisible, priceKey, addresses.join('|')]);
}
