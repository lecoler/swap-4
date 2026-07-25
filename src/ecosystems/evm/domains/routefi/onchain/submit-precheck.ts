import { logDevEvent } from '../../../../../shared/debug/dev-event-log';
import type { TxPayload } from '../types';
import { bufferRouteFiGasLimit } from './submit-policy';

export type RouteFiSubmitPrecheckStage = 'gas-price' | 'estimate-gas';

export class RouteFiSubmitPrecheckError extends Error {
  constructor(
    readonly stage: RouteFiSubmitPrecheckStage,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'RouteFiSubmitPrecheckError';
  }
}

export interface RouteFiSubmitPublicClient {
  estimateGas(input: RouteFiEstimateGasInput): Promise<bigint>;
}

export interface RouteFiEstimateGasInput {
  account: `0x${string}`;
  to: `0x${string}`;
  data: `0x${string}`;
  value?: bigint;
  gasPrice: bigint;
}

export interface PrepareRouteFiTransactionInput {
  client: RouteFiSubmitPublicClient;
  account: `0x${string}`;
  tx: TxPayload;
  gasPriceWei: string;
  fallbackEstimateGas?: (input: RouteFiEstimateGasInput) => Promise<bigint>;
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

export function isRouteFiEstimateGasFallbackError(error: unknown): boolean {
  const text = collectErrorText(error);
  return /gas required exceeds allowance|gas cap|exceeds block gas limit|timeout|timed out|aborted|network|fetch failed|socket|connection|429|rate limit|too many requests|http 5\d\d|missing trie node|header not found|state unavailable|rlp:\s*expected input list for types\.txdata/.test(text);
}

export async function prepareRouteFiTransaction(input: PrepareRouteFiTransactionInput): Promise<TxPayload> {
  let gasPrice: bigint;
  try {
    gasPrice = BigInt(input.gasPriceWei);
    if (gasPrice <= 0n) throw new Error('invalid gas price');
  } catch (error) {
    throw new RouteFiSubmitPrecheckError('gas-price', 'ROUTEFI_GAS_PRICE_UNAVAILABLE', error);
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
      logDevEvent(
        'routefi-submit',
        'estimate-gas:error',
        () => ({
          method: 'eth_estimateGas',
          account: input.account,
          to: input.tx.to,
          selector: input.tx.data.slice(0, 10),
          valueWei: value.toString(),
          gasPriceWei: gasPrice.toString(),
          error: summarizeDevError(error),
        }),
        'error',
      );
    }
    if (!input.fallbackEstimateGas || !isRouteFiEstimateGasFallbackError(error)) {
      throw new RouteFiSubmitPrecheckError('estimate-gas', 'ROUTEFI_ESTIMATE_GAS_FAILED', error);
    }
    try {
      estimatedGas = await input.fallbackEstimateGas(executionPayload);
      if (__DEV_EVENT_LOG__) {
        logDevEvent('routefi-submit', 'estimate-gas:fallback-success', () => ({
          method: 'eth_estimateGas',
          account: input.account,
          to: input.tx.to,
          selector: input.tx.data.slice(0, 10),
        }));
      }
    } catch (fallbackError) {
      throw new RouteFiSubmitPrecheckError('estimate-gas', 'ROUTEFI_ESTIMATE_GAS_FAILED', fallbackError);
    }
  }

  return {
    ...stripGasFields(input.tx),
    gas: bufferRouteFiGasLimit(estimatedGas).toString(),
    gasPrice: gasPrice.toString(),
  };
}
