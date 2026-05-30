import type {
  FeeMode,
  FinalQuoteRequest,
  PreviewQuote,
  PreviewRequest,
  QuoteSide,
  Token,
} from '../routefi/types';
import { decimalToUnits } from './amount';

export interface BuildPreviewInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  payAmount: string;
  receiveAmount: string;
  quoteSide: QuoteSide;
  slippageBps: number;
  feeMode: FeeMode;
  user?: `0x${string}`;
}

export function buildPreviewRequest(input: BuildPreviewInput): PreviewRequest {
  const base = {
    chainId: input.chainId,
    tokenIn: input.tokenIn.address,
    tokenOut: input.tokenOut.address,
    quoteSide: input.quoteSide,
    slippageBps: input.slippageBps,
    feeMode: input.feeMode,
    user: input.user,
  };

  if (input.quoteSide === 'EXACT_INPUT') {
    return {
      ...base,
      amountIn: decimalToUnits(input.payAmount, input.tokenIn.decimals),
    };
  }

  return {
    ...base,
    amountOut: decimalToUnits(input.receiveAmount, input.tokenOut.decimals),
  };
}

export function buildFinalQuoteRequest(
  previewRequest: PreviewRequest,
  preview: PreviewQuote,
  user: `0x${string}`,
): FinalQuoteRequest {
  const next: FinalQuoteRequest = {
    chainId: previewRequest.chainId,
    tokenIn: previewRequest.tokenIn,
    tokenOut: previewRequest.tokenOut,
    quoteSide: previewRequest.quoteSide,
    slippageBps: previewRequest.slippageBps,
    feeMode: previewRequest.feeMode,
    amountIn: previewRequest.amountIn,
    amountOutMin: preview.amountOutMin,
    user,
    recipient: user,
    previewQuoteId: preview.previewQuoteId,
    routeSnapshotKey: preview.routeSnapshotKey,
  };

  if (preview.quoteSide === 'EXACT_OUTPUT' && preview.maxAmountIn) {
    next.amountIn = preview.maxAmountIn;
    next.amountOutMin = preview.requestedAmountOut;
  }

  return next;
}
