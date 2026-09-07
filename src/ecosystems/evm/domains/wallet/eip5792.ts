import { chainIdToHex, getChain } from '../../config/chains';
import type { TxPayload } from '../trading/types';
import type { WalletState } from './wallet-types';
import { extractEvmTxHash } from './tx-hash';
import { resolveSubmittedGasLimit, toOptionalHexQuantity } from './tx-gas';

interface SendCallsResult {
  id: string;
}

export interface CallsStatusReceipt {
  transactionHash?: `0x${string}`;
  status?: string;
}

export interface CallsStatusResult {
  status?: number;
  atomic?: boolean;
  receipts?: CallsStatusReceipt[];
}

export interface AtomicBatchResult {
  batchId: string;
  txHash?: `0x${string}`;
}

export interface BatchStatusOptions {
  attempts?: number;
  intervalMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

function readAtomicStatus(capabilities: unknown, chainHex: `0x${string}`): string | undefined {
  if (!isRecord(capabilities)) return undefined;
  const normalizedEntries = Object.fromEntries(Object.entries(capabilities).map(([key, value]) => [key.toLowerCase(), value]));
  const chainCapabilities = normalizedEntries[chainHex.toLowerCase()] ?? normalizedEntries['0x0'];
  if (!isRecord(chainCapabilities)) return undefined;
  const atomic = chainCapabilities.atomic;
  if (!isRecord(atomic)) return undefined;
  return typeof atomic.status === 'string' ? atomic.status : undefined;
}

function toCall(tx: TxPayload): {
  to: `0x${string}`;
  data?: `0x${string}`;
  value?: `0x${string}`;
  gas?: `0x${string}`;
  gasPrice?: `0x${string}`;
  maxFeePerGas?: `0x${string}`;
  maxPriorityFeePerGas?: `0x${string}`;
} {
  const value = toOptionalHexQuantity(tx.value);
  const gas = toOptionalHexQuantity(resolveSubmittedGasLimit(tx));
  const gasPrice = toOptionalHexQuantity(tx.gasPrice);
  const maxFeePerGas = toOptionalHexQuantity(tx.maxFeePerGas);
  const maxPriorityFeePerGas = toOptionalHexQuantity(tx.maxPriorityFeePerGas);
  const usesEip1559Fees = Boolean(maxFeePerGas || maxPriorityFeePerGas);
  return {
    to: tx.to,
    data: tx.data,
    ...(value ? { value } : {}),
    ...(gas ? { gas } : {}),
    ...(!usesEip1559Fees && gasPrice ? { gasPrice } : {}),
    ...(maxFeePerGas ? { maxFeePerGas } : {}),
    ...(maxPriorityFeePerGas ? { maxPriorityFeePerGas } : {}),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function latestTransactionHash(receipts: CallsStatusResult['receipts']): `0x${string}` | undefined {
  if (!receipts) return undefined;
  for (let index = receipts.length - 1; index >= 0; index -= 1) {
    const txHash = extractEvmTxHash(receipts[index]?.transactionHash);
    if (txHash) return txHash;
  }
  return undefined;
}

export async function supportsAtomicBatch(state: WalletState): Promise<boolean> {
  if (getChain(state.chainId).transactionType === 'legacy') return false;
  try {
    const chainHex = chainIdToHex(state.chainId);
    const capabilities = await state.provider.request({
      method: 'wallet_getCapabilities',
      params: [state.account, [chainHex]],
    });
    const status = readAtomicStatus(capabilities, chainHex);
    return status === 'supported' || status === 'ready';
  } catch {
    return false;
  }
}

export async function requestAtomicBatch(state: WalletState, txs: TxPayload[]): Promise<string> {
  if (getChain(state.chainId).transactionType === 'legacy') {
    throw new Error('LEGACY_CHAIN_ATOMIC_BATCH_UNSUPPORTED');
  }
  const result = await state.provider.request<SendCallsResult>({
    method: 'wallet_sendCalls',
    params: [
      {
        version: '2.0.0',
        from: state.account,
        chainId: chainIdToHex(state.chainId),
        atomicRequired: true,
        calls: txs.map(toCall),
      },
    ],
  });
  return result.id;
}

export function getAtomicBatchStatus(state: WalletState, batchId: string): Promise<CallsStatusResult> {
  return state.provider.request<CallsStatusResult>({
    method: 'wallet_getCallsStatus',
    params: [batchId],
  });
}

async function waitForBatchTxHash(
  state: WalletState,
  batchId: string,
  options: BatchStatusOptions = {},
): Promise<`0x${string}` | undefined> {
  const attempts = options.attempts ?? 8;
  const intervalMs = options.intervalMs ?? 1500;

  for (let index = 0; index < attempts; index += 1) {
    const status = await getAtomicBatchStatus(state, batchId);
    const txHash = latestTransactionHash(status.receipts);
    if (txHash) return txHash;
    if (typeof status.status === 'number' && status.status >= 400) {
      throw new Error('EIP5792_BATCH_FAILED');
    }
    if (index < attempts - 1) await sleep(intervalMs);
  }

  return undefined;
}

export async function sendAtomicBatch(
  state: WalletState,
  txs: TxPayload[],
  options?: BatchStatusOptions,
): Promise<AtomicBatchResult> {
  const batchId = await requestAtomicBatch(state, txs);
  const txHash = await waitForBatchTxHash(state, batchId, options);
  return { batchId, txHash };
}
