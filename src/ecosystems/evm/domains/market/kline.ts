import { createGeckoKlineClient } from '../../../../shared/market/gecko-kline-client';
const geckoClient = /* @__PURE__ */ createGeckoKlineClient();
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { isHexAddress } from '../tokens/address-format';
export { KLINE_WINDOWS, type KlinePoint, type KlineWindow } from '../../../../shared/market/kline';
import type { KlinePoint, KlineWindow } from '../../../../shared/market/kline';

export interface KlineTokenRef {
  chainId?: number;
  address: `0x${string}`;
  symbol?: string;
}

export interface KlinePool {
  address: `0x${string}`;
  source: 'geckoterminal';
  chartToken: 'base' | 'quote';
  baseTokenAddress?: `0x${string}`;
  quoteTokenAddress?: `0x${string}`;
}

export function resetKlineGeckoClientState(): void {
  geckoClient.reset();
}

function normalizeGeckoAddress(chainId: number, token: KlineTokenRef | undefined): `0x${string}` | undefined {
  if (!token) return undefined;
  if (token.address.toLowerCase() !== ZERO_ADDRESS) return token.address;
  return getChain(chainId).wrappedNative?.address;
}

function tokenIdAddress(id: string | undefined): `0x${string}` | undefined {
  const parts = id?.split('_');
  const address = parts?.[parts.length - 1];
  return isHexAddress(address) ? address : undefined;
}

function resolvePool(
  rawPool: unknown,
  chartAddress: `0x${string}`,
): KlinePool | undefined {
  if (!rawPool || typeof rawPool !== 'object') return undefined;
  const pool = rawPool as {
    attributes?: { address?: unknown };
    relationships?: {
      base_token?: { data?: { id?: string } };
      quote_token?: { data?: { id?: string } };
    };
  };
  const address = pool.attributes?.address;
  if (!isHexAddress(address)) return undefined;

  const baseTokenAddress = tokenIdAddress(pool.relationships?.base_token?.data?.id);
  const quoteTokenAddress = tokenIdAddress(pool.relationships?.quote_token?.data?.id);
  if (!baseTokenAddress || !quoteTokenAddress) return undefined;

  const chart = chartAddress.toLowerCase();
  const base = baseTokenAddress.toLowerCase();
  const quote = quoteTokenAddress.toLowerCase();
  const chartToken = base === chart ? 'base' : quote === chart ? 'quote' : undefined;
  if (!chartToken) return undefined;

  return {
    address,
    source: 'geckoterminal',
    chartToken,
    baseTokenAddress,
    quoteTokenAddress,
  };
}

export async function findGeckoPoolForToken(
  chainId: number,
  chartToken: KlineTokenRef | undefined,
  options?: { signal?: AbortSignal; baseUrl?: string },
): Promise<KlinePool | undefined> {
  const network = getChain(chainId).geckoNetwork;
  const chartAddress = normalizeGeckoAddress(chainId, chartToken);
  if (!network || !chartAddress) return undefined;

  const pools = await geckoClient.fetchTokenPools(network, chartAddress, options);
  for (const pool of pools) {
    const resolved = resolvePool(pool, chartAddress);
    if (resolved) return resolved;
  }
  return undefined;
}

export async function fetchGeckoKlineData(chainId: number, poolAddress: `0x${string}`, window: KlineWindow, options?: { signal?: AbortSignal; baseUrl?: string; chartToken?: 'base' | 'quote' }): Promise<KlinePoint[]> {
  const network = getChain(chainId).geckoNetwork;
  return network ? geckoClient.fetchCandles(network, poolAddress, window, options) : [];
}
