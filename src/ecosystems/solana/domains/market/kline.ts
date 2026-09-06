import { createGeckoKlineClient } from '../../../../shared/market/gecko-kline-client';
const geckoClient = /* @__PURE__ */ createGeckoKlineClient();
import { isNativeSolanaToken, normalizeSolanaMintForApi } from '../address';
import { WSOL_MINT } from '../config';
import { KLINE_WINDOWS, type KlinePoint, type KlineWindow } from '../../../../shared/market/kline';

export { KLINE_WINDOWS, type KlinePoint, type KlineWindow };

export interface SolanaKlineTokenRef {
  mint: string;
  symbol?: string;
}

export interface SolanaKlinePool {
  address: string;
  source: 'geckoterminal';
  chartToken: 'base' | 'quote';
  baseTokenAddress?: string;
  quoteTokenAddress?: string;
}

const SOLANA_GECKO_NETWORK = 'solana';

export function resetSolanaKlineGeckoClientState(): void {
  geckoClient.reset();
}

function normalizeGeckoMint(token: SolanaKlineTokenRef | undefined): string | undefined {
  if (!token) return undefined;
  return isNativeSolanaToken(token.mint) ? WSOL_MINT : normalizeSolanaMintForApi(token.mint);
}

function tokenIdMint(id: string | undefined): string | undefined {
  const parts = id?.split('_');
  return parts?.[parts.length - 1];
}

function resolvePoolForToken(rawPool: unknown, chartMint: string): SolanaKlinePool | undefined {
  if (!rawPool || typeof rawPool !== 'object') return undefined;
  const pool = rawPool as {
    attributes?: { address?: unknown };
    relationships?: {
      base_token?: { data?: { id?: string } };
      quote_token?: { data?: { id?: string } };
    };
  };
  const address = pool.attributes?.address;
  if (typeof address !== 'string' || !address) return undefined;

  const baseTokenAddress = tokenIdMint(pool.relationships?.base_token?.data?.id);
  const quoteTokenAddress = tokenIdMint(pool.relationships?.quote_token?.data?.id);
  if (!baseTokenAddress || !quoteTokenAddress) return undefined;

  const chart = chartMint.toLowerCase();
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

export async function findSolanaGeckoPoolForToken(
  chartToken: SolanaKlineTokenRef | undefined,
  options?: { signal?: AbortSignal; baseUrl?: string },
): Promise<SolanaKlinePool | undefined> {
  const chartMint = normalizeGeckoMint(chartToken);
  if (!chartMint) return undefined;

  const pools = await geckoClient.fetchTokenPools(SOLANA_GECKO_NETWORK, chartMint, options);
  for (const pool of pools) {
    const resolved = resolvePoolForToken(pool, chartMint);
    if (resolved) return resolved;
  }
  return undefined;
}

export async function fetchSolanaGeckoKlineData(poolAddress: string, window: KlineWindow, options?: { signal?: AbortSignal; baseUrl?: string; chartToken?: 'base' | 'quote' }): Promise<KlinePoint[]> {
  return geckoClient.fetchCandles(SOLANA_GECKO_NETWORK, poolAddress, window, options);
}
