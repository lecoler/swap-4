import type { TxPayload } from '../routefi/types';
import type { WalletState } from './wallet-types';
import { sendAtomicBatch, supportsAtomicBatch } from './eip5792';

export interface BatchableTx {
  to: `0x${string}`;
  data: `0x${string}`;
  value?: string | bigint;
  gas?: string;
  gasLimit?: string;
  gasPrice?: string;
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
  nonce?: string;
}

interface SubmitAtomicBatchOptions {
  allowBatch?: boolean;
  skipSupportCheck?: boolean;
}

function normalizeValue(value: string | bigint | undefined): string | undefined {
  if (value === undefined) return undefined;
  const normalized = typeof value === 'bigint' ? value.toString() : value;
  return normalized === '0' ? undefined : normalized;
}

function toTxPayload(tx: BatchableTx): TxPayload {
  return {
    to: tx.to,
    data: tx.data,
    value: normalizeValue(tx.value),
    gas: tx.gas,
    gasLimit: tx.gasLimit,
    gasPrice: tx.gasPrice,
    maxFeePerGas: tx.maxFeePerGas,
    maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
    nonce: tx.nonce,
  };
}

export async function submitAtomicBatchIfAvailable(
  state: WalletState,
  txs: BatchableTx[],
  options: SubmitAtomicBatchOptions = {},
): Promise<{ submitted: boolean; batchSupported: boolean; batchId?: string; txHash?: `0x${string}` }> {
  if (!txs.length || options.allowBatch === false) {
    return { submitted: false, batchSupported: false };
  }
  // 外层已经做过能力检测时可跳过，避免重复请求钱包 capabilities。
  const batchSupported = options.skipSupportCheck ? true : await supportsAtomicBatch(state);
  if (!batchSupported) return { submitted: false, batchSupported: false };
  const result = await sendAtomicBatch(state, txs.map(toTxPayload));
  return { submitted: true, batchSupported: true, batchId: result.batchId, txHash: result.txHash };
}
