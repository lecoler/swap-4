import { useEffect, useRef } from 'preact/hooks';
import { buildPriceCacheKey, getCachedPrices, setCachedPrices } from '../domains/market/price-cache';
import type { Token } from '../domains/routefi/types';
import { usePageVisibility } from './usePageVisibility';
import { globalRefreshScheduler } from '../shared/scheduler/global-refresh-scheduler';
import type { HandlerPoolKind } from '../domains/handler/handler-types';

export const PRICE_ACTIVE_POLL_INTERVAL_MS = 1_500;
export const PRICE_IDLE_POLL_INTERVAL_MS = 1_500;
export const PRICE_POLL_INTERVAL_MS = PRICE_ACTIVE_POLL_INTERVAL_MS;

export interface TokenPriceClient {
  getTokenPrices(
    chainId: number,
    tokens: readonly Token[],
    poolKinds?: Record<string, HandlerPoolKind>,
  ): Promise<Record<string, number>>;
}

export interface UseTokenPricePollingOptions {
  enabled: boolean;
  client: TokenPriceClient;
  chainId: number | null;
  tokens: Array<Token | undefined>;
  poolKinds?: Record<string, HandlerPoolKind>;
  intervalMs?: number;
  runImmediately?: boolean;
  onRefreshStart?: () => void;
  onPrices: (prices: Record<string, number>) => void;
}

export function buildPoolKindKey(poolKinds: Record<string, HandlerPoolKind> | undefined): string {
  if (!poolKinds) return 'auto';
  return Object.entries(poolKinds)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([address, kind]) => `${address}:${kind}`)
    .join('|');
}

export function buildTokenPricePollingCacheKey(
  chainId: number,
  tokens: readonly Token[],
  poolKinds?: Record<string, HandlerPoolKind>,
): string {
  return buildPriceCacheKey(`handler:${chainId}:${buildPoolKindKey(poolKinds)}`, tokens.map((token) => token.address));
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
  const poolKindKey = buildPoolKindKey(options.poolKinds);
  const priceKey = options.chainId && addresses.length
    ? buildTokenPricePollingCacheKey(options.chainId, activeTokens, options.poolKinds)
    : '';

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
        const nextPrices = await options.client.getTokenPrices(options.chainId as number, activeTokens, options.poolKinds);
        if (stopped) return;
        setCachedPrices(priceKey, nextPrices);
        pricesRef.current(nextPrices);
      } catch {
        // USD 价格只用于展示，轮询失败保持静默，避免扰动交易主流程。
      }
    };

    // 首轮价格直接发起，避免依赖 USD 价格的 V3 总预算等首屏控件被调度 tick 延后一拍。
    if (options.runImmediately !== false) void load();
    const intervalMs = options.intervalMs ?? PRICE_POLL_INTERVAL_MS;
    const handle = globalRefreshScheduler.register({
      id: `token-price:${options.chainId}:${priceKey}`,
      intervalMs,
      run: load,
      visibleOnly: true,
      // 后续刷新交给全局调度器；首轮是否立即读取由上方显式控制。
      runImmediately: false,
      skipIfInFlight: true,
      dependencyKey: () => priceKey,
    });
    return () => {
      stopped = true;
      handle.unregister();
    };
  }, [options.client, options.enabled, options.intervalMs, options.chainId, options.poolKinds, options.runImmediately, pageVisible, priceKey, poolKindKey, addresses.join('|')]);
}
