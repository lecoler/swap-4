import type { TxPayload } from '../routefi/types';
import type { WalletState } from './wallet-types';
import { sendAtomicBatch } from './eip5792';
import { applyGasOverridesToTx, type GasSpeedOverrides } from './gas-overrides';
import { loadAtomicBatchSupport } from './wallet-capabilities-cache';
import { getChain } from '../../config/chains';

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
  gasOverrides?: GasSpeedOverrides;
}

function normalizeValue(value: string | bigint | undefined): string | undefined {
  if (value === undefined) return undefined;
  const normalized = typeof value === 'bigint' ? value.toString() : value;
  return normalized === '0' ? undefined : normalized;
}

function toTxPayload(tx: BatchableTx, gasOverrides?: GasSpeedOverrides): TxPayload {
  const resolvedTx = applyGasOverridesToTx(tx, gasOverrides ?? {});
  return {
    to: resolvedTx.to,
    data: resolvedTx.data,
    value: normalizeValue(resolvedTx.value),
    gas: resolvedTx.gas,
    gasLimit: resolvedTx.gasLimit,
    gasPrice: resolvedTx.gasPrice,
    maxFeePerGas: resolvedTx.maxFeePerGas,
    maxPriorityFeePerGas: resolvedTx.maxPriorityFeePerGas,
    nonce: resolvedTx.nonce,
  };
}

export async function submitAtomicBatchIfAvailable(
  state: WalletState,
  txs: BatchableTx[],
  options: SubmitAtomicBatchOptions = {},
): Promise<{ submitted: boolean; batchSupported: boolean; batchId?: string; txHash?: `0x${string}` }> {
  if (
    !txs.length
    || options.allowBatch === false
    || getChain(state.chainId).transactionType === 'legacy'
  ) {
    return { submitted: false, batchSupported: false };
  }
  // 外层已经做过能力检测时可跳过，避免重复请求钱包 capabilities。
  const batchSupported = options.skipSupportCheck ? true : await loadAtomicBatchSupport(state);
  if (!batchSupported) return { submitted: false, batchSupported: false };
  const result = await sendAtomicBatch(state, txs.map((tx) => toTxPayload(tx, options.gasOverrides)));
  return { submitted: true, batchSupported: true, batchId: result.batchId, txHash: result.txHash };
}
