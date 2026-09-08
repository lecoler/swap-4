import { getChain, ZERO_ADDRESS } from '../../config/chains';
import type { Address, Token } from '../trading/types';
import { setCachedTokenMetadata } from './token-metadata-cache';
import type { TokenMetadataInfo } from '../wallet/token-metadata-reader';

type TokenMetadataReader = (chainId: number, address: Address) => Promise<TokenMetadataInfo>;
const sessionTokensByChain = new Map<number, Token[]>();

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

function normalizeAddress(address: string): Address {
  return address.toLowerCase() as Address;
}

function isValidDecimals(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= 0
    && value <= 255;
}

async function defaultMetadataReader(chainId: number, address: Address): Promise<TokenMetadataInfo> {
  const module = await import('../wallet/token-metadata-reader');
  return module.readTokenMetadataInfo(chainId, address);
}

export function mergeInternalListingTokens(
  baseTokens: readonly Token[],
  internalListingTokens: readonly Token[],
): Token[] {
  const baseKeys = new Set(baseTokens.map((token) => `${token.chainId}:${token.address.toLowerCase()}`));
  return [
    ...baseTokens,
    ...internalListingTokens.filter(
      (token) => !baseKeys.has(`${token.chainId}:${token.address.toLowerCase()}`),
    ),
  ];
}

export function registerInternalListingToken(token: Token): void {
  if (!token.internalListing) return;
  const current = sessionTokensByChain.get(token.chainId) ?? [];
  if (current.some((item) => sameAddress(item.address, token.address))) return;
  sessionTokensByChain.set(token.chainId, [...current, token]);
}

export function mergeRegisteredInternalListingTokens(
  chainId: number,
  baseTokens: readonly Token[],
): Token[] {
  return mergeInternalListingTokens(baseTokens, sessionTokensByChain.get(chainId) ?? []);
}

export async function resolveInternalListingToken(input: {
  chainId: number;
  address: Address;
  knownTokens: readonly Token[];
  reader?: TokenMetadataReader;
  now?: number;
}): Promise<Token> {
  const normalizedAddress = normalizeAddress(input.address);
  const known = input.knownTokens.find(
    (token) => token.chainId === input.chainId && sameAddress(token.address, normalizedAddress),
  );
  if (known) return known;

  if (sameAddress(normalizedAddress, ZERO_ADDRESS)) {
    const chain = getChain(input.chainId);
    return {
      chainId: input.chainId,
      address: ZERO_ADDRESS,
      symbol: chain.nativeCurrency.symbol,
      name: chain.nativeCurrency.name,
      decimals: chain.nativeCurrency.decimals,
    };
  }

  const metadata = await (input.reader ?? defaultMetadataReader)(input.chainId, normalizedAddress);
  const symbol = metadata.symbol.trim();
  if (
    metadata.chainId !== input.chainId
    || !sameAddress(metadata.address, normalizedAddress)
    || !symbol
    || !isValidDecimals(metadata.decimals)
  ) {
    throw new Error('INVALID_INTERNAL_RAISED_TOKEN_METADATA');
  }

  const token: Token = {
    chainId: input.chainId,
    address: normalizedAddress,
    symbol,
    name: metadata.name?.trim() || symbol,
    decimals: metadata.decimals,
    internalListing: true,
  };
  setCachedTokenMetadata({
    chainId: token.chainId,
    address: token.address,
    symbol: token.symbol,
    name: token.name,
    decimals: token.decimals,
    updatedAt: input.now ?? Date.now(),
  });
  return token;
}
