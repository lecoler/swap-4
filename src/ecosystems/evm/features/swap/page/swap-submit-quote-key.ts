import { getChain } from '../../../config/chains';
import type { Token } from '../../../domains/routefi/types';
import {
  quoteSideFromEditedSide,
  resolveOnchainQuoteFeeModePolicy,
  type EditedSide,
} from '../core/quote-mode';
import { buildQuoteCacheKey } from '../quote/quote-cache';
import { buildPreviewRequest } from '../quote/quote-mapping';
import { AUTO_SLIPPAGE_EXTRA_BPS } from '../../../domains/quotes/slippage-policy';

export interface SwapSubmitQuoteKeyInput {
  chainId: number;
  editedSide: EditedSide;
  payAmount: string;
  receiveAmount: string;
  slippageBps: number;
  quoteSlippageBps?: number;
  autoSlippageActive?: boolean;
  exactOutTaxBps?: number;
  internalIntentKey?: string;
  tokenIn?: Token;
  tokenOut?: Token;
}

export function buildExpectedSwapSubmitQuoteKey(input: SwapSubmitQuoteKeyInput): string {
  if (!input.tokenIn || !input.tokenOut) return '';
  try {
    const feeModePolicy = resolveOnchainQuoteFeeModePolicy(
      input.chainId,
      input.tokenIn.address,
      input.tokenOut.address,
      Boolean(input.tokenIn.v2Routing || input.tokenOut.v2Routing),
    );
    if (!feeModePolicy.allowed) return '';
    return buildQuoteCacheKey(buildPreviewRequest({
      chainId: input.chainId,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      payAmount: input.payAmount,
      receiveAmount: input.receiveAmount,
      quoteSide: quoteSideFromEditedSide(input.editedSide),
      slippageBps: input.exactOutTaxBps !== undefined && input.autoSlippageActive
        ? AUTO_SLIPPAGE_EXTRA_BPS
        : input.quoteSlippageBps ?? input.slippageBps,
      feeMode: feeModePolicy.feeMode,
      feeConfigVersion: getChain(input.chainId).feeConfigVersion,
      exactOutTaxBps: input.exactOutTaxBps,
      internalIntentKey: input.internalIntentKey,
    }));
  } catch {
    return '';
  }
}
