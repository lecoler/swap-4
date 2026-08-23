import type { TxPayload } from '../routefi/types';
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

  const estimatedGas = await withTimeout(
    createSelectedWalletPublicClient(state, { retryCount: 0 }).estimateGas(buildEstimateGasInput(state, tx)),
    EVM_WALLET_ESTIMATE_TIMEOUT_MS,
  );

  const { gas: _gas, gasLimit: _gasLimit, ...baseTx } = tx;
  void _gas;
  void _gasLimit;
  return {
    ...baseTx,
    gas: bufferEvmGasLimit(estimatedGas).toString(),
  };
}
