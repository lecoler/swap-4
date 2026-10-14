import type { PreviewQuote, PreviewRequest } from '../trading/types';
import type { QuoteResult } from './quote-source';

export interface QuoteRate {
  chainId: number;
  tokenIn: string;
  tokenOut: string;
  quoteSide: PreviewRequest['quoteSide'];
  amountInUnits: string;
  amountOutUnits: string;
  updatedAt: number;
  source: 'seed' | 'confirmed';
  quoteSource?: string;
  /** Display-only pool context from the selection quote; never used for submission. */
  priceQuote?: QuoteResult;
}

function positive(value: string | undefined): value is string {
  return Boolean(value && BigInt(value) > 0n);
}

function roundUpDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

export function buildQuoteRate(
  request: PreviewRequest,
  preview: PreviewQuote,
  source: QuoteRate['source'],
  now = Date.now(),
): QuoteRate | undefined {
  const amountInUnits =
    request.amountIn ?? preview.requiredAmountIn ?? preview.maxAmountIn;
  const amountOutUnits =
    preview.expectedAmountOut ?? preview.requestedAmountOut ?? request.amountOut;

  if (!positive(amountInUnits) || !positive(amountOutUnits)) return undefined;

  return {
    chainId: request.chainId,
    tokenIn: request.tokenIn.toLowerCase(),
    tokenOut: request.tokenOut.toLowerCase(),
    quoteSide: request.quoteSide,
    amountInUnits,
    amountOutUnits,
    updatedAt: now,
    source,
    quoteSource: preview.source,
  };
}

export function isQuoteRateUsable(
  rate: QuoteRate | undefined,
  input: Pick<PreviewRequest, 'chainId' | 'tokenIn' | 'tokenOut' | 'quoteSide'>,
): rate is QuoteRate {
  if (!rate) return false;
  return (
    rate.chainId === input.chainId &&
    rate.quoteSide === input.quoteSide &&
    rate.tokenIn === input.tokenIn.toLowerCase() &&
    rate.tokenOut === input.tokenOut.toLowerCase()
  );
}

export function estimateAmountOut(amountInUnits: string, rate: QuoteRate): string | undefined {
  if (!positive(amountInUnits)) return undefined;
  // 本地估算只用于 UI 预览，不能作为 amountOutMin、calldata 或最终交易依据。
  return ((BigInt(amountInUnits) * BigInt(rate.amountOutUnits)) / BigInt(rate.amountInUnits)).toString();
}

export function estimateAmountIn(amountOutUnits: string, rate: QuoteRate): string | undefined {
  if (!positive(amountOutUnits)) return undefined;
  // EXACT_OUTPUT 估算向上取整，避免展示的支付值低于按最近确认比例推算的值。
  return roundUpDiv(BigInt(amountOutUnits) * BigInt(rate.amountInUnits), BigInt(rate.amountOutUnits)).toString();
}
