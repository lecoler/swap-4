import type { Commitment, VersionedTransaction } from '@solana/web3.js';
import {
  normalizeSolanaSignature,
  type ConfirmSolanaSignatureOptions,
  type SolanaSendTransactionConnection,
  type SolanaSignatureStatusConnection,
  type SolanaTransactionForSigning,
  type SolanaWalletProvider,
} from './wallet';

const DEFAULT_CONFIRM_TIMEOUT_MS = 30_000;
const DEFAULT_CONFIRM_POLL_INTERVAL_MS = 1_000;
const DEFAULT_SEND_MAX_RETRIES = 3;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

function commitmentSatisfied(current: string | null | undefined, expected: Commitment): boolean {
  if (expected === 'processed') return Boolean(current);
  if (expected === 'confirmed') return current === 'confirmed' || current === 'finalized';
  if (expected === 'finalized') return current === 'finalized';
  return current === 'confirmed' || current === 'finalized';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createUserRejectedSigningError(): Error & { code: number } {
  const error = new Error('User rejected the request.') as Error & { code: number };
  error.code = 4001;
  return error;
}

function assertSignedTransaction(value: unknown): SolanaTransactionForSigning {
  if (value && typeof value === 'object' && typeof (value as { serialize?: unknown }).serialize === 'function') {
    return value as SolanaTransactionForSigning;
  }
  throw createUserRejectedSigningError();
}

function signedTransactionBytes(value: unknown): Uint8Array | undefined {
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return signedTransactionBytes(value[0]);
  if (isRecord(value) && value.signedTransaction instanceof Uint8Array) return value.signedTransaction;
  return undefined;
}

function isVersionedSolanaTransaction(
  transaction: SolanaTransactionForSigning,
): transaction is VersionedTransaction {
  return 'version' in transaction && 'message' in transaction;
}

export async function confirmSolanaSignature(
  connection: SolanaSignatureStatusConnection,
  signature: string,
  options: ConfirmSolanaSignatureOptions = {},
): Promise<void> {
  const commitment = options.commitment ?? 'confirmed';
  const timeoutMs = options.timeoutMs ?? DEFAULT_CONFIRM_TIMEOUT_MS;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_CONFIRM_POLL_INTERVAL_MS;
  const start = Date.now();

  while (Date.now() - start <= timeoutMs) {
    const statuses = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
    const status = statuses.value[0];
    if (status?.err) throw new Error(`Solana transaction failed: ${JSON.stringify(status.err)}`);
    if (status && commitmentSatisfied(status.confirmationStatus, commitment)) return;
    if (
      options.lastValidBlockHeight !== undefined
      && connection.getBlockHeight
      && await connection.getBlockHeight(commitment) > options.lastValidBlockHeight
    ) {
      throw new Error('Solana transaction expired before confirmation');
    }
    if (pollIntervalMs <= 0) break;
    await delay(pollIntervalMs);
  }

  throw new Error(`Timed out confirming Solana transaction: ${signature}`);
}

export async function sendSolanaTransaction(
  provider: SolanaWalletProvider,
  transaction: SolanaTransactionForSigning,
  connection: SolanaSendTransactionConnection,
  options: ConfirmSolanaSignatureOptions & { onSubmitted?: (signature: string) => void } = {},
): Promise<string> {
  let signature: string;

  if (isVersionedSolanaTransaction(transaction) && provider.signTransaction) {
    const signed = await provider.signTransaction(transaction);
    signature = await connection.sendRawTransaction(
      signedTransactionBytes(signed) ?? assertSignedTransaction(signed).serialize(),
      {
        skipPreflight: false,
        preflightCommitment: options.commitment ?? 'confirmed',
        maxRetries: DEFAULT_SEND_MAX_RETRIES,
      },
    );
  } else if (provider.signAndSendTransaction) {
    const result = await provider.signAndSendTransaction(transaction);
    if (!result) throw createUserRejectedSigningError();
    signature = normalizeSolanaSignature(result);
  } else if (provider.signTransaction) {
    const signed = await provider.signTransaction(transaction);
    signature = await connection.sendRawTransaction(
      signedTransactionBytes(signed) ?? assertSignedTransaction(signed).serialize(),
      {
        skipPreflight: false,
        preflightCommitment: options.commitment ?? 'confirmed',
        maxRetries: DEFAULT_SEND_MAX_RETRIES,
      },
    );
  } else {
    throw new Error('Solana wallet does not support transaction signing');
  }

  options.onSubmitted?.(signature);
  await confirmSolanaSignature(connection, signature, options);
  return signature;
}
