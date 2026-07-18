import { erc20Abi } from 'viem';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { GasSpeedOverrides } from '../../wallet/gas-overrides';
import type { Token, TxPayload } from '../types';
import { logDevEvent } from '../../../../../shared/debug/dev-event-log';
import { bufferRouteFiGasLimit } from './submit-policy';
import { ensureAllowanceReady, markAllowanceStale } from '../../wallet/allowance-readiness';
import { ensureBalanceReady, markBalanceStale } from '../../wallet/balance-readiness';

export type RouteFiSubmitPrecheckStage =
  | 'gas-price'
  | 'balance'
  | 'allowance'
  | 'static-call'
  | 'estimate-gas'
  | 'gas-funding';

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
  readContract(input: {
    address: `0x${string}`;
    abi: typeof erc20Abi;
    functionName: 'balanceOf' | 'allowance';
    args: readonly `0x${string}`[];
  }): Promise<bigint>;
  call(input: {
    account: `0x${string}`;
    to: `0x${string}`;
    data: `0x${string}`;
    value?: bigint;
  }): Promise<unknown>;
  estimateGas(input: {
    account: `0x${string}`;
    to: `0x${string}`;
    data: `0x${string}`;
    value?: bigint;
    gasPrice: bigint;
  }): Promise<bigint>;
  getBalance(input: { address: `0x${string}` }): Promise<bigint>;
  getGasPrice(): Promise<bigint>;
}

export interface AssertRouteFiInputFundingInput {
  client: RouteFiSubmitPublicClient;
  account: `0x${string}`;
  token: Token;
  requiredInput: bigint;
  spender: `0x${string}`;
  requireAllowance: boolean;
}

export interface PrepareRouteFiTransactionInput {
  chainId?: number;
  client: RouteFiSubmitPublicClient;
  account: `0x${string}`;
  tx: TxPayload;
  gasOverrides?: GasSpeedOverrides;
  funding?: Omit<AssertRouteFiInputFundingInput, 'client' | 'account'>;
}

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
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

export async function assertRouteFiInputFunding(input: AssertRouteFiInputFundingInput): Promise<void> {
  if (isNativeToken(input.token)) {
    try {
      const balance = await ensureBalanceReady({
        chainId: input.token.chainId,
        owner: input.account,
        token: input.token.address,
        read: () => input.client.getBalance({ address: input.account }),
      });
      if (balance < input.requiredInput) {
        markBalanceStale({ chainId: input.token.chainId, owner: input.account, token: input.token.address });
        throw new RouteFiSubmitPrecheckError('balance', 'ROUTEFI_INSUFFICIENT_GAS_BALANCE');
      }
      return;
    } catch (error) {
      if (error instanceof RouteFiSubmitPrecheckError) throw error;
      throw new RouteFiSubmitPrecheckError('balance', 'ROUTEFI_INSUFFICIENT_GAS_BALANCE', error);
    }
  }

  let balance: bigint;
  try {
    balance = await ensureBalanceReady({
      chainId: input.token.chainId,
      owner: input.account,
      token: input.token.address,
      read: () => input.client.readContract({
        address: input.token.address,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [input.account],
      }),
    });
  } catch (error) {
    throw new RouteFiSubmitPrecheckError('balance', 'ROUTEFI_INSUFFICIENT_TOKEN_BALANCE', error);
  }
  if (balance < input.requiredInput) {
    markBalanceStale({ chainId: input.token.chainId, owner: input.account, token: input.token.address });
    throw new RouteFiSubmitPrecheckError('balance', 'ROUTEFI_INSUFFICIENT_TOKEN_BALANCE');
  }
  if (!input.requireAllowance) return;

  let allowance: bigint;
  try {
    allowance = await ensureAllowanceReady({
      chainId: input.token.chainId,
      owner: input.account,
      token: input.token.address,
      spender: input.spender,
      read: () => input.client.readContract({
        address: input.token.address,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [input.account, input.spender],
      }),
    });
  } catch (error) {
    throw new RouteFiSubmitPrecheckError('allowance', 'ROUTEFI_ALLOWANCE_CHANGED', error);
  }
  if (allowance < input.requiredInput) {
    markAllowanceStale({
      chainId: input.token.chainId,
      owner: input.account,
      token: input.token.address,
      spender: input.spender,
    });
    throw new RouteFiSubmitPrecheckError('allowance', 'ROUTEFI_ALLOWANCE_CHANGED');
  }
}

export async function prepareRouteFiTransaction(input: PrepareRouteFiTransactionInput): Promise<TxPayload> {
  if (input.funding) {
    await assertRouteFiInputFunding({
      client: input.client,
      account: input.account,
      ...input.funding,
    });
  }

  const value = txValue(input.tx);
  const executionPayload = {
    account: input.account,
    to: input.tx.to,
    data: input.tx.data,
    ...(value > 0n ? { value } : {}),
  };
  try {
    await input.client.call(executionPayload);
  } catch (error) {
    throw new RouteFiSubmitPrecheckError('static-call', 'ROUTEFI_STATIC_CALL_FAILED', error);
  }

  const base = stripGasFields(input.tx);
  let gasPrice: bigint;
  try {
    gasPrice = input.gasOverrides?.gasPrice
      ? BigInt(input.gasOverrides.gasPrice)
      : await input.client.getGasPrice();
    if (gasPrice <= 0n) throw new Error('invalid gas price');
  } catch (error) {
    throw new RouteFiSubmitPrecheckError('gas-price', 'ROUTEFI_GAS_PRICE_UNAVAILABLE', error);
  }

  let estimatedGas: bigint;
  try {
    estimatedGas = await input.client.estimateGas({ ...executionPayload, gasPrice });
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
    throw new RouteFiSubmitPrecheckError('estimate-gas', 'ROUTEFI_ESTIMATE_GAS_FAILED', error);
  }
  const gas = bufferRouteFiGasLimit(estimatedGas);

  let nativeBalance: bigint;
  try {
    const chainId = input.chainId ?? input.funding?.token.chainId;
    nativeBalance = chainId === undefined
      ? await input.client.getBalance({ address: input.account })
      : await ensureBalanceReady({
          chainId,
          owner: input.account,
          token: ZERO_ADDRESS,
          read: () => input.client.getBalance({ address: input.account }),
        });
  } catch (error) {
    throw new RouteFiSubmitPrecheckError('gas-funding', 'ROUTEFI_INSUFFICIENT_GAS_BALANCE', error);
  }
  if (nativeBalance < value + gas * gasPrice) {
    const chainId = input.chainId ?? input.funding?.token.chainId;
    if (chainId !== undefined) markBalanceStale({ chainId, owner: input.account, token: ZERO_ADDRESS });
    throw new RouteFiSubmitPrecheckError('gas-funding', 'ROUTEFI_INSUFFICIENT_GAS_BALANCE');
  }

  return {
    ...base,
    gas: gas.toString(),
    gasPrice: gasPrice.toString(),
  };
}
