import { getChain } from '../../../config/chains';
import type { Token } from '../../../domains/routefi/types';
import { inferRouteFiQuoteFeeMode, quoteSideFromEditedSide, type EditedSide } from '../core/quote-mode';
import { buildQuoteCacheKey } from '../quote/quote-cache';
import { buildPreviewRequest } from '../quote/quote-mapping';

export interface SwapSubmitQuoteKeyInput {
  chainId: number;
  editedSide: EditedSide;
  payAmount: string;
  receiveAmount: string;
  slippageBps: number;
  tokenIn?: Token;
  tokenOut?: Token;
}

export function buildExpectedSwapSubmitQuoteKey(input: SwapSubmitQuoteKeyInput): string {
  if (!input.tokenIn || !input.tokenOut) return '';
  try {
    return buildQuoteCacheKey(buildPreviewRequest({
      chainId: input.chainId,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      payAmount: input.payAmount,
      receiveAmount: input.receiveAmount,
      quoteSide: quoteSideFromEditedSide(input.editedSide),
      slippageBps: input.slippageBps,
      feeMode: inferRouteFiQuoteFeeMode(input.chainId, input.tokenIn.address, input.tokenOut.address),
      feeConfigVersion: getChain(input.chainId).feeConfigVersion,
    }));
  } catch {
    return '';
  }
}
