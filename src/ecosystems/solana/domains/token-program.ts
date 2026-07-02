import type { Connection } from '@solana/web3.js';
import { toSolanaPublicKey } from './address';
import { SOLANA_TOKEN_2022_PROGRAM } from './config';

export interface SolanaAccountOwnerConnection {
  getAccountInfo: (publicKey: ReturnType<typeof toSolanaPublicKey>) => Promise<{ owner: { toBase58: () => string } } | null>;
}

export async function readSolanaMintProgramOwner(
  connection: SolanaAccountOwnerConnection | Pick<Connection, 'getAccountInfo'>,
  mint: string,
): Promise<string | undefined> {
  const account = await connection.getAccountInfo(toSolanaPublicKey(mint));
  return account?.owner.toBase58();
}

export async function isSolanaToken2022Mint(connection: SolanaAccountOwnerConnection | Pick<Connection, 'getAccountInfo'>, mint: string): Promise<boolean> {
  return (await readSolanaMintProgramOwner(connection, mint)) === SOLANA_TOKEN_2022_PROGRAM;
}
