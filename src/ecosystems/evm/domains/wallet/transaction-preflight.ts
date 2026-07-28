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

function collectErrorText(error: unknown, depth = 0): string {
  if (typeof error === 'string') return error.toLowerCase();
  if (!error || typeof error !== 'object' || depth > 6) return '';
  const value = error as {
    cause?: unknown;
    details?: unknown;
    message?: unknown;
    name?: unknown;
    shortMessage?: unknown;
  };
  return [value.name, value.message, value.shortMessage, value.details, collectErrorText(value.cause, depth + 1)]
    .filter((item): item is string => typeof item === 'string')
    .join(' ')
    .toLowerCase();
}

export function isEvmEstimateGasInfrastructureError(error: unknown): boolean {
  const text = collectErrorText(error);
  return /gas required exceeds allowance|gas cap|exceeds block gas limit|timeout|timed out|aborted|network|fetch failed|socket|connection|429|rate limit|too many requests|http 5\d\d|method not found|method is not supported|unsupported method|method does not exist|method is not available|missing trie node|header not found|state unavailable|rlp:\s*expected input list for types\.txdata/.test(text);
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
  if (resolveSubmittedGasLimit(tx)) return tx;

  const estimateInput = buildEstimateGasInput(state, tx);
  let estimatedGas: bigint;
  try {
    estimatedGas = await createSelectedWalletPublicClient(state).estimateGas(estimateInput);
  } catch (error) {
    if (!isEvmEstimateGasInfrastructureError(error)) throw error;
    estimatedGas = await createPublicReadClient(state.chainId).estimateGas(estimateInput);
  }

  const { gas: _gas, gasLimit: _gasLimit, ...baseTx } = tx;
  void _gas;
  void _gasLimit;
  return {
    ...baseTx,
    gas: bufferEvmGasLimit(estimatedGas).toString(),
  };
}
