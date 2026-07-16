import { SOL_NATIVE_TOKEN_ID, WSOL_MINT } from './config';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_VALUES = new Map([...BASE58_ALPHABET].map((character, index) => [character, index]));

function decodedBase58ByteLength(value: string): number | undefined {
  let decoded = 0n;
  for (const character of value) {
    const digit = BASE58_VALUES.get(character);
    if (digit === undefined) return undefined;
    decoded = decoded * 58n + BigInt(digit);
  }
  let payloadBytes = 0;
  for (let remaining = decoded; remaining > 0n; remaining >>= 8n) payloadBytes += 1;
  let leadingZeroBytes = 0;
  while (value[leadingZeroBytes] === '1') leadingZeroBytes += 1;
  return leadingZeroBytes + payloadBytes;
}

export function isSolanaPublicKey(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() !== value || value.length < 32 || value.length > 44) {
    return false;
  }

  return decodedBase58ByteLength(value) === 32;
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
  return isSolanaPublicKey(address) ? address : undefined;
}

export function isNativeSolanaToken(mint?: string): boolean {
  return mint === SOL_NATIVE_TOKEN_ID;
}

export function toQuoteMint(mint: string): string {
  return normalizeSolanaMintForApi(mint);
}
