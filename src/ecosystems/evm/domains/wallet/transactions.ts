import { encodeFunctionData, erc20Abi } from 'viem';
import type { Address, FinalQuote, TxPayload } from '../trading/types';
import { createSelectedWalletClient } from './wallet-client';
import type { WalletState } from './wallet-types';
import { submitAtomicBatchIfAvailable } from './tx-batch';
import { applyGasOverridesToTx, type GasSpeedOverrides } from './gas-overrides';
import { watchSubmittedReceipt, type SubmittedTxReceipt } from './receipt-watcher';
export type { SubmittedTxReceipt } from './receipt-watcher';
import { normalizeEvmTxHash } from './tx-hash';
import { resolveSubmittedGasLimit, toOptionalBigInt } from './tx-gas';
import { getChain } from '../../config/chains';
import { sendLegacyWalletTransaction } from './legacy-transaction';
import {
  prepareEvmTransactionForSubmission,
} from './transaction-preflight';

interface SubmitTxOptions {
  gasOverrides?: GasSpeedOverrides;
  onWalletRequest?: () => void;
}

export async function sendTxPayload(state: WalletState, tx: TxPayload, options: SubmitTxOptions = {}): Promise<`0x${string}`> {
  const resolvedTx = applyGasOverridesToTx(tx, options.gasOverrides ?? {});
  const transactionType = getChain(state.chainId).transactionType;
  if (transactionType === 'legacy') {
    return sendLegacyWalletTransaction(state, resolvedTx, options.onWalletRequest);
  }

  const preparedTx = await prepareEvmTransactionForSubmission(state, resolvedTx);
  const client = createSelectedWalletClient(state);
  const gas = resolveSubmittedGasLimit(preparedTx);
  const gasPrice = toOptionalBigInt(preparedTx.gasPrice);
  const maxFeePerGas = toOptionalBigInt(preparedTx.maxFeePerGas);
  const maxPriorityFeePerGas = toOptionalBigInt(preparedTx.maxPriorityFeePerGas);
  const request: Record<string, unknown> = {
    account: state.account,
    to: preparedTx.to,
    data: preparedTx.data,
    value: toOptionalBigInt(preparedTx.value),
  };
  if (gas) request.gas = gas;
  if (preparedTx.nonce) request.nonce = Number(preparedTx.nonce);
  if (transactionType) {
    request.type = transactionType;
    request.chain = client.chain;
  }
  if (maxFeePerGas || maxPriorityFeePerGas) {
    if (maxFeePerGas) request.maxFeePerGas = maxFeePerGas;
    if (maxPriorityFeePerGas) request.maxPriorityFeePerGas = maxPriorityFeePerGas;
  } else if (gasPrice) {
    request.gasPrice = gasPrice;
  }
  options.onWalletRequest?.();
  return normalizeEvmTxHash(await client.sendTransaction(request as Parameters<typeof client.sendTransaction>[0]));
}

export async function submitApproveTx(
  state: WalletState,
  finalQuote: FinalQuote,
  waitForReceipt: (hash: `0x${string}`) => Promise<unknown> = (hash) =>
    waitForSubmittedTxReceipt(state, hash),
  options: SubmitTxOptions = {},
): Promise<`0x${string}` | undefined> {
  if (!finalQuote.needApprove || !finalQuote.approveTx) return undefined;
  const approveHash = await sendTxPayload(state, finalQuote.approveTx, options);
  // 授权必须确认后才能展示“确认交易”，否则 swap 可能因为 allowance 尚未生效而失败。
  await waitForReceipt(approveHash);
  return approveHash;
}

export async function submitErc20ApprovalAmount(input: {
  wallet: WalletState;
  token: Address;
  spender: Address;
  amount: bigint;
  gasOverrides?: GasSpeedOverrides;
}): Promise<`0x${string}`> {
  return sendTxPayload(input.wallet, {
    to: input.token,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'approve',
      args: [input.spender, input.amount],
    }),
  }, { gasOverrides: input.gasOverrides });
}

export async function submitSwapTx(
  state: WalletState,
  finalQuote: FinalQuote,
  options: SubmitTxOptions = {},
): Promise<`0x${string}`> {
  return sendTxPayload(state, finalQuote.swapTx, options);
}

export async function submitBatchedFinalQuote(
  state: WalletState,
  finalQuote: FinalQuote,
  options: SubmitTxOptions = {},
): Promise<{ batchId: string; swapHash?: `0x${string}` }> {
  const approvalTxs = finalQuote.needApprove && finalQuote.approveTx
    ? (finalQuote.approveTxs?.length ? finalQuote.approveTxs : [finalQuote.approveTx])
    : [];
  const txs = [...approvalTxs, finalQuote.swapTx];
  const result = await submitAtomicBatchIfAvailable(state, txs, { skipSupportCheck: true, gasOverrides: options.gasOverrides });
  if (!result.submitted || !result.batchId) throw new Error('EIP5792_BATCH_UNAVAILABLE');
  return { batchId: result.batchId, swapHash: result.txHash };
}

export async function waitForSubmittedTxReceipt(state: WalletState, hash: unknown): Promise<SubmittedTxReceipt> {
  const txHash = normalizeEvmTxHash(hash);
  return watchSubmittedReceipt(state, txHash);
}
