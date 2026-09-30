import {
  FeeMode as OnchainFeeMode,
  inferOnchainFeeMode,
  isRouteFiOnchainEnabled,
} from '../../../domains/routefi/onchain/fee-mode';
import type { FeeMode, QuoteSide } from '../../../domains/trading/types';
import { isCommonTokenAddress } from '../../../domains/tokens/common-tokens';
import { isBscUnifiedOneSidedPairAllowed } from '../../../domains/unified/chains/bsc/hot-tokens';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import { isAggregatorChain } from '../../../domains/swap-aggregator/chain-support';
import { BSC_UNIFIED_TOKEN_PAIR_ANCHOR_RESTRICTION_ENABLED } from './swap-token-pair-policy';

export type EditedSide = 'pay' | 'receive';
export { isRouteFiOnchainEnabled };

export function isStandardOnchainSwapEnabled(chainId: number): boolean {
  return isAggregatorChain(chainId) || isUnifiedSwapRuntime(chainId) || isRouteFiOnchainEnabled(chainId);
}

export type OnchainQuoteFeeModePolicy =
  | { allowed: true; feeMode: FeeMode }
  | { allowed: false; reason: 'TOKEN_TO_TOKEN_NOT_ALLOWED' };

export function quoteSideFromEditedSide(side: EditedSide): QuoteSide {
  return side === 'pay' ? 'EXACT_INPUT' : 'EXACT_OUTPUT';
}

export function inferStandardOnchainQuoteFeeMode(chainId: number, tokenIn: string, tokenOut: string): FeeMode {
  // Aggregator fees are determined by the quoted plan and executor configuration.
  if (isAggregatorChain(chainId)) return 'FROM_INPUT';
  if (isUnifiedSwapRuntime(chainId)) {
    const inputIsBase = isCommonTokenAddress(chainId, tokenIn);
    const outputIsBase = isCommonTokenAddress(chainId, tokenOut);
    if (!inputIsBase && !outputIsBase) {
      if (chainId === 56 && !BSC_UNIFIED_TOKEN_PAIR_ANCHOR_RESTRICTION_ENABLED) {
        return 'FROM_OUTPUT_CONVERT';
      }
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
