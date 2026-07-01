import type { Token } from '../routefi/types';
import { unitsToDecimal } from '../../../../shared/amount';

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

function amountUsd(amountUnits: string | undefined, decimals: number, price: number | undefined): number | undefined {
  if (!amountUnits || price === undefined) return undefined;
  const amount = Number(unitsToDecimal(amountUnits, decimals) || 0);
  return amount * price;
}

export function calculateUsdValuation(input: ValuationInput): ValuationResult {
  const inPrice = input.prices[input.tokenIn.address.toLowerCase()];
  const outPrice = input.prices[input.tokenOut.address.toLowerCase()];
  const amountInUsd = amountUsd(input.amountInUnits, input.tokenIn.decimals, inPrice);
  const amountOutUsd = amountUsd(input.amountOutUnits, input.tokenOut.decimals, outPrice);

  if (!amountInUsd || !amountOutUsd) {
    return { amountInUsd, amountOutUsd };
  }

  const estimatedImpactBps = Math.max(0, Math.round(((amountInUsd - amountOutUsd) / amountInUsd) * 10_000));
  return { amountInUsd, amountOutUsd, estimatedImpactBps };
}
