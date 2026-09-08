import { formatOnChainError } from '../../../../../shared/errors/onchain-error';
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
    case 'ROUTEFI_ALLOWANCE_CHANGED':
    case 'ROUTEFI_ALLOWANCE_NOT_READY':
      return 'allowance';
    case 'ROUTEFI_APPROVE_REVERTED':
      return 'approval-reverted';
    case 'ROUTEFI_INSUFFICIENT_TOKEN_BALANCE':
    case 'ROUTEFI_INSUFFICIENT_GAS_BALANCE':
      return 'balance';
    case 'INSUFFICIENT_OUTPUT':
      return 'quote';
    default:
      return 'none';
  }
}

export function executionFailure(error: unknown, code: EvmExecutionErrorCode | undefined = getEvmExecutionErrorCode(error)): TradeFailure {
  const message = typeof error === 'object' && error !== null && 'message' in error ? error.message : undefined;
  return {
    message: formatEvmExecutionError(error, code) ?? formatOnChainError(error),
    recovery: message === 'SWAP_ALLOWANCE_NOT_READY' ? 'allowance' : recoveryFor(code),
    preflightFailed: message === 'ROUTEFI_ESTIMATE_GAS_FAILED',
  };
}

export async function describeTradeFailure(error: unknown, mode?: TradeMode): Promise<TradeFailure> {
  try {
    return await mode?.describeError?.(error) ?? executionFailure(error);
  } catch {
    return executionFailure(error);
  }
}
