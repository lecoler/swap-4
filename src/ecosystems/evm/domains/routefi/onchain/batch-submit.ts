import type { FinalQuote, TxPayload } from '../types';
import {
  getAtomicBatchStatus,
  requestAtomicBatch,
  type BatchStatusOptions,
  type CallsStatusReceipt,
  type CallsStatusResult,
} from '../../wallet/eip5792';
import { refreshAtomicBatchSupport } from '../../wallet/wallet-capabilities-cache';
import type { WalletState } from '../../wallet/wallet-types';
import { extractEvmTxHash } from '../../wallet/tx-hash';

export type RouteFiAtomicBatchStatus =
  | { state: 'pending'; batchId: string }
  | { state: 'success'; batchId: string; txHash: `0x${string}` }
  | {
      state: 'failed';
      batchId: string;
      txHash?: `0x${string}`;
      status: 400 | 500 | 600 | 'invalid-atomicity' | 'reverted-receipt';
    };

function walletManagedCall(tx: TxPayload): TxPayload {
  return {
    to: tx.to,
    data: tx.data,
    ...(tx.value === undefined ? {} : { value: tx.value }),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function lastReceiptHash(receipts: CallsStatusReceipt[] | undefined): `0x${string}` | undefined {
  if (!receipts) return undefined;
  for (let index = receipts.length - 1; index >= 0; index -= 1) {
    const hash = extractEvmTxHash(receipts[index]?.transactionHash);
    if (hash) return hash;
  }
  return undefined;
}

function resolveTerminalStatus(batchId: string, result: CallsStatusResult): RouteFiAtomicBatchStatus | undefined {
  const txHash = lastReceiptHash(result.receipts);
  if (result.status === 400 || result.status === 500 || result.status === 600) {
    return { state: 'failed', batchId, status: result.status, ...(txHash ? { txHash } : {}) };
  }
  if (result.status !== 200) return undefined;
  if (result.atomic !== true || !result.receipts?.length) {
    return { state: 'failed', batchId, status: 'invalid-atomicity', ...(txHash ? { txHash } : {}) };
  }
  if (result.receipts.some((receipt) => receipt.status !== '0x1')) {
    return { state: 'failed', batchId, status: 'reverted-receipt', ...(txHash ? { txHash } : {}) };
  }
  if (!txHash) return { state: 'failed', batchId, status: 'invalid-atomicity' };
  return { state: 'success', batchId, txHash };
}

export async function submitRouteFiAtomicBatch(
  wallet: WalletState,
  finalQuote: FinalQuote,
  options: { capabilityAlreadyRefreshed?: boolean } = {},
): Promise<{ batchId: string }> {
  if (!finalQuote.needApprove || !finalQuote.approveTx) {
    throw new Error('ROUTEFI_ATOMIC_APPROVAL_REQUIRED');
  }
  const approvalTxs = finalQuote.approveTxs?.length
    ? finalQuote.approveTxs
    : [finalQuote.approveTx];
  if (!options.capabilityAlreadyRefreshed && !await refreshAtomicBatchSupport(wallet)) {
    throw new Error('ROUTEFI_ATOMIC_BATCH_UNAVAILABLE');
  }
  const batchId = await requestAtomicBatch(wallet, [
    ...approvalTxs.map(walletManagedCall),
    walletManagedCall(finalQuote.swapTx),
  ]);
  return { batchId };
}

export async function waitForRouteFiAtomicBatchStatus(
  wallet: WalletState,
  batchId: string,
  options: BatchStatusOptions = {},
): Promise<RouteFiAtomicBatchStatus> {
  const attempts = options.attempts ?? 8;
  const intervalMs = options.intervalMs ?? 1500;

  for (let index = 0; index < attempts; index += 1) {
    try {
      const terminal = resolveTerminalStatus(batchId, await getAtomicBatchStatus(wallet, batchId));
      if (terminal) return terminal;
    } catch {
      return { state: 'pending', batchId };
    }
    if (index < attempts - 1) await sleep(intervalMs);
  }
  return { state: 'pending', batchId };
}
