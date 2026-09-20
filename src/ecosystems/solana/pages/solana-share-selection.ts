import type { SwapSharePair } from '../../../app/swap-share-url';
import { isSolanaPublicKey } from '../domains/address';
import { SOL_NATIVE_TOKEN_ID } from '../domains/config';
import { fetchSolanaTokenMetadata } from '../domains/token-import';
import type { SolanaToken } from '../domains/types';

export async function resolveSolanaSwapSharePair(
  pair: SwapSharePair,
  tokens: SolanaToken[],
): Promise<{ payToken: SolanaToken; receiveToken: SolanaToken; additions: SolanaToken[] }> {
  if (pair.kind !== 'pair') throw new Error('Invalid shared token pair');
  const inputMint = pair.input ?? SOL_NATIVE_TOKEN_ID;
  const outputMint = pair.output ?? SOL_NATIVE_TOKEN_ID;
  if (inputMint === outputMint) throw new Error('Shared token pair must contain different tokens');
  const resolve = async (mint: string): Promise<SolanaToken> => {
    const known = tokens.find((token) => token.mint === mint);
    if (known) return known;
    if (!isSolanaPublicKey(mint)) throw new Error('Invalid shared token mint');
    return fetchSolanaTokenMetadata(mint);
  };
  const [payToken, receiveToken] = await Promise.all([resolve(inputMint), resolve(outputMint)]);
  const additions = [payToken, receiveToken].filter((token) => !tokens.some((known) => known.mint === token.mint));
  return { payToken, receiveToken, additions };
}
