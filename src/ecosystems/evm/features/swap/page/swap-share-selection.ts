import type { SwapSharePair } from '../../../../../app/swap-share-url';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { Token } from '../../../domains/trading/types';
import { isHexAddress } from '../../../domains/tokens/address-format';
import { resolveTokenMetadata } from '../../../domains/tokens/token-metadata';
import { isAllowedStoredSwapPair } from '../core/swap-token-pair-policy';
import { resolveStoredTokenSelection } from '../core/token-selection';

export async function resolveEvmSwapSharePair(
  chainId: number,
  pair: SwapSharePair,
  tokens: Token[],
): Promise<{ tokenIn: Token; tokenOut: Token; tokens: Token[] }> {
  if (pair.kind !== 'pair') throw new Error('Invalid shared token pair');
  const inputAddress = pair.input ?? ZERO_ADDRESS;
  const outputAddress = pair.output ?? ZERO_ADDRESS;
  if (inputAddress.toLowerCase() === outputAddress.toLowerCase()) {
    throw new Error('Shared token pair must contain different tokens');
  }
  const resolve = async (address: string): Promise<Token> => {
    const known = tokens.find((token) => token.chainId === chainId && token.address.toLowerCase() === address.toLowerCase());
    if (known) return known;
    if (!isHexAddress(address) || address.toLowerCase() === ZERO_ADDRESS) {
      throw new Error('Invalid shared token address');
    }
    return resolveTokenMetadata(chainId, address, { knownTokens: tokens });
  };
  const [tokenIn, tokenOut] = await Promise.all([resolve(inputAddress), resolve(outputAddress)]);
  if (!isAllowedStoredSwapPair(chainId, { first: tokenIn, second: tokenOut })) {
    throw new Error('Unsupported shared token pair');
  }
  const additions = [tokenIn, tokenOut].filter((token) => !tokens.some((known) => (
    known.chainId === token.chainId && known.address.toLowerCase() === token.address.toLowerCase()
  )));
  return { tokenIn, tokenOut, tokens: additions.length ? [...tokens, ...additions] : tokens };
}

export async function loadInitialSwapSelection(
  chainId: number,
  initialTokens: Token[],
  pair: SwapSharePair,
): Promise<{ tokens: Token[]; tokenIn?: Token; tokenOut?: Token; sharedTokens: Token[]; shareFailed: boolean }> {
  let tokens = initialTokens;
  try {
    const runtime = await import('./swap-token-list-runtime');
    tokens = await runtime.loadSwapTokenList(chainId);
  } catch {
    // The cached/local list can still resolve a share link while the catalog is unavailable.
  }
  if (pair.kind === 'pair') {
    try {
      const resolved = await resolveEvmSwapSharePair(chainId, pair, tokens);
      return {
        ...resolved,
        sharedTokens: resolved.tokens.filter((token) => !tokens.some((item) => (
          item.chainId === token.chainId && item.address.toLowerCase() === token.address.toLowerCase()
        ))),
        shareFailed: false,
      };
    } catch {
      const restored = resolveStoredTokenSelection(chainId, tokens);
      return { tokens, ...restored, sharedTokens: [], shareFailed: true };
    }
  }
  return { tokens, ...resolveStoredTokenSelection(chainId, tokens), sharedTokens: [], shareFailed: false };
}
