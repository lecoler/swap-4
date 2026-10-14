import type {
  FeeMode,
  FinalQuoteRequest,
  PreviewQuote,
  PreviewRequest,
  QuoteSide,
  Token,
} from '../../../domains/trading/types';
import { decimalToUnits } from '../../../../../shared/amount';
import { createNonce } from '../core/nonce';

export interface BuildPreviewInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  payAmount: string;
  receiveAmount: string;
  quoteSide: QuoteSide;
  slippageBps: number;
  feeMode: FeeMode;
  feeConfigVersion?: string;
  exactOutTaxBps?: number;
  internalIntentKey?: string;
  user?: `0x${string}`;
  recipient?: `0x${string}`;
}

export function buildPreviewRequest(input: BuildPreviewInput): PreviewRequest {
  const base = {
    chainId: input.chainId,
    tokenIn: input.tokenIn.address,
    tokenOut: input.tokenOut.address,
    quoteSide: input.quoteSide,
    slippageBps: input.slippageBps,
    feeMode: input.feeMode,
    feeConfigVersion: input.feeConfigVersion,
    exactOutTaxBps: input.exactOutTaxBps,
    internalIntentKey: input.internalIntentKey,
    user: input.user,
    recipient: input.recipient,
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
  // final quote 必须绑定 preview 返回的保护值，前端不能重新计算池子或 calldata。
  const next: FinalQuoteRequest = {
    chainId: previewRequest.chainId,
    tokenIn: previewRequest.tokenIn,
    tokenOut: previewRequest.tokenOut,
    quoteSide: previewRequest.quoteSide,
    slippageBps: previewRequest.slippageBps,
    feeMode: previewRequest.feeMode,
    feeConfigVersion: previewRequest.feeConfigVersion ?? '9',
    amountIn: previewRequest.amountIn,
    amountOutMin: preview.amountOutMin,
    internalIntentKey: previewRequest.internalIntentKey,
    user,
    recipient: user,
    deadline: String(Math.floor(Date.now() / 1000) + 10 * 60),
    previewQuoteId: preview.previewQuoteId,
    routeSnapshotKey: preview.routeSnapshotKey,
    nonce: createNonce(),
  };

  if (
    preview.quoteSide === 'EXACT_OUTPUT'
    && preview.requiredAmountIn
  ) {
    next.amountIn = preview.requiredAmountIn;
    next.amountOutMin = preview.requestedAmountOut;
  } else if (preview.quoteSide === 'EXACT_OUTPUT' && preview.maxAmountIn) {
    // 后端文档定义：EXACT_OUTPUT 最终仍按 exact-input 交易，maxAmountIn 做输入，requestedAmountOut 做最小输出保护。
    next.amountIn = preview.maxAmountIn;
    next.amountOutMin = preview.requestedAmountOut;
  }

  return next;
}
