import { encodeFunctionData, erc20Abi } from 'viem';
import type { Address, FinalQuote, TxPayload } from '../routefi/types';
import { createSelectedWalletClient } from './wallet-client';
import type { WalletState } from './wallet-types';
import { submitAtomicBatchIfAvailable } from './tx-batch';
import { applyGasOverridesToTx, type GasSpeedOverrides } from './gas-overrides';
import { createPublicReadClient } from '../rpc/public-read-client';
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

export interface SubmittedTxReceipt {
  status: 'success' | 'reverted';
}

const WALLET_RECEIPT_POLL_INTERVAL_MS = 1_200;

function parseWalletReceipt(value: unknown): SubmittedTxReceipt | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const status = (value as { status?: unknown }).status;
  if (status === '0x1' || status === '0x01' || status === 1 || status === 1n || status === 'success') {
    return { status: 'success' };
  }
  if (status === '0x0' || status === '0x00' || status === 0 || status === 0n || status === 'reverted') {
    return { status: 'reverted' };
  }
  return undefined;
}

async function readWalletReceipt(
  state: WalletState,
  hash: `0x${string}`,
): Promise<SubmittedTxReceipt | undefined> {
  const receipt = await state.provider.request<unknown>({
    method: 'eth_getTransactionReceipt',
    params: [hash],
  });
  return parseWalletReceipt(receipt);
}

function pollWalletReceipt(
  state: WalletState,
  hash: `0x${string}`,
): { promise: Promise<SubmittedTxReceipt>; cancel: () => void } {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<SubmittedTxReceipt>((resolve, reject) => {
    const poll = async () => {
      if (cancelled) return;
      try {
        const receipt = await readWalletReceipt(state, hash);
        if (receipt) {
          resolve(receipt);
          return;
        }
      } catch (error) {
        reject(error);
        return;
      }
      if (!cancelled) timer = setTimeout(() => void poll(), WALLET_RECEIPT_POLL_INTERVAL_MS);
    };
    void poll();
  });
  return {
    promise,
    cancel: () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    },
  };
}

function firstSuccessfulReceipt(
  publicReceipt: Promise<SubmittedTxReceipt>,
  walletReceipt: Promise<SubmittedTxReceipt>,
): Promise<SubmittedTxReceipt> {
  return new Promise((resolve, reject) => {
    let failures = 0;
    let latestError: unknown;
    const rejected = (error: unknown) => {
      failures += 1;
      latestError = error;
      if (failures === 2) reject(latestError);
    };
    publicReceipt.then(resolve, rejected);
    walletReceipt.then(resolve, rejected);
  });
}

async function sendTxPayload(state: WalletState, tx: TxPayload, options: SubmitTxOptions = {}): Promise<`0x${string}`> {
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
  const client = createPublicReadClient(state.chainId);
  try {
    const walletReceipt = await readWalletReceipt(state, txHash);
    if (walletReceipt) return walletReceipt;
  } catch {
    return client.waitForTransactionReceipt({ hash: txHash });
  }

  const walletPolling = pollWalletReceipt(state, txHash);
  try {
    return await firstSuccessfulReceipt(
      client.waitForTransactionReceipt({ hash: txHash }),
      walletPolling.promise,
    );
  } finally {
    walletPolling.cancel();
  }
}
