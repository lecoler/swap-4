import type { TxPayload } from '../routefi/types';
import { createPublicReadClient } from '../rpc/public-read-client';
import { chainIdToHex } from '../../config/chains';
import { createSelectedWalletPublicClient } from './wallet-client';
import { bufferEvmGasLimit } from './gas-limit-policy';
import { resolveSubmittedGasLimit, toOptionalBigInt } from './tx-gas';
import type { WalletState } from './wallet-types';

type EstimateGasInput = Parameters<
  ReturnType<typeof createSelectedWalletPublicClient>['estimateGas']
>[0];

export const EVM_WALLET_ESTIMATE_TIMEOUT_MS = 5_000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = globalThis.setTimeout(() => {
      const error = new Error('Wallet estimate gas timed out');
      error.name = 'TimeoutError';
      reject(error);
    }, timeoutMs);
    promise.then(
      (value) => {
        globalThis.clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        globalThis.clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

function collectErrorText(error: unknown, depth = 0): string {
  if (typeof error === 'string') return error.toLowerCase();
  if (!error || typeof error !== 'object' || depth > 6) return '';
  const value = error as {
    cause?: unknown;
    details?: unknown;
    error?: unknown;
    innerError?: unknown;
    message?: unknown;
    name?: unknown;
    originalError?: unknown;
    rpcError?: unknown;
    shortMessage?: unknown;
  };
  return [
    value.name,
    value.message,
    value.shortMessage,
    value.details,
    collectErrorText(value.cause, depth + 1),
    collectErrorText(value.error, depth + 1),
    collectErrorText(value.originalError, depth + 1),
    collectErrorText(value.rpcError, depth + 1),
    collectErrorText(value.innerError, depth + 1),
  ]
    .filter((item): item is string => typeof item === 'string')
    .join(' ')
    .toLowerCase();
}

function containsRevertSelector(error: unknown, selector: `0x${string}`, depth = 0): boolean {
  if (typeof error === 'string') return error.toLowerCase().startsWith(selector.toLowerCase());
  if (!error || typeof error !== 'object' || depth > 8) return false;
  const value = error as Record<string, unknown>;
  return containsRevertSelector(value.data, selector, depth + 1)
    || containsRevertSelector(value.raw, selector, depth + 1)
    || containsRevertSelector(value.signature, selector, depth + 1)
    || containsRevertSelector(value.cause, selector, depth + 1)
    || containsRevertSelector(value.error, selector, depth + 1);
}

function containsNonEmptyRevertData(error: unknown, depth = 0): boolean {
  if (typeof error === 'string') return /^0x[\da-f]{8,}$/iu.test(error.trim());
  if (!error || typeof error !== 'object' || depth > 8) return false;
  const value = error as Record<string, unknown>;
  return containsNonEmptyRevertData(value.data, depth + 1)
    || containsNonEmptyRevertData(value.raw, depth + 1)
    || containsNonEmptyRevertData(value.signature, depth + 1)
    || containsNonEmptyRevertData(value.cause, depth + 1)
    || containsNonEmptyRevertData(value.error, depth + 1)
    || containsNonEmptyRevertData(value.originalError, depth + 1)
    || containsNonEmptyRevertData(value.rpcError, depth + 1)
    || containsNonEmptyRevertData(value.innerError, depth + 1);
}

function isGenericRevertReason(reason: string): boolean {
  return /^(?:error|(?:execution|transaction) reverted|revert(?:ed)?|vm execution (?:error|reverted))[.!]?$/iu
    .test(reason.trim());
}

function containsExplicitRevertReason(error: unknown, depth = 0): boolean {
  if (typeof error === 'string') {
    const match = error.match(
      /(?:(?:execution|transaction) reverted|reverted with(?: the following)? reason(?: string)?|vm execution (?:error|reverted))\s*:\s*([^\r\n]+)/iu,
    );
    if (!match?.[1]) return false;
    const reason = match[1].trim().replace(/^["']|["']$/gu, '');
    return Boolean(
      reason
      && !/^0x0*$/iu.test(reason)
      && !/^without (?:a )?reason(?: string)?\.?$/iu.test(reason)
      && !isGenericRevertReason(reason),
    );
  }
  if (!error || typeof error !== 'object' || depth > 8) return false;
  const value = error as Record<string, unknown>;
  return [
    value.message,
    value.shortMessage,
    value.details,
    value.reason,
    value.cause,
    value.error,
    value.originalError,
    value.rpcError,
    value.innerError,
  ].some((item) => containsExplicitRevertReason(item, depth + 1));
}

function isReasonlessContractRevert(error: unknown, text: string): boolean {
  if (!/(?:execution|transaction) reverted|always failing transaction|reverted without (?:a )?reason|vm execution (?:error|reverted)/iu.test(text)) {
    return false;
  }
  return !containsNonEmptyRevertData(error) && !containsExplicitRevertReason(error);
}

export function isEvmEstimateGasInfrastructureError(error: unknown): boolean {
  const text = collectErrorText(error);
  return /gas required exceeds allowance|gas cap|exceeds block gas limit|timeout|timed out|aborted|network|fetch failed|socket|connection|429|rate limit|too many requests|http 5\d\d|method not found|method is not supported|unsupported method|method does not exist|method is not available|missing trie node|header not found|state unavailable|rlp:\s*expected input list for types\.txdata/.test(text)
    || isReasonlessContractRevert(error, text);
}

export async function assertEvmWalletChain(state: WalletState): Promise<void> {
  const currentChainId = await state.provider.request<string>({ method: 'eth_chainId' });
  if (currentChainId.toLowerCase() !== chainIdToHex(state.chainId).toLowerCase()) {
    throw new Error(`Wallet chain mismatch: expected ${state.chainId}, received ${currentChainId}`);
  }
}

function buildEstimateGasInput(state: WalletState, tx: TxPayload): EstimateGasInput {
  const value = toOptionalBigInt(tx.value);
  const gasPrice = toOptionalBigInt(tx.gasPrice);
  const maxFeePerGas = toOptionalBigInt(tx.maxFeePerGas);
  const maxPriorityFeePerGas = toOptionalBigInt(tx.maxPriorityFeePerGas);
  return {
    account: state.account,
    to: tx.to,
    data: tx.data,
    ...(value ? { value } : {}),
    ...(gasPrice
      ? { gasPrice }
      : {
          ...(maxFeePerGas ? { maxFeePerGas } : {}),
          ...(maxPriorityFeePerGas ? { maxPriorityFeePerGas } : {}),
        }),
  } as EstimateGasInput;
}

export async function prepareEvmTransactionForSubmission(
  state: WalletState,
  tx: TxPayload,
): Promise<TxPayload> {
  // Calldata 回退必须先模拟主方法；即使上游带了 gas，也不能跳过这项广播前判断。
  if (resolveSubmittedGasLimit(tx) && !tx.estimateGasFallback) return tx;

  const estimate = async (candidate: TxPayload): Promise<bigint> => {
    const estimateInput = buildEstimateGasInput(state, candidate);
    try {
      return await withTimeout(
        createSelectedWalletPublicClient(state).estimateGas(estimateInput),
        EVM_WALLET_ESTIMATE_TIMEOUT_MS,
      );
    } catch (error) {
      if (!isEvmEstimateGasInfrastructureError(error)) throw error;
      return createPublicReadClient(state.chainId).estimateGas(estimateInput);
    }
  };

  let estimatedGas: bigint;
  let selectedTx = tx;
  try {
    estimatedGas = await estimate(tx);
  } catch (error) {
    const fallback = tx.estimateGasFallback;
    if (!fallback || !containsRevertSelector(error, fallback.onRevertSelector)) throw error;
    selectedTx = { ...tx, data: fallback.data, estimateGasFallback: undefined };
    estimatedGas = await estimate(selectedTx);
  }

  const { gas: _gas, gasLimit: _gasLimit, estimateGasFallback: _fallback, ...baseTx } = selectedTx;
  void _gas;
  void _gasLimit;
  void _fallback;
  return {
    ...baseTx,
    gas: bufferEvmGasLimit(estimatedGas).toString(),
  };
}
