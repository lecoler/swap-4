import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';

export const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');

const MAX_SEED_LENGTH = 32;
const ED25519_P = (1n << 255n) - 19n;
const ED25519_D = mod(-121665n * modInv(121666n));
const PDA_MARKER = new TextEncoder().encode('ProgramDerivedAddress');

function mod(value: bigint): bigint {
  const result = value % ED25519_P;
  return result >= 0n ? result : result + ED25519_P;
}

function modPow(base: bigint, exponent: bigint): bigint {
  let result = 1n;
  let nextBase = mod(base);
  let nextExponent = exponent;

  while (nextExponent > 0n) {
    if (nextExponent & 1n) result = mod(result * nextBase);
    nextBase = mod(nextBase * nextBase);
    nextExponent >>= 1n;
  }

  return result;
}

function modInv(value: bigint): bigint {
  return modPow(value, ED25519_P - 2n);
}

function bytesToBigIntLE(bytes: Uint8Array): bigint {
  let result = 0n;
  for (let index = bytes.length - 1; index >= 0; index -= 1) {
    result = (result << 8n) + BigInt(bytes[index]);
  }
  return result;
}

function isCompressedEd25519Point(bytes: Uint8Array): boolean {
  if (bytes.length !== 32) return false;

  const yBytes = Uint8Array.from(bytes);
  const xSignBit = yBytes[31] & 0x80;
  yBytes[31] &= 0x7f;

  const y = bytesToBigIntLE(yBytes);
  if (y >= ED25519_P) return false;

  const ySquared = mod(y * y);
  const numerator = mod(ySquared - 1n);
  const denominator = mod(ED25519_D * ySquared + 1n);
  if (denominator === 0n) return false;

  const xSquared = mod(numerator * modInv(denominator));
  if (xSquared === 0n) return xSignBit === 0;

  return modPow(xSquared, (ED25519_P - 1n) / 2n) === 1n;
}

function concatBytes(items: Uint8Array[]): Uint8Array {
  const length = items.reduce((total, item) => total + item.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;

  for (const item of items) {
    result.set(item, offset);
    offset += item.length;
  }

  return result;
}

async function sha256Digest(bytes: Uint8Array): Promise<Uint8Array> {
  const input = Uint8Array.from(bytes);
  const digest = await globalThis.crypto?.subtle?.digest('SHA-256', input);
  if (!digest) throw new Error('Web Crypto SHA-256 is unavailable');
  return new Uint8Array(digest);
}

async function createProgramAddress(seeds: Uint8Array[], programId: PublicKey): Promise<PublicKey> {
  for (const seed of seeds) {
    if (seed.length > MAX_SEED_LENGTH) throw new TypeError('Max seed length exceeded');
  }

  const publicKeyBytes = await sha256Digest(concatBytes([...seeds, programId.toBytes(), PDA_MARKER]));
  if (isCompressedEd25519Point(publicKeyBytes)) throw new Error('Invalid seeds, address must fall off the curve');
  return new PublicKey(publicKeyBytes);
}

async function findProgramAddress(seeds: Uint8Array[], programId: PublicKey): Promise<PublicKey> {
  let nonce = 255;

  while (nonce !== 0) {
    try {
      return await createProgramAddress([...seeds, Uint8Array.from([nonce])], programId);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'Invalid seeds, address must fall off the curve') throw error;
      nonce -= 1;
    }
  }

  throw new Error('Unable to find a viable program address nonce');
}

export async function getAssociatedTokenAddress(
  mint: PublicKey,
  owner: PublicKey,
  _allowOwnerOffCurve = false,
): Promise<PublicKey> {
  if (!globalThis.crypto?.subtle) {
    return PublicKey.findProgramAddressSync(
      [owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
      ASSOCIATED_TOKEN_PROGRAM_ID,
    )[0];
  }

  return findProgramAddress(
    [owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );
}

export function createAssociatedTokenAccountInstruction(
  payer: PublicKey,
  associatedToken: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: associatedToken, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.alloc(0),
  });
}

export function createSyncNativeInstruction(account: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [{ pubkey: account, isSigner: false, isWritable: true }],
    data: Buffer.from([17]),
  });
}

export function createCloseAccountInstruction(
  account: PublicKey,
  destination: PublicKey,
  owner: PublicKey,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: Buffer.from([9]),
  });
}
