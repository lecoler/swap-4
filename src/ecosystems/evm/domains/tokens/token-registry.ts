import type { Token } from '../routefi/types';
import { isHexAddress } from './address-format';
import { mergeCommonTokens } from './common-tokens';
import { mergeTokens } from './custom-tokens';

export interface TokenRegistry {
  chainId: number;
  tokens: Token[];
  byAddress: Map<string, Token>;
}

export function buildTokenRegistry(chainId: number, baseTokens: Token[], customTokens: Token[]): TokenRegistry {
  const tokens = mergeTokens(mergeCommonTokens(chainId, baseTokens), customTokens).filter(
    (token) => token.chainId === chainId && isHexAddress(token.address),
  );
  return {
    chainId,
    tokens,
    byAddress: new Map(tokens.map((token) => [token.address.toLowerCase(), token])),
  };
}

export function findTokenInRegistry(registry: TokenRegistry, address: string): Token | undefined {
  return registry.byAddress.get(address.toLowerCase());
}
