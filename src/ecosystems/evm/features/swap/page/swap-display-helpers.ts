import type { PreviewQuote, Token } from '../../../domains/trading/types';
import { decimalToUnits, limitDecimalPlaces, unitsToDecimal } from '../../../../../shared/amount';
import { previewDisplayAmount } from '../modes/amount-display';

export { modeDisplayAmount as routeFiDisplayAmount } from '../modes/amount-display';

export function previewOutput(preview: PreviewQuote | undefined, tokenIn: Token | undefined, tokenOut: Token | undefined): string {
  const displayValue = previewDisplayAmount(preview, 'receive', tokenIn, tokenOut);
  return displayValue && tokenOut ? limitDecimalPlaces(unitsToDecimal(displayValue, tokenOut.decimals), tokenOut.decimals) : '';
}

export function previewInput(preview: PreviewQuote | undefined, tokenIn: Token | undefined, tokenOut: Token | undefined): string {
  const displayValue = previewDisplayAmount(preview, 'pay', tokenIn, tokenOut);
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
