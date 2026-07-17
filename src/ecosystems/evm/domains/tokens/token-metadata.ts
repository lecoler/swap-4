import { ZERO_ADDRESS } from '../../config/chains';
import { t } from '../../../../shared/i18n';
import type { Token } from '../routefi/types';
import { isHexAddress } from './address-format';
import {
  getCachedTokenMetadata,
  setCachedTokenMetadata,
  setCachedTokenMetadataBatch,
  type CachedTokenMetadata,
} from './token-metadata-cache';
import type { TokenMetadataInfo } from '../wallet/token-metadata-reader';

type TokenMetadataReader = (chainId: number, address: `0x${string}`) => Promise<TokenMetadataInfo>;
type TokenMetadataBatchReader = (
  chainId: number,
  addresses: `0x${string}`[],
) => Promise<Record<string, TokenMetadataInfo>>;

export interface ResolveTokenMetadataOptions {
  knownTokens?: Token[];
  reader?: TokenMetadataReader;
  batchReader?: TokenMetadataBatchReader;
  storage?: Storage;
  now?: number;
}

async function defaultReadTokenMetadataInfo(chainId: number, address: `0x${string}`): Promise<TokenMetadataInfo> {
  const module = await import('../wallet/token-metadata-reader');
  return module.readTokenMetadataInfo(chainId, address);
}

async function defaultReadTokenMetadataInfoMulticall(
  chainId: number,
  addresses: `0x${string}`[],
): Promise<Record<string, TokenMetadataInfo>> {
  const module = await import('../wallet/token-metadata-reader');
  return module.readTokenMetadataInfoMulticall(chainId, addresses);
}

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function findKnownToken(chainId: number, address: string, knownTokens: Token[] = []): Token | undefined {
  const normalized = address.toLowerCase();
  return knownTokens.find((token) => token.chainId === chainId && token.address.toLowerCase() === normalized);
}

function metadataToToken(metadata: TokenMetadataInfo | CachedTokenMetadata): Token {
  return {
    chainId: metadata.chainId,
    address: normalizeAddress(metadata.address),
    symbol: metadata.symbol,
    name: metadata.name,
    decimals: metadata.decimals ?? 18,
    logoUrl: 'logoUrl' in metadata ? metadata.logoUrl : undefined,
  };
}

function tokenToCachedMetadata(token: Token, options: ResolveTokenMetadataOptions): CachedTokenMetadata {
  return {
    chainId: token.chainId,
    address: normalizeAddress(token.address),
    symbol: token.symbol,
    name: token.name,
    decimals: token.decimals,
    logoUrl: token.logoUrl,
    updatedAt: options.now ?? Date.now(),
  };
}

function cacheToken(token: Token, options: ResolveTokenMetadataOptions): void {
  setCachedTokenMetadata(tokenToCachedMetadata(token, options), options.storage);
}

export async function resolveTokenMetadata(
  chainId: number,
  address: string,
  options: ResolveTokenMetadataOptions = {},
): Promise<Token> {
  if (!isHexAddress(address) || address.toLowerCase() === ZERO_ADDRESS) {
    throw new Error(t('Enter a valid ERC-20 contract address.'));
  }

  const known = findKnownToken(chainId, address, options.knownTokens);
  if (known) return known;

  const cached = getCachedTokenMetadata(chainId, address, options.now, options.storage);
  if (cached) return metadataToToken(cached);

  const reader = options.reader ?? defaultReadTokenMetadataInfo;
  const token = metadataToToken(await reader(chainId, normalizeAddress(address)));
  cacheToken(token, options);
  return token;
}

export async function resolveTokenMetadataBatch(
  chainId: number,
  addresses: string[],
  options: ResolveTokenMetadataOptions = {},
): Promise<Record<string, Token>> {
  const output: Record<string, Token> = {};
  const pending: `0x${string}`[] = [];
  const seen = new Set<string>();

  for (const address of addresses) {
    if (!isHexAddress(address) || address.toLowerCase() === ZERO_ADDRESS) continue;
    const normalized = normalizeAddress(address);
    if (seen.has(normalized)) continue;
    seen.add(normalized);

    const known = findKnownToken(chainId, normalized, options.knownTokens);
    if (known) {
      output[normalized] = known;
      continue;
    }

    const cached = getCachedTokenMetadata(chainId, normalized, options.now, options.storage);
    if (cached) {
      output[normalized] = metadataToToken(cached);
      continue;
    }

    pending.push(normalized);
  }

  if (!pending.length) return output;

  const batchReader = options.batchReader ?? defaultReadTokenMetadataInfoMulticall;
  const reader = options.reader ?? defaultReadTokenMetadataInfo;
  let batchResult: Record<string, TokenMetadataInfo>;
  try {
    batchResult = await batchReader(chainId, pending);
  } catch {
    batchResult = {};
  }

  const unresolved: `0x${string}`[] = [];
  const resolvedForCache: CachedTokenMetadata[] = [];
  for (const address of pending) {
    const metadata = batchResult[address];
    if (!metadata) {
      unresolved.push(address);
      continue;
    }
    const token = metadataToToken(metadata);
    output[address] = token;
    resolvedForCache.push(tokenToCachedMetadata(token, options));
  }

  await Promise.all(
    unresolved.map(async (address) => {
      try {
        const token = metadataToToken(await reader(chainId, address));
        output[address] = token;
        resolvedForCache.push(tokenToCachedMetadata(token, options));
      } catch {
        // 失败地址由 UI 回退为省略地址，不阻塞其它路径节点。
      }
    }),
  );

  setCachedTokenMetadataBatch(resolvedForCache, options.storage);

  return output;
}
