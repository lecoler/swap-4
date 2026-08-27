import {
  FeeMode as OnchainFeeMode,
  inferOnchainFeeMode,
  isRouteFiOnchainEnabled,
} from '../../../domains/routefi/onchain/fee-mode';
import type { FeeMode, QuoteSide } from '../../../domains/routefi/types';
import { isCommonTokenAddress } from '../../../domains/tokens/common-tokens';
import { isBscUnifiedOneSidedPairAllowed } from '../../../domains/unified/chains/bsc/hot-tokens';
import {
  allowsArbitraryUnifiedTokenPairs,
  isUnifiedSwapRuntime,
} from '../../../domains/unified/core/chain-engine';

export type EditedSide = 'pay' | 'receive';
export { isRouteFiOnchainEnabled };

export function isStandardOnchainSwapEnabled(chainId: number): boolean {
  return isUnifiedSwapRuntime(chainId) || isRouteFiOnchainEnabled(chainId);
}

export type OnchainQuoteFeeModePolicy =
  | { allowed: true; feeMode: FeeMode }
  | { allowed: false; reason: 'TOKEN_TO_TOKEN_NOT_ALLOWED' };

export function quoteSideFromEditedSide(side: EditedSide): QuoteSide {
  return side === 'pay' ? 'EXACT_INPUT' : 'EXACT_OUTPUT';
}

export function inferStandardOnchainQuoteFeeMode(chainId: number, tokenIn: string, tokenOut: string): FeeMode {
  if (isUnifiedSwapRuntime(chainId)) {
    const inputIsBase = isCommonTokenAddress(chainId, tokenIn);
    const outputIsBase = isCommonTokenAddress(chainId, tokenOut);
    if (!inputIsBase && !outputIsBase) {
      if (allowsArbitraryUnifiedTokenPairs(chainId)) return 'FROM_OUTPUT_CONVERT';
      throw new Error('TOKEN_TO_TOKEN_NOT_ALLOWED');
    }
    return inputIsBase ? 'FROM_INPUT' : 'FROM_OUTPUT';
  }
  const feeMode = inferOnchainFeeMode(chainId, tokenIn, tokenOut);
  if (feeMode === OnchainFeeMode.FROM_OUTPUT) return 'FROM_OUTPUT';
  if (feeMode === OnchainFeeMode.FROM_OUTPUT_CONVERT) return 'FROM_OUTPUT_CONVERT';
  return 'FROM_INPUT';
}

export function resolveOnchainQuoteFeeModePolicy(
  chainId: number,
  tokenIn: string,
  tokenOut: string,
  hasParentChildConfig = false,
): OnchainQuoteFeeModePolicy {
  try {
    return {
      allowed: true,
      feeMode: inferStandardOnchainQuoteFeeMode(chainId, tokenIn, tokenOut),
    };
  } catch (error) {
    const tokenPairNotAllowed = error instanceof Error
      && error.message === 'TOKEN_TO_TOKEN_NOT_ALLOWED';
    if (tokenPairNotAllowed && allowsArbitraryUnifiedTokenPairs(chainId)) {
      return { allowed: true, feeMode: 'FROM_OUTPUT_CONVERT' };
    }
    if (chainId === 56 && isBscUnifiedOneSidedPairAllowed(tokenIn, tokenOut, hasParentChildConfig)) {
      return { allowed: true, feeMode: 'FROM_OUTPUT_CONVERT' };
    }
    if (tokenPairNotAllowed) {
      return { allowed: false, reason: 'TOKEN_TO_TOKEN_NOT_ALLOWED' };
    }
    throw error;
  }
}

export type RouteFiQuoteFeeModePolicy = OnchainQuoteFeeModePolicy;
export const inferRouteFiQuoteFeeMode = inferStandardOnchainQuoteFeeMode;
export const resolveRouteFiQuoteFeeModePolicy = resolveOnchainQuoteFeeModePolicy;
