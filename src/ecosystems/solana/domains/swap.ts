import { AddressLookupTableAccount, PublicKey, VersionedTransaction } from '@solana/web3.js';
import { normalizeSolanaMintForApi } from './address';
import { cloneQuoteWithoutPlatformFeeForToken2022, resolveSolanaFeeAccount } from './fee';
import { SOLANA_FEE_ACCOUNTS_BY_MINT, SOLANA_SWAP_URL } from './config';
import { isSolanaToken2022Mint } from './token-program';
import { sendSolanaTransaction, type SolanaSendTransactionConnection, type SolanaWalletProvider } from './wallet';
import type { SolanaPriorityLevel, SolanaQuoteResponse } from './types';

export interface BuildSolanaSwapBodyParams {
  quoteResponse: SolanaQuoteResponse;
  userPublicKey: string;
  inputMint: string;
  outputMint: string;
  priorityLevel?: SolanaPriorityLevel;
  dynamicSlippage?: boolean;
  hasToken2022?: boolean;
}

export interface VerifySolanaSwapTransactionExpected {
  userPublicKey: string;
  feeAccount?: string;
  addressLookupTableAccounts?: AddressLookupTableAccount[];
}

export interface ExecuteSolanaSwapParams extends BuildSolanaSwapBodyParams {
  connection: SolanaSendTransactionConnection & {
    getAddressLookupTable?: (accountKey: PublicKey) => Promise<{ value: AddressLookupTableAccount | null }>;
    getBlockHeight: (commitment?: 'confirmed') => Promise<number>;
    simulateTransaction: NonNullable<SolanaSendTransactionConnection['simulateTransaction']>;
  };
  provider: SolanaWalletProvider;
  fetcher?: typeof fetch;
  sendTransaction?: typeof sendSolanaTransaction;
}

export async function isSolanaToken2022(
  connection: Parameters<typeof isSolanaToken2022Mint>[0],
  inputMint: string,
  outputMint: string,
): Promise<boolean> {
  return (await isSolanaToken2022Mint(connection, normalizeSolanaMintForApi(inputMint))) ||
    (await isSolanaToken2022Mint(connection, normalizeSolanaMintForApi(outputMint)));
}

export async function loadSolanaAddressLookupTables(
  connection: { getAddressLookupTable?: (accountKey: PublicKey) => Promise<{ value: AddressLookupTableAccount | null }> },
  transaction: VersionedTransaction,
): Promise<AddressLookupTableAccount[]> {
  const lookups = transaction.message.addressTableLookups ?? [];
  if (lookups.length === 0) return [];
  if (!connection.getAddressLookupTable) {
    throw new Error('Solana transaction uses address lookup tables, but lookup loading is unavailable');
  }

  const accounts: AddressLookupTableAccount[] = [];
  for (const lookup of lookups) {
    const response = await connection.getAddressLookupTable(lookup.accountKey);
    if (!response.value) {
      throw new Error(`Missing Solana address lookup table: ${lookup.accountKey.toBase58()}`);
    }
    accounts.push(response.value);
  }
  return accounts;
}

function buildSolanaPrioritizationFeeLamports(priorityLevel: SolanaPriorityLevel | undefined): unknown {
  const level =
    priorityLevel === 'auto' || priorityLevel === 'medium' || priorityLevel === 'high' || priorityLevel === 'veryHigh'
      ? priorityLevel
      : 'medium';
  if (level === 'auto') return 'auto';
  return {
    priorityLevelWithMaxLamports: {
      maxLamports: 10_000_000,
      priorityLevel: level,
    },
  };
}

export function buildSolanaSwapBody(params: BuildSolanaSwapBodyParams): Record<string, unknown> {
  const quoteResponse = params.hasToken2022
    ? cloneQuoteWithoutPlatformFeeForToken2022(params.quoteResponse)
    : { ...params.quoteResponse };
  if (params.hasToken2022) {
    quoteResponse.platformFee = null;
  }

  const feeAccount = params.hasToken2022
    ? undefined
    : resolveSolanaFeeAccount(params.inputMint, params.outputMint);

  const body: Record<string, unknown> = {
    quoteResponse,
    userPublicKey: params.userPublicKey,
    dynamicComputeUnitLimit: true,
    prioritizationFeeLamports: buildSolanaPrioritizationFeeLamports(params.priorityLevel),
  };

  if (params.dynamicSlippage) body.dynamicSlippage = true;
  if (feeAccount) body.feeAccount = feeAccount;
  return body;
}

export function decodeBase64ToBytes(base64: string): Uint8Array {
  if (typeof globalThis.atob !== 'function') {
    throw new Error('Base64 decoder is not available in this browser');
  }
  const binary = globalThis.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function decodeSolanaSwapTransaction(base64: string): VersionedTransaction {
  return VersionedTransaction.deserialize(decodeBase64ToBytes(base64));
}

function allTransactionAccountKeys(
  transaction: VersionedTransaction,
  addressLookupTableAccounts: AddressLookupTableAccount[] = [],
): PublicKey[] {
  const addressTableLookups = transaction.message.addressTableLookups ?? [];
  if (addressTableLookups.length > 0 && addressLookupTableAccounts.length === 0) {
    throw new Error('Solana transaction account validation requires address lookup tables');
  }
  const accountKeys = transaction.message.getAccountKeys({ addressLookupTableAccounts });
  const keys: PublicKey[] = [];
  for (let index = 0; index < accountKeys.length; index += 1) {
    const key = accountKeys.get(index);
    if (key) keys.push(key);
  }
  return keys;
}

export function verifySolanaSwapTransaction(
  transaction: VersionedTransaction,
  expected: VerifySolanaSwapTransactionExpected,
): void {
  const userPublicKey = new PublicKey(expected.userPublicKey);
  const requiredSignerKeys = transaction.message.staticAccountKeys
    .slice(0, transaction.message.header.numRequiredSignatures)
    .map((key) => key.toBase58());

  if (!requiredSignerKeys.includes(userPublicKey.toBase58())) {
    throw new Error('Solana swap transaction is not signed by the connected wallet');
  }
  if (transaction.message.staticAccountKeys[0]?.toBase58() !== userPublicKey.toBase58()) {
    throw new Error('Solana swap transaction fee payer does not match the connected wallet');
  }

  if (!expected.feeAccount) {
    return;
  }

  const allowedFeeAccounts = new Set(Object.values(SOLANA_FEE_ACCOUNTS_BY_MINT));
  if (!allowedFeeAccounts.has(expected.feeAccount)) {
    throw new Error('Solana swap transaction contains an unknown fee account');
  }
  const accountKeys = allTransactionAccountKeys(transaction, expected.addressLookupTableAccounts);
  if (!accountKeys.some((key) => key.toBase58() === expected.feeAccount)) {
    throw new Error('Solana swap transaction does not contain the expected fee account');
  }
}

function readSwapResponseError(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const simulationError = record.simulationError;
  if (simulationError != null) {
    if (typeof simulationError === 'object') {
      const error = (simulationError as Record<string, unknown>).error;
      if (typeof error === 'string') return error;
    }
    try {
      return `Solana swap simulation failed: ${JSON.stringify(simulationError)}`;
    } catch {
      return 'Solana swap simulation failed';
    }
  }
  const error = record.error;
  return typeof error === 'string' ? error : undefined;
}

const MIN_SOLANA_VALIDITY_BLOCKS = 10;

function readPositiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

function formatSolanaSimulationError(error: unknown): string {
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

async function assertSolanaSwapTransactionReady(
  connection: ExecuteSolanaSwapParams['connection'],
  transaction: VersionedTransaction,
  payload: Record<string, unknown>,
): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
  const lastValidBlockHeight = readPositiveInteger(payload.lastValidBlockHeight);
  if (!lastValidBlockHeight) {
    throw new Error('Invalid Solana swap response: missing lastValidBlockHeight');
  }
  const currentBlockHeight = await connection.getBlockHeight('confirmed');
  if (currentBlockHeight + MIN_SOLANA_VALIDITY_BLOCKS >= lastValidBlockHeight) {
    throw new Error('Solana swap transaction expired before signing');
  }

  const simulation = await connection.simulateTransaction(transaction, {
    commitment: 'confirmed',
    sigVerify: false,
  });
  if (simulation.value.err) {
    throw new Error(
      `Solana transaction simulation failed: ${formatSolanaSimulationError(simulation.value.err)}`,
    );
  }
  return {
    blockhash: transaction.message.recentBlockhash,
    lastValidBlockHeight,
  };
}

export async function executeSolanaSwap(params: ExecuteSolanaSwapParams): Promise<string> {
  const fetcher = params.fetcher ?? fetch;
  const body = buildSolanaSwapBody(params);
  const response = await fetcher(SOLANA_SWAP_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => undefined) as Record<string, unknown> | undefined;
  const error = readSwapResponseError(payload);
  if (!response.ok || error) {
    throw new Error(error ?? `Solana swap failed: ${response.status}`);
  }
  if (!payload || typeof payload.swapTransaction !== 'string') {
    throw new Error('Invalid Solana swap response');
  }

  const transaction = decodeSolanaSwapTransaction(payload.swapTransaction);
  const addressLookupTableAccounts = await loadSolanaAddressLookupTables(params.connection, transaction);
  verifySolanaSwapTransaction(transaction, {
    userPublicKey: params.userPublicKey,
    feeAccount: body.feeAccount as string | undefined,
    addressLookupTableAccounts,
  });
  const validity = await assertSolanaSwapTransactionReady(params.connection, transaction, payload);
  const sender = params.sendTransaction ?? sendSolanaTransaction;
  return sender(params.provider, transaction, params.connection, {
    commitment: 'confirmed',
    ...validity,
  });
}
