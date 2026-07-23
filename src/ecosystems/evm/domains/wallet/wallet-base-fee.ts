import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import type { WalletState } from './wallet-types';

const DEFAULT_TTL_MS = 12_000;

const baseFeeCache = new Map<string, { value: string; expiresAt: number }>();
const baseFeeInFlight = new Map<string, Promise<string>>();

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function cacheKey(wallet: WalletState): string {
  return `${wallet.walletId}:${wallet.account.toLowerCase()}:${wallet.chainId}`;
}

function parseBaseFee(block: unknown): string {
  if (!block || typeof block !== 'object') throw new Error('BASE_FEE_UNAVAILABLE');
  const baseFeePerGas = (block as { baseFeePerGas?: unknown }).baseFeePerGas;
  if (typeof baseFeePerGas !== 'string' || !/^0x[0-9a-f]+$/i.test(baseFeePerGas)) {
    throw new Error('BASE_FEE_UNAVAILABLE');
  }
  return BigInt(baseFeePerGas).toString();
}

export function getCachedWalletBaseFeeWei(wallet?: WalletState): string | undefined {
  if (!wallet) return undefined;
  const item = baseFeeCache.get(cacheKey(wallet));
  if (!item || item.expiresAt <= now()) return undefined;
  return item.value;
}

export async function loadWalletBaseFeeWei(
  wallet: WalletState,
  ttlMs = DEFAULT_TTL_MS,
): Promise<string> {
  const key = cacheKey(wallet);
  const cached = getCachedWalletBaseFeeWei(wallet);
  if (cached) return cached;
  const existing = baseFeeInFlight.get(key);
  if (existing) return existing;

  const promise = wallet.provider.request({
    method: 'eth_getBlockByNumber',
    params: ['latest', false],
  })
    .then(parseBaseFee)
    .then((value) => {
      baseFeeCache.set(key, { value, expiresAt: now() + ttlMs });
      if (__DEV_EVENT_LOG__) {
        logDevEvent('wallet', 'base-fee:loaded', {
          walletId: wallet.walletId,
          account: wallet.account,
          chainId: wallet.chainId,
          value,
        });
      }
      return value;
    })
    .finally(() => {
      baseFeeInFlight.delete(key);
    });
  baseFeeInFlight.set(key, promise);
  return promise;
}

export function clearWalletBaseFeeCacheForTests(): void {
  baseFeeCache.clear();
  baseFeeInFlight.clear();
}
