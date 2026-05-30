import type { Token } from '../routefi/types';
import { unitsToDecimal } from '../swap/amount';

export interface ValuationInput {
  tokenIn: Token;
  tokenOut: Token;
  amountInUnits?: string;
  amountOutUnits?: string;
  prices: Record<string, number>;
}

export interface ValuationResult {
  amountInUsd?: number;
  amountOutUsd?: number;
  estimatedImpactBps?: number;
}

export function calculateUsdValuation(input: ValuationInput): ValuationResult {
  const inPrice = input.prices[input.tokenIn.address.toLowerCase()];
  const outPrice = input.prices[input.tokenOut.address.toLowerCase()];
  const amountIn = Number(unitsToDecimal(input.amountInUnits, input.tokenIn.decimals) || 0);
  const amountOut = Number(unitsToDecimal(input.amountOutUnits, input.tokenOut.decimals) || 0);
  const amountInUsd = inPrice ? amountIn * inPrice : undefined;
  const amountOutUsd = outPrice ? amountOut * outPrice : undefined;

  if (!amountInUsd || !amountOutUsd) {
    return { amountInUsd, amountOutUsd };
  }

  const estimatedImpactBps = Math.max(0, Math.round(((amountInUsd - amountOutUsd) / amountInUsd) * 10_000));
  return { amountInUsd, amountOutUsd, estimatedImpactBps };
}
