import { formatOnChainError, isUserRejectedError } from '../../../../../shared/errors/onchain-error';
import { formatEvmExecutionError, getEvmExecutionErrorCode, type EvmExecutionErrorCode } from '../../../domains/wallet/execution-errors';
import type { TradeMode } from './types';

export interface TradeFailure {
  message: string;
  recovery: 'allowance' | 'approval-reverted' | 'balance' | 'quote' | 'none';
  /** Only a top-level preflight failure; nested wallet errors never authorize another signature. */
  preflightFailed: boolean;
  diagnostic?: { event: string; code: string; };
}

function recoveryFor(code: EvmExecutionErrorCode | undefined): TradeFailure['recovery'] {
  switch (code) {
    case 'EVM_ALLOWANCE_CHANGED':
    case 'EVM_ALLOWANCE_NOT_READY':
      return 'allowance';
    case 'EVM_APPROVE_REVERTED':
      return 'approval-reverted';
    case 'EVM_INSUFFICIENT_TOKEN_BALANCE':
    case 'EVM_INSUFFICIENT_GAS_BALANCE':
      return 'balance';
    case 'INSUFFICIENT_OUTPUT':
      return 'quote';
    default:
      return 'none';
  }
}

export function executionFailure(error: unknown, code: EvmExecutionErrorCode | undefined = getEvmExecutionErrorCode(error)): TradeFailure {
  if (isUserRejectedError(error)) return { message: formatOnChainError(error), recovery: 'none', preflightFailed: false };
  const message = typeof error === 'object' && error !== null && 'message' in error ? error.message : undefined;
  return {
    message: formatEvmExecutionError(error, code) ?? formatOnChainError(error),
    recovery: message === 'SWAP_ALLOWANCE_NOT_READY' ? 'allowance' : recoveryFor(code),
    preflightFailed: message === 'EVM_ESTIMATE_GAS_FAILED',
  };
}

export async function describeTradeFailure(error: unknown, mode?: TradeMode): Promise<TradeFailure> {
  try {
    return await mode?.describeError?.(error) ?? executionFailure(error);
  } catch {
    return executionFailure(error);
  }
}
