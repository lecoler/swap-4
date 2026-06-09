import type { FinalQuote, TxPayload } from '../routefi/types';
import { createPublicClient, custom } from 'viem';
import { createSelectedWalletClient } from './wallet-client';
import type { WalletState } from './wallet-types';
import { getChain, toViemChain } from '../config/chains';
import { submitAtomicBatchIfAvailable } from './tx-batch';

function toBigIntValue(value?: string): bigint | undefined {
  if (!value || value === '0') return undefined;
  return BigInt(value);
}

async function sendTxPayload(state: WalletState, tx: TxPayload): Promise<`0x${string}`> {
  const client = createSelectedWalletClient(state);
  const gas = toBigIntValue(tx.gas ?? tx.gasLimit);
  const gasPrice = toBigIntValue(tx.gasPrice);
  const maxFeePerGas = toBigIntValue(tx.maxFeePerGas);
  const maxPriorityFeePerGas = toBigIntValue(tx.maxPriorityFeePerGas);
  const request: Record<string, unknown> = {
    account: state.account,
    to: tx.to,
    data: tx.data,
    value: toBigIntValue(tx.value),
  };
  if (gas) request.gas = gas;
  if (tx.nonce) request.nonce = Number(tx.nonce);
  if (maxFeePerGas || maxPriorityFeePerGas) {
    if (maxFeePerGas) request.maxFeePerGas = maxFeePerGas;
    if (maxPriorityFeePerGas) request.maxPriorityFeePerGas = maxPriorityFeePerGas;
  } else if (gasPrice) {
    request.gasPrice = gasPrice;
  }
  return client.sendTransaction(request as Parameters<typeof client.sendTransaction>[0]);
}

export async function submitApproveTx(
  state: WalletState,
  finalQuote: FinalQuote,
  waitForReceipt: (hash: `0x${string}`) => Promise<void> = (hash) =>
    waitForTxReceipt(state, hash),
): Promise<`0x${string}` | undefined> {
  if (!finalQuote.needApprove || !finalQuote.approveTx) return undefined;
  const approveHash = await sendTxPayload(state, finalQuote.approveTx);
  // 授权必须确认后才能展示“确认交易”，否则 swap 可能因为 allowance 尚未生效而失败。
  await waitForReceipt(approveHash);
  return approveHash;
}

export async function submitSwapTx(
  state: WalletState,
  finalQuote: FinalQuote,
): Promise<`0x${string}`> {
  return sendTxPayload(state, finalQuote.swapTx);
}

export async function submitBatchedFinalQuote(
  state: WalletState,
  finalQuote: FinalQuote,
): Promise<{ batchId: string; swapHash?: `0x${string}` }> {
  const txs = finalQuote.needApprove && finalQuote.approveTx
    ? [finalQuote.approveTx, finalQuote.swapTx]
    : [finalQuote.swapTx];
  const result = await submitAtomicBatchIfAvailable(state, txs, { skipSupportCheck: true });
  if (!result.submitted || !result.batchId) throw new Error('EIP5792_BATCH_UNAVAILABLE');
  return { batchId: result.batchId, swapHash: result.txHash };
}

async function waitForTxReceipt(state: WalletState, hash: `0x${string}`): Promise<void> {
  const client = createPublicClient({
    chain: toViemChain(getChain(state.chainId)),
    transport: custom(state.provider),
  });
  await client.waitForTransactionReceipt({ hash });
}
