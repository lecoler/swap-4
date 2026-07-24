import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import type { WalletState } from './wallet-types';

const DEFAULT_TTL_MS = 15_000;
const GAS_PRICE_BUFFER_NUMERATOR = 103n;
const GAS_PRICE_BUFFER_DENOMINATOR = 100n;

const gasPriceCache = new Map<string, { value: string; expiresAt: number }>();
const gasPriceInFlight = new Map<string, Promise<string>>();

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function cacheKey(wallet: WalletState): string {
  return `${wallet.walletId}:${wallet.account.toLowerCase()}:${wallet.chainId}`;
}

function bufferGasPriceWei(value: bigint): string {
  return (
    (value * GAS_PRICE_BUFFER_NUMERATOR + GAS_PRICE_BUFFER_DENOMINATOR - 1n)
    / GAS_PRICE_BUFFER_DENOMINATOR
  ).toString();
}

export function getCachedWalletGasPriceWei(wallet?: WalletState): string | undefined {
  if (!wallet) return undefined;
  const item = gasPriceCache.get(cacheKey(wallet));
  if (!item || item.expiresAt <= now()) return undefined;
  return item.value;
}

function requestWalletGasPriceWei(wallet: WalletState, ttlMs: number): Promise<string> {
  const key = cacheKey(wallet);
  const existing = gasPriceInFlight.get(key);
  if (existing) return existing;

  const promise = wallet.provider.request<string>({ method: 'eth_gasPrice' })
    // 默认档在 RPC 查询成功后统一上浮 3%，缓存、展示、预算与交易共用同一完整 Wei。
    .then((hex) => bufferGasPriceWei(BigInt(hex)))
    .then((value) => {
      gasPriceCache.set(key, { value, expiresAt: now() + ttlMs });
      if (__DEV_EVENT_LOG__) {
        logDevEvent('wallet', 'gas-price:loaded', {
          walletId: wallet.walletId,
          account: wallet.account,
          chainId: wallet.chainId,
          value,
        });
      }
      return value;
    })
    .finally(() => {
      gasPriceInFlight.delete(key);
    });

  gasPriceInFlight.set(key, promise);
  return promise;
}

export function loadWalletGasPriceWei(wallet: WalletState, ttlMs = DEFAULT_TTL_MS): Promise<string> {
  const cached = getCachedWalletGasPriceWei(wallet);
  return cached ? Promise.resolve(cached) : requestWalletGasPriceWei(wallet, ttlMs);
}

export function refreshWalletGasPriceWei(wallet: WalletState, ttlMs = DEFAULT_TTL_MS): Promise<string> {
  return requestWalletGasPriceWei(wallet, ttlMs);
}

export function clearWalletGasPriceCacheForTests(): void {
  gasPriceCache.clear();
  gasPriceInFlight.clear();
}
