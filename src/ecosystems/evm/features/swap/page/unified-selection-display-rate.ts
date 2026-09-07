import type { QuoteSide } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/trading/types';
import { getUnifiedRate } from '../../../domains/unified/core/rate-cache';
import { BSC_UNIFIED_V7_PROFILE } from '../../../domains/unified/chains/bsc/profile';
import type { QuoteRate } from '../../../domains/quotes/quote-estimate';

export interface UnifiedSelectionDisplayRateInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  quoteSide: QuoteSide;
  activeAmount?: string;
}

export async function loadUnifiedDisplayRateForSelection(
  input: UnifiedSelectionDisplayRateInput,
): Promise<QuoteRate | undefined> {
  if (input.activeAmount !== undefined && (!input.activeAmount || Number(input.activeAmount) <= 0)) {
    return undefined;
  }
  return getUnifiedRate({
    chainId: input.chainId,
    protocolVersion: BSC_UNIFIED_V7_PROFILE.protocolVersion,
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    tokenIn: input.tokenIn.address,
    tokenOut: input.tokenOut.address,
    quoteSide: input.quoteSide === 'exactIn' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
  });
}
