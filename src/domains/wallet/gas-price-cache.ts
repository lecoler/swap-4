import { createPublicClient, custom } from 'viem';
import { getChain, toViemChain } from '../../config/chains';
import { createPublicReadClient } from '../rpc/public-read-client';
import type { WalletState } from './wallet-types';

const gasPriceCache = new Map<number, string>();
const gasPriceInFlight = new Map<string, Promise<string | undefined>>();

function inFlightKey(input: { chainId: number; wallet?: WalletState }): string {
  return `${input.chainId}:${input.wallet ? 'wallet-fallback' : 'public'}`;
}

async function readGasPriceFromSelectedRpc(chainId: number): Promise<string> {
  return (await createPublicReadClient(chainId).getGasPrice()).toString();
}

async function readGasPriceFromWallet(input: { chainId: number; wallet: WalletState }): Promise<string> {
  const client = createPublicClient({
    chain: toViemChain(getChain(input.chainId)),
    transport: custom(input.wallet.provider, { retryCount: 0 }),
  });
  return (await client.getGasPrice()).toString();
}

export function getCachedDefaultGasPriceWei(chainId: number): string | undefined {
  return gasPriceCache.get(chainId);
}

export async function loadDefaultGasPriceWei(input: {
  chainId: number;
  wallet?: WalletState;
}): Promise<string | undefined> {
  const cached = getCachedDefaultGasPriceWei(input.chainId);
  if (cached) return cached;

  const key = inFlightKey(input);
  const existing = gasPriceInFlight.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const gasPriceWei = await readGasPriceFromSelectedRpc(input.chainId);
      gasPriceCache.set(input.chainId, gasPriceWei);
      return gasPriceWei;
    } catch {
      if (!input.wallet) return undefined;
      try {
        // 统一 read RPC 失败时才回退钱包节点，保留旧版设置弹层的可用性。
        const gasPriceWei = await readGasPriceFromWallet({ chainId: input.chainId, wallet: input.wallet });
        gasPriceCache.set(input.chainId, gasPriceWei);
        return gasPriceWei;
      } catch {
        return undefined;
      }
    }
  })().finally(() => {
    gasPriceInFlight.delete(key);
  });

  gasPriceInFlight.set(key, promise);
  return promise;
}

export function preloadDefaultGasPriceWei(chainId: number): Promise<string | undefined> {
  // gas/fee data 不是合约 view，不能进 Multicall3；这里仅用已测速出的 read RPC 做首屏预热。
  return loadDefaultGasPriceWei({ chainId });
}

export function clearDefaultGasPriceCacheForTests(): void {
  gasPriceCache.clear();
  gasPriceInFlight.clear();
}
