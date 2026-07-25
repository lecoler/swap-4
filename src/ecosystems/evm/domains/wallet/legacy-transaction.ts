import { chainIdToHex } from '../../config/chains';
import { createPublicReadClient } from '../rpc/public-read-client';
import { normalizeEvmTxHash } from './tx-hash';
import { resolveSubmittedGasLimit, toOptionalBigInt, toOptionalHexQuantity } from './tx-gas';
import type { WalletState } from './wallet-types';

const GAS_LIMIT_BUFFER_NUMERATOR = 120n;
const GAS_LIMIT_BUFFER_DENOMINATOR = 100n;

export interface LegacyWalletTransaction {
  to: `0x${string}`;
  data?: `0x${string}`;
  value?: string | bigint;
  gas?: string;
  gasLimit?: string;
  gasPrice?: string;
  nonce?: string;
}

function bufferGasLimit(gas: bigint): bigint {
  return (
    gas * GAS_LIMIT_BUFFER_NUMERATOR
    + GAS_LIMIT_BUFFER_DENOMINATOR
    - 1n
  ) / GAS_LIMIT_BUFFER_DENOMINATOR;
}

async function assertLegacyWalletChain(state: WalletState): Promise<void> {
  const currentChainId = await state.provider.request<string>({ method: 'eth_chainId' });
  if (currentChainId.toLowerCase() !== chainIdToHex(state.chainId).toLowerCase()) {
    throw new Error(`Wallet chain mismatch: expected ${state.chainId}, received ${currentChainId}`);
  }
}

async function resolveLegacyGasPrice(
  state: WalletState,
  transaction: LegacyWalletTransaction,
): Promise<bigint> {
  const suppliedGasPrice = toOptionalBigInt(transaction.gasPrice);
  if (suppliedGasPrice) return suppliedGasPrice;

  const gasPrice = await createPublicReadClient(state.chainId).request({
    method: 'eth_gasPrice',
  });
  return BigInt(gasPrice);
}

async function resolveLegacyGasLimit(
  state: WalletState,
  transaction: LegacyWalletTransaction,
  gasPrice: bigint,
): Promise<bigint> {
  const suppliedGas = resolveSubmittedGasLimit(transaction);
  if (suppliedGas) return suppliedGas;

  const value = toOptionalBigInt(transaction.value);
  const estimatedGas = await createPublicReadClient(state.chainId).estimateGas({
    account: state.account,
    to: transaction.to,
    data: transaction.data,
    ...(value ? { value } : {}),
    gasPrice,
    type: 'legacy',
  });
  return bufferGasLimit(estimatedGas);
}

/**
 * Sends an injected-wallet transaction on a pre-EIP-1559 chain.
 *
 * A legacy signed transaction has no EIP-2718 type byte. The wallet request
 * therefore uses the legacy fee shape (gasPrice + gas) and deliberately omits
 * `type`, EIP-1559 fee fields, and accessList. This also avoids Viem's
 * wallet_sendTransaction fallback after a provider classifies a legacy-chain
 * RPC error as invalid input.
 */
export async function sendLegacyWalletTransaction(
  state: WalletState,
  transaction: LegacyWalletTransaction,
): Promise<`0x${string}`> {
  await assertLegacyWalletChain(state);
  const gasPrice = await resolveLegacyGasPrice(state, transaction);
  const gas = await resolveLegacyGasLimit(state, transaction, gasPrice);
  const value = toOptionalHexQuantity(transaction.value);
  const nonce = toOptionalHexQuantity(transaction.nonce);
  const result = await state.provider.request({
    method: 'eth_sendTransaction',
    params: [
      {
        from: state.account,
        to: transaction.to,
        ...(transaction.data ? { data: transaction.data } : {}),
        ...(value ? { value } : {}),
        gas: toOptionalHexQuantity(gas),
        gasPrice: toOptionalHexQuantity(gasPrice),
        ...(nonce ? { nonce } : {}),
      },
    ],
  });
  return normalizeEvmTxHash(result);
}
