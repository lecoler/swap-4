import type { FinalQuote, TxPayload } from '../routefi/types';
import { createPublicClient, custom } from 'viem';
import { createSelectedWalletClient } from './wallet-client';
import type { WalletState } from './wallet-types';
import { getChain, toViemChain } from '../../config/chains';
import { submitAtomicBatchIfAvailable } from './tx-batch';
import { applyGasOverridesToTx, type GasSpeedOverrides } from './gas-overrides';

interface SubmitTxOptions {
  gasOverrides?: GasSpeedOverrides;
}

export interface SubmittedTxReceipt {
  status: 'success' | 'reverted';
}

function toBigIntValue(value?: string): bigint | undefined {
  if (!value || value === '0') return undefined;
  return BigInt(value);
}

async function sendTxPayload(state: WalletState, tx: TxPayload, options: SubmitTxOptions = {}): Promise<`0x${string}`> {
  const client = createSelectedWalletClient(state);
  const resolvedTx = applyGasOverridesToTx(tx, options.gasOverrides ?? {});
  const gas = toBigIntValue(resolvedTx.gas ?? resolvedTx.gasLimit);
  const gasPrice = toBigIntValue(resolvedTx.gasPrice);
  const maxFeePerGas = toBigIntValue(resolvedTx.maxFeePerGas);
  const maxPriorityFeePerGas = toBigIntValue(resolvedTx.maxPriorityFeePerGas);
  const request: Record<string, unknown> = {
    account: state.account,
    to: resolvedTx.to,
    data: resolvedTx.data,
    value: toBigIntValue(resolvedTx.value),
  };
  if (gas) request.gas = gas;
  if (resolvedTx.nonce) request.nonce = Number(resolvedTx.nonce);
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
  const txs = finalQuote.needApprove && finalQuote.approveTx
    ? [finalQuote.approveTx, finalQuote.swapTx]
    : [finalQuote.swapTx];
  const result = await submitAtomicBatchIfAvailable(state, txs, { skipSupportCheck: true, gasOverrides: options.gasOverrides });
  if (!result.submitted || !result.batchId) throw new Error('EIP5792_BATCH_UNAVAILABLE');
  return { batchId: result.batchId, swapHash: result.txHash };
}

export async function waitForSubmittedTxReceipt(state: WalletState, hash: `0x${string}`): Promise<SubmittedTxReceipt> {
  const client = createPublicClient({
    chain: toViemChain(getChain(state.chainId)),
    transport: custom(state.provider),
  });
  return client.waitForTransactionReceipt({ hash });
}
