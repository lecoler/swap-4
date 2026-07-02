import { PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import {
  createAssociatedTokenAccountInstruction,
  createCloseAccountInstruction,
  createSyncNativeInstruction,
  getAssociatedTokenAddress,
} from '@solana/spl-token';
import { normalizeSolanaMintForApi, toSolanaPublicKey } from './address';
import { SOL_NATIVE_TOKEN_ID, WSOL_MINT } from './config';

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
  return typeof value === 'string' ? toSolanaPublicKey(value) : value;
}

async function prepareTransaction(connection: Pick<SolanaWrapConnection, 'getLatestBlockhash'>, owner: PublicKey): Promise<Transaction> {
  const { blockhash } = await connection.getLatestBlockhash();
  const transaction = new Transaction();
  transaction.feePayer = owner;
  transaction.recentBlockhash = blockhash;
  return transaction;
}

export function isSolanaWrapPair(inputMint: string, outputMint: string): boolean {
  const input = normalizeSolanaMintForApi(inputMint);
  const output = normalizeSolanaMintForApi(outputMint);
  return (inputMint === SOL_NATIVE_TOKEN_ID && output === WSOL_MINT) ||
    (input === WSOL_MINT && outputMint === SOL_NATIVE_TOKEN_ID);
}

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
