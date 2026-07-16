import { normalizeSolanaMintForApi } from './address';
import { SOL_NATIVE_TOKEN_ID, WSOL_MINT } from './config';

export function isSolanaWrapPair(inputMint: string, outputMint: string): boolean {
  const input = normalizeSolanaMintForApi(inputMint);
  const output = normalizeSolanaMintForApi(outputMint);
  return (inputMint === SOL_NATIVE_TOKEN_ID && output === WSOL_MINT) ||
    (input === WSOL_MINT && outputMint === SOL_NATIVE_TOKEN_ID);
}
