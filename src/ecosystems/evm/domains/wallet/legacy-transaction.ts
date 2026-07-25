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

interface ResolvedLegacyWalletTransaction {
  from: `0x${string}`;
  to: `0x${string}`;
  data: `0x${string}`;
  value: bigint;
  gas: bigint;
  gasPrice: bigint;
  nonce?: bigint;
}

interface TokenPocketLegacyGasOption {
  level: 'slow' | 'normal' | 'fast' | 'custom';
  price: number;
  fee: number;
  gasPrice: `0x${string}`;
  gasLimit: `0x${string}`;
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

function toLegacyProviderRequest(
  state: WalletState,
  transaction: ResolvedLegacyWalletTransaction,
): Record<string, unknown> {
  const gas = toOptionalHexQuantity(transaction.gas) ?? '0x0';
  const gasPrice = toOptionalHexQuantity(transaction.gasPrice) ?? '0x0';
  const request: Record<string, unknown> = {
    from: transaction.from,
    to: transaction.to,
    data: transaction.data,
    value: toOptionalHexQuantity(transaction.value) ?? '0x0',
    gas,
    gasPrice,
    ...(transaction.nonce === undefined
      ? {}
      : { nonce: toOptionalHexQuantity(transaction.nonce) ?? '0x0' }),
    chainId: chainIdToHex(state.chainId),
    type: '0x0',
  };
  if (state.walletId === 'tokenpocket') {
    const baseOption = {
      price: Number(transaction.gasPrice),
      fee: Number(transaction.gasPrice),
      gasPrice,
      gasLimit: gas,
    };
    const gasList: TokenPocketLegacyGasOption[] = [
      { ...baseOption, level: 'slow' },
      { ...baseOption, level: 'normal' },
      { ...baseOption, level: 'fast' },
      { ...baseOption, level: 'custom' },
    ];
    request.gasList = gasList;
    request.selectedGas = gasList[1];
  }
  return request;
}

/**
 * Sends an injected-wallet transaction on a pre-EIP-1559 chain.
 *
 * TokenPocket ignores the standard Type-0 hint after opening its custom-chain
 * fee editor and selects the signed transaction type from the editor's gas
 * options. Supplying its recognized legacy gas list prevents that editor from
 * replacing gasPrice with EIP-1559 fields. Other wallets receive only the
 * standard EIP-1193 fields.
 */
export async function sendLegacyWalletTransaction(
  state: WalletState,
  transaction: LegacyWalletTransaction,
): Promise<`0x${string}`> {
  await assertLegacyWalletChain(state);
  const gasPrice = await resolveLegacyGasPrice(state, transaction);
  const gas = await resolveLegacyGasLimit(state, transaction, gasPrice);
  const resolvedTransaction: ResolvedLegacyWalletTransaction = {
    from: state.account,
    to: transaction.to,
    data: transaction.data ?? '0x',
    value: toOptionalBigInt(transaction.value) ?? 0n,
    gas,
    gasPrice,
    nonce: toOptionalBigInt(transaction.nonce),
  };
  const result = await state.provider.request({
    method: 'eth_sendTransaction',
    params: [toLegacyProviderRequest(state, resolvedTransaction)],
  });
  return normalizeEvmTxHash(result);
}
