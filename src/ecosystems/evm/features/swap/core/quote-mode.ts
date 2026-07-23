import {
  FeeMode as OnchainFeeMode,
  inferOnchainFeeMode,
  isRouteFiOnchainEnabled,
} from '../../../domains/routefi/onchain/fee-mode';
import type { FeeMode, QuoteSide } from '../../../domains/routefi/types';

export type EditedSide = 'pay' | 'receive';
export { isRouteFiOnchainEnabled };

export type RouteFiQuoteFeeModePolicy =
  | { allowed: true; feeMode: FeeMode }
  | { allowed: false; reason: 'TOKEN_TO_TOKEN_NOT_ALLOWED' };

export function quoteSideFromEditedSide(side: EditedSide): QuoteSide {
  return side === 'pay' ? 'EXACT_INPUT' : 'EXACT_OUTPUT';
}

export function inferRouteFiQuoteFeeMode(chainId: number, tokenIn: string, tokenOut: string): FeeMode {
  const feeMode = inferOnchainFeeMode(chainId, tokenIn, tokenOut);
  if (feeMode === OnchainFeeMode.FROM_OUTPUT) return 'FROM_OUTPUT';
  if (feeMode === OnchainFeeMode.FROM_OUTPUT_CONVERT) return 'FROM_OUTPUT_CONVERT';
  return 'FROM_INPUT';
}

export function resolveRouteFiQuoteFeeModePolicy(
  chainId: number,
  tokenIn: string,
  tokenOut: string,
): RouteFiQuoteFeeModePolicy {
  try {
    return {
      allowed: true,
      feeMode: inferRouteFiQuoteFeeMode(chainId, tokenIn, tokenOut),
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'TOKEN_TO_TOKEN_NOT_ALLOWED') {
      return { allowed: false, reason: 'TOKEN_TO_TOKEN_NOT_ALLOWED' };
    }
    throw error;
  }
}
