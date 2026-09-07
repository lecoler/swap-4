import {
  getDefaultStaticDataClient,
  getStaticDataBaseUrl,
  resolveStaticDataUrl,
  type TokenListPayload,
} from '../../../../shared/static-data';
import type { Token } from '../trading/types';
import { getCommonTokens } from './common-tokens';
import { getCustomTokens } from './custom-tokens';
import { buildTokenRegistry } from './token-registry';

interface StaticTokenAdapterOptions {
  baseUrl: string;
  origin?: string;
}

export function adaptEvmStaticTokenList(payload: TokenListPayload, options: StaticTokenAdapterOptions): Token[] {
  if (payload.chainId <= 0) return [];
  const commonByAddress = new Map(getCommonTokens(payload.chainId).map((token) => [token.address.toLowerCase(), token]));
  return payload.tokens
    .filter((token) => token.visible && /^0x[0-9a-fA-F]{40}$/.test(token.address) && !/^0x0{40}$/i.test(token.address))
    .map((token) => commonByAddress.get(token.address.toLowerCase()) ?? {
      chainId: payload.chainId,
      address: token.address as `0x${string}`,
      symbol: token.symbol,
      name: token.name,
      decimals: token.decimals,
      ...(token.logoUrl ? { logoUrl: resolveStaticDataUrl(options.baseUrl, token.logoUrl, options.origin) } : {}),
      ...(token.v2Routing ? {
        v2Routing: {
          routerAddress: token.v2Routing.routerAddress as `0x${string}`,
          additionalBaseAddresses: token.v2Routing.additionalBaseAddresses as `0x${string}`[],
          tokenListVersion: payload.version,
        },
      } : {}),
    });
}

async function loadEvmStaticTokenList(
  chainId: number,
  revalidate: boolean,
  options: { signal?: AbortSignal; refreshPayload?: boolean } = {},
): Promise<Token[]> {
  const baseUrl = getStaticDataBaseUrl();
  const commonTokens = getCommonTokens(chainId);
  if (!baseUrl) return buildTokenRegistry(chainId, commonTokens, getCustomTokens(chainId)).tokens;
  const result = await getDefaultStaticDataClient().getTokenList(chainId, { revalidate, ...options });
  if (result.source === 'unavailable') throw new Error(`Static token list is unavailable for chain ${chainId}`);
  const remote = adaptEvmStaticTokenList(result.data, { baseUrl });
  return buildTokenRegistry(chainId, [...commonTokens, ...remote], getCustomTokens(chainId)).tokens;
}

export function loadCachedTokenList(chainId: number): Promise<Token[]> {
  return loadEvmStaticTokenList(chainId, false);
}

export function refreshTokenList(
  chainId: number,
  options: { signal?: AbortSignal; refreshPayload?: boolean } = {},
): Promise<Token[]> {
  return loadEvmStaticTokenList(chainId, true, options);
}
