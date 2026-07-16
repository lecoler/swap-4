import { PublicKey, type Connection } from '@solana/web3.js';
import { isSolanaPublicKey } from './address';
import { SOLANA_TOKEN_2022_PROGRAM } from './config';

export interface SolanaAccountOwnerConnection {
  getAccountInfo: (publicKey: PublicKey) => Promise<{ owner: { toBase58: () => string } } | null>;
}

export async function readSolanaMintProgramOwner(
  connection: SolanaAccountOwnerConnection | Pick<Connection, 'getAccountInfo'>,
  mint: string,
): Promise<string | undefined> {
  if (!isSolanaPublicKey(mint)) throw new Error(`Invalid Solana public key: ${mint}`);
  const account = await connection.getAccountInfo(new PublicKey(mint));
  return account?.owner.toBase58();
}

export async function isSolanaToken2022Mint(connection: SolanaAccountOwnerConnection | Pick<Connection, 'getAccountInfo'>, mint: string): Promise<boolean> {
  return (await readSolanaMintProgramOwner(connection, mint)) === SOLANA_TOKEN_2022_PROGRAM;
}
