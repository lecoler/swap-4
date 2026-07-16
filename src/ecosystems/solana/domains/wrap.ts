import { PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import {
  createAssociatedTokenAccountInstruction,
  createCloseAccountInstruction,
  createSyncNativeInstruction,
  getAssociatedTokenAddress,
} from './spl-token-lite';
import { isSolanaPublicKey } from './address';
import { WSOL_MINT } from './config';

export interface SolanaWrapConnection {
  getAccountInfo: (publicKey: PublicKey) => Promise<unknown | null>;
  getLatestBlockhash: () => Promise<{ blockhash: string; lastValidBlockHeight: number }>;
}

export interface SolanaWrapTransactionOptions {
  getWrappedSolAta?: (owner: PublicKey) => Promise<PublicKey> | PublicKey;
  createAtaInstruction?: (payer: PublicKey, ata: PublicKey, owner: PublicKey, mint: PublicKey) => TransactionInstruction;
  createTransferInstruction?: (owner: PublicKey, ata: PublicKey, lamports: bigint | number) => TransactionInstruction;
  createSyncInstruction?: (ata: PublicKey) => TransactionInstruction;
  createCloseInstruction?: (ata: PublicKey, destination: PublicKey, owner: PublicKey) => TransactionInstruction;
}

function asPublicKey(value: string | PublicKey): PublicKey {
  if (typeof value !== 'string') return value;
  if (!isSolanaPublicKey(value)) throw new Error(`Invalid Solana public key: ${value}`);
  return new PublicKey(value);
}

async function prepareTransaction(connection: Pick<SolanaWrapConnection, 'getLatestBlockhash'>, owner: PublicKey): Promise<Transaction> {
  const { blockhash } = await connection.getLatestBlockhash();
  const transaction = new Transaction();
  transaction.feePayer = owner;
  transaction.recentBlockhash = blockhash;
  return transaction;
}

export { isSolanaWrapPair } from './wrap-pair';

export async function createWrapSolTransaction(
  connection: SolanaWrapConnection,
  owner: string | PublicKey,
  lamports: bigint | number,
  options: SolanaWrapTransactionOptions = {},
): Promise<Transaction> {
  const ownerPublicKey = asPublicKey(owner);
  const nativeMint = new PublicKey(WSOL_MINT);
  const wrappedSolAta = await (options.getWrappedSolAta?.(ownerPublicKey) ?? getAssociatedTokenAddress(nativeMint, ownerPublicKey, true));
  const transaction = await prepareTransaction(connection, ownerPublicKey);
  const existingAta = await connection.getAccountInfo(wrappedSolAta);

  if (!existingAta) {
    transaction.add((options.createAtaInstruction ?? createAssociatedTokenAccountInstruction)(
      ownerPublicKey,
      wrappedSolAta,
      ownerPublicKey,
      nativeMint,
    ));
  }
  transaction.add(
    options.createTransferInstruction
      ? options.createTransferInstruction(ownerPublicKey, wrappedSolAta, lamports)
      : SystemProgram.transfer({
          fromPubkey: ownerPublicKey,
          toPubkey: wrappedSolAta,
          lamports,
        }),
    (options.createSyncInstruction ?? createSyncNativeInstruction)(wrappedSolAta),
  );

  return transaction;
}

export async function createUnwrapSolTransaction(
  connection: Pick<SolanaWrapConnection, 'getLatestBlockhash'>,
  owner: string | PublicKey,
  options: SolanaWrapTransactionOptions = {},
): Promise<Transaction> {
  const ownerPublicKey = asPublicKey(owner);
  const wrappedSolAta = await (options.getWrappedSolAta?.(ownerPublicKey) ?? getAssociatedTokenAddress(new PublicKey(WSOL_MINT), ownerPublicKey, true));
  const transaction = await prepareTransaction(connection, ownerPublicKey);
  transaction.add((options.createCloseInstruction ?? createCloseAccountInstruction)(wrappedSolAta, ownerPublicKey, ownerPublicKey));
  return transaction;
}
