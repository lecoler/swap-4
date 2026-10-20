import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import type { TxPayload } from '../trading/types';
import { bufferEvmGasLimit } from './gas-limit-policy';

export type OnchainSubmitPrecheckStage = 'gas-price' | 'estimate-gas';

export class OnchainSubmitPrecheckError extends Error {
  constructor(
    readonly stage: OnchainSubmitPrecheckStage,
    message: string,
    readonly cause?: unknown,
    readonly transaction?: Pick<TxPayload, 'to' | 'data'>,
  ) {
    super(message);
    this.name = 'OnchainSubmitPrecheckError';
  }
}

export interface OnchainSubmitPublicClient {
  estimateGas(input: OnchainEstimateGasInput): Promise<bigint>;
}

export interface OnchainEstimateGasInput {
  account: `0x${string}`;
  to: `0x${string}`;
  data: `0x${string}`;
  value?: bigint;
  gasPrice: bigint;
}

export interface PrepareOnchainTransactionInput {
  client: OnchainSubmitPublicClient;
  account: `0x${string}`;
  tx: TxPayload;
  gasPriceWei: string;
  logScope?: 'onchain-submit' | 'routefi-submit';
}

function txValue(tx: TxPayload): bigint {
  return tx.value ? BigInt(tx.value) : 0n;
}

function stripGasFields(tx: TxPayload): TxPayload {
  const {
    gas: _gas,
    gasLimit: _gasLimit,
    gasPrice: _gasPrice,
    maxFeePerGas: _maxFeePerGas,
    maxPriorityFeePerGas: _maxPriorityFeePerGas,
    ...base
  } = tx;
  void _gas;
  void _gasLimit;
  void _gasPrice;
  void _maxFeePerGas;
  void _maxPriorityFeePerGas;
  return base;
}

function summarizeDevError(error: unknown, depth = 0): Record<string, unknown> {
  const value = error && typeof error === 'object' ? error as Record<string, unknown> : undefined;
  const summary: Record<string, unknown> = {
    name: typeof value?.name === 'string' ? value.name : error instanceof Error ? error.name : typeof error,
    message: error instanceof Error ? error.message : typeof error === 'string' ? error : String(error),
  };
  for (const field of ['shortMessage', 'details', 'reason'] as const) {
    if (typeof value?.[field] === 'string') summary[field] = value[field];
  }
  if (typeof value?.code === 'string' || typeof value?.code === 'number') summary.code = value.code;
  if (depth < 2 && value?.cause !== undefined) summary.cause = summarizeDevError(value.cause, depth + 1);
  return summary;
}

export async function prepareOnchainTransaction(input: PrepareOnchainTransactionInput): Promise<TxPayload> {
  let gasPrice: bigint;
  try {
    gasPrice = BigInt(input.gasPriceWei);
    if (gasPrice <= 0n) throw new Error('invalid gas price');
  } catch (error) {
    throw new OnchainSubmitPrecheckError('gas-price', 'EVM_GAS_PRICE_UNAVAILABLE', error);
  }

  const value = txValue(input.tx);
  const executionPayload = {
    account: input.account,
    to: input.tx.to,
    data: input.tx.data,
    ...(value > 0n ? { value } : {}),
    gasPrice,
  };
  let estimatedGas: bigint;
  try {
    estimatedGas = await input.client.estimateGas(executionPayload);
  } catch (error) {
    if (__DEV_EVENT_LOG__) {
      logDevEvent(input.logScope ?? 'onchain-submit', 'estimate-gas:error', () => ({
        method: 'eth_estimateGas',
        account: input.account,
        to: input.tx.to,
        selector: input.tx.data.slice(0, 10),
        valueWei: value.toString(),
        gasPriceWei: gasPrice.toString(),
        error: summarizeDevError(error),
      }), 'error');
    }
    throw new OnchainSubmitPrecheckError('estimate-gas', 'EVM_ESTIMATE_GAS_FAILED', error, { to: input.tx.to, data: input.tx.data });
  }

  return {
    ...stripGasFields(input.tx),
    gas: bufferEvmGasLimit(estimatedGas).toString(),
    gasPrice: gasPrice.toString(),
  };
}
