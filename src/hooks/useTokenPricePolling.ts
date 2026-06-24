import { useEffect, useRef } from 'preact/hooks';
import { buildPriceCacheKey, getCachedPrices, setCachedPrices } from '../market/price-cache';
import type { Token } from '../routefi/types';
import { usePageVisibility } from './usePageVisibility';

export const PRICE_ACTIVE_POLL_INTERVAL_MS = 15_000;
export const PRICE_IDLE_POLL_INTERVAL_MS = 30_000;
export const PRICE_POLL_INTERVAL_MS = PRICE_ACTIVE_POLL_INTERVAL_MS;

export interface TokenPriceClient {
  getTokenPrices(chainId: number, tokens: readonly Token[]): Promise<Record<string, number>>;
}

export interface UseTokenPricePollingOptions {
  enabled: boolean;
  client: TokenPriceClient;
  chainId: number | null;
  tokens: Array<Token | undefined>;
  intervalMs?: number;
  runImmediately?: boolean;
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
  const activeTokens = options.tokens.filter((token): token is Token => Boolean(token));
  const priceKey = options.chainId && addresses.length ? buildPriceCacheKey(`handler:${options.chainId}`, addresses) : '';

  useEffect(() => {
    if (!options.enabled || !options.chainId || !activeTokens.length) {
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
        const nextPrices = await options.client.getTokenPrices(options.chainId as number, activeTokens);
        if (stopped) return;
        setCachedPrices(priceKey, nextPrices);
        pricesRef.current(nextPrices);
      } catch {
        // USD 价格只用于展示，轮询失败保持静默，避免扰动交易主流程。
      }
    };

    // 首屏无金额输入时允许调用方关闭立即请求，只保留缓存展示和后续轮询，避免价格接口抢首屏资源。
    if (options.runImmediately !== false) void load();
    const interval = window.setInterval(load, options.intervalMs ?? PRICE_POLL_INTERVAL_MS);
    return () => {
      stopped = true;
      window.clearInterval(interval);
    };
  }, [options.client, options.enabled, options.intervalMs, options.chainId, options.runImmediately, pageVisible, priceKey, addresses.join('|')]);
}
