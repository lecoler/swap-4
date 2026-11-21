import { t } from '../../../../shared/i18n';
import { bytesToHex, erc20Abi, type Address, type Hex } from 'viem';
import { createPublicReadClient } from '../rpc/public-read-client';
import { ApiError, LIMIT_CONTRACT, type createClient, type Prepared, type PrepareRequest } from './client';

export type LimitClient = ReturnType<typeof createClient>;
export type OrderAttempt = {
  key: string;
  request: PrepareRequest;
  prepared?: Prepared;
  signature?: Hex;
};

export function createPrepareKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  // Set the UUID version and variant bits in the random bytes.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytesToHex(bytes).slice(2);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export async function readFunding(maker: Address, token: Address, amount: string) {
  const rpc = createPublicReadClient(56);
  const [balance, allowance] = await Promise.all([
    rpc.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [maker] }),
    rpc.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [maker, LIMIT_CONTRACT] }),
  ]);
  if (balance < BigInt(amount)) throw Error('INSUFFICIENT_BALANCE');
  return { needsApproval: allowance < BigInt(amount), allowance };
}

export async function prepareAttempt(client: LimitClient, maker: Address, attempt: OrderAttempt) {
  if (attempt.prepared && Date.now() >= Number(attempt.prepared.prepareExpiresAt) * 1000) {
    if (attempt.signature) throw Error('CHECK_SUBMISSION');
    attempt.key = createPrepareKey();
    attempt.prepared = undefined;
  }
  const result = attempt.prepared ?? await client.prepare(attempt.request, attempt.key);
  client.validatePrepared(result, attempt.request, maker);
  attempt.prepared = result;
  return result;
}

/** A lost submit response can be retried even after the five-minute preparation window. */
export async function deliverSignedOrder(client: LimitClient, attempt: OrderAttempt) {
  const { prepared, signature } = attempt;
  if (!prepared || !signature) throw Error('MISSING_SIGNATURE');
  let result;
  try {
    result = await client.detail(prepared.orderHash);
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
    result = await client.submit(prepared.prepareId, signature);
  }
  if (result.orderHash.toLowerCase() !== prepared.orderHash.toLowerCase()) throw Error('ORDER_HASH_MISMATCH');
  return result;
}

export const businessLabels = {
  WAITING: () => t('Waiting for target price'), EXECUTING: () => t('Executing'), FILLED: () => t('Filled'),
  CANCEL_PENDING: () => t('Cancellation pending'), CANCELLED: () => t('Cancelled'), EXPIRED: () => t('Expired'), AUTO_PAUSED: () => t('Execution paused'),
} as const;

export function errorText(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  const labels: Record<string, () => string> = {
    INSUFFICIENT_BALANCE: () => t('Insufficient balance'), PREPARATION_EXPIRED: () => t('Order preparation expired. Prepare again.'),
    WALLET_CHANGED: () => t('Wallet changed. Please try again.'), ORDER_HASH_MISMATCH: () => t('Order verification failed.'),
    PREPARATION_NOT_FOUND: () => t('Order preparation expired. Prepare again.'), HTTP_ERROR: () => t('Order service unavailable.'),
  };
  if (error instanceof ApiError) return [labels[error.code]?.() ?? t('Order service error'), error.code, error.requestId].filter(Boolean).join(' · ');
  if (typeof error === 'object' && error && 'code' in error && Number(error.code) === 4001) return t('Wallet request rejected.');
  return labels[code]?.() ?? t('Unable to complete this step. Please try again.');
}
