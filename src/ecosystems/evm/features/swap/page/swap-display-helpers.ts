import type { PreviewQuote, Token } from '../../../domains/trading/types';
import { isCommonTokenPair } from '../../../domains/tokens/common-tokens';
import { decimalToUnits, limitDecimalPlaces, unitsToDecimal } from '../../../../../shared/amount';
import { BPS_DENOMINATOR, ROUTEFI_DISPLAY_OFFSET_BPS } from './swap-page-constants';

function roundUpDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

export function routeFiDisplayAmount(
  value: string | undefined,
  quoteSource: string | undefined,
  side: 'pay' | 'receive',
  tokenIn?: Token,
  tokenOut?: Token,
): string | undefined {
  if (
    !value
    || (quoteSource !== 'routefi-onchain' && quoteSource !== 'unified-single-plan-v7' && quoteSource !== 'swap-aggregator')
    || isCommonTokenPair(tokenIn, tokenOut)
  ) return value;
  try {
    const raw = BigInt(value);
    if (raw <= 0n) return value;
    // 该偏移只用于界面预估值展示，不能回写到 quote、滑点保护或交易 calldata。
    return side === 'receive'
      ? roundUpDiv(raw * (BPS_DENOMINATOR + ROUTEFI_DISPLAY_OFFSET_BPS), BPS_DENOMINATOR).toString()
      : ((raw * (BPS_DENOMINATOR - ROUTEFI_DISPLAY_OFFSET_BPS)) / BPS_DENOMINATOR).toString();
  } catch {
    return value;
  }
}

export function previewOutput(preview: PreviewQuote | undefined, tokenIn: Token | undefined, tokenOut: Token | undefined): string {
  const value = preview?.expectedAmountOut ?? preview?.requestedAmountOut;
  const displayValue = routeFiDisplayAmount(value, preview?.source, 'receive', tokenIn, tokenOut);
  return displayValue && tokenOut ? limitDecimalPlaces(unitsToDecimal(displayValue, tokenOut.decimals), tokenOut.decimals) : '';
}

export function previewInput(preview: PreviewQuote | undefined, tokenIn: Token | undefined, tokenOut: Token | undefined): string {
  const value = preview?.requiredAmountIn ?? preview?.maxAmountIn;
  const compensatedExactOutput = preview?.source !== 'unified-single-plan-v7'
    && preview?.quoteSide === 'EXACT_OUTPUT'
    && Boolean(preview.requiredAmountIn);
  const displayValue = compensatedExactOutput
    ? value
    : routeFiDisplayAmount(value, preview?.source, 'pay', tokenIn, tokenOut);
  return displayValue && tokenIn ? limitDecimalPlaces(unitsToDecimal(displayValue, tokenIn.decimals), tokenIn.decimals) : '';
}

export function safeDecimalToUnits(value: string, decimals: number): string | undefined {
  if (!value || Number(value) <= 0) return undefined;
  try {
    return decimalToUnits(value, decimals);
  } catch {
    return undefined;
  }
}

export function hasPositiveDisplayAmount(value: string, token: Token | undefined): boolean {
  if (!token) return false;
  const units = safeDecimalToUnits(value, token.decimals);
  return Boolean(units && BigInt(units) > 0n);
}
