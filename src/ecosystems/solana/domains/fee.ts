import { normalizeSolanaMintForApi } from './address';
import { SOLANA_FEE_ACCOUNTS_BY_MINT } from './config';

export function resolveSolanaFeeAccount(inputMint: string, outputMint?: string): string | undefined {
  const inputFeeAccount = SOLANA_FEE_ACCOUNTS_BY_MINT[normalizeSolanaMintForApi(inputMint)];
  if (inputFeeAccount || !outputMint) return inputFeeAccount;
  return SOLANA_FEE_ACCOUNTS_BY_MINT[normalizeSolanaMintForApi(outputMint)];
}

export function cloneQuoteWithoutPlatformFeeForToken2022<T extends { platformFee?: unknown }>(quote: T): T {
  const cloned = { ...quote };
  delete cloned.platformFee;
  return cloned;
}
