import { PublicKey } from '@solana/web3.js';
import { SOL_NATIVE_TOKEN_ID, WSOL_MINT } from './config';

export function isSolanaPublicKey(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() !== value || value.length < 32 || value.length > 44) {
    return false;
  }

  try {
    const key = new PublicKey(value);
    return key.toBase58() === value;
  } catch {
    return false;
  }
}

export function normalizeSolanaMintForApi(tokenIdOrMint: string): string {
  return tokenIdOrMint === SOL_NATIVE_TOKEN_ID ? WSOL_MINT : tokenIdOrMint;
}

export function getSolanaTokenIdentityKey(tokenIdOrMint: string): string {
  return tokenIdOrMint;
}

export function isValidSolanaAddress(address: string): boolean {
  return isSolanaPublicKey(address);
}

export function normalizeSolanaAddress(address: string): string | undefined {
  if (!isSolanaPublicKey(address)) return undefined;
  return new PublicKey(address).toBase58();
}

export function isNativeSolanaToken(mint?: string): boolean {
  return mint === SOL_NATIVE_TOKEN_ID;
}

export function toQuoteMint(mint: string): string {
  return normalizeSolanaMintForApi(mint);
}

export function toSolanaPublicKey(value: string): PublicKey {
  if (!isSolanaPublicKey(value)) {
    throw new Error(`Invalid Solana public key: ${value}`);
  }
  return new PublicKey(value);
}
