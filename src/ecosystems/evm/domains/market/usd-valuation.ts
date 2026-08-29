import type { Token } from '../routefi/types';
import { unitsToDecimal } from '../../../../shared/amount';

export interface ValuationInput {
  tokenIn: Token;
  tokenOut: Token;
  amountInUnits?: string;
  amountOutUnits?: string;
  impactAmountInUnits?: string;
  impactAmountOutUnits?: string;
  knownTransactionTaxBps?: number;
  calculateImpact?: boolean;
  prices: Record<string, number>;
}

export interface ValuationResult {
  amountInUsd?: number;
  amountOutUsd?: number;
  estimatedValueShortfallUsd?: number;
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

  if (input.calculateImpact === false) {
    return { amountInUsd, amountOutUsd };
  }

  const impactAmountInUsd = amountUsd(
    input.impactAmountInUnits ?? input.amountInUnits,
    input.tokenIn.decimals,
    inPrice,
  );
  const impactAmountOutUsd = amountUsd(
    input.impactAmountOutUnits ?? input.amountOutUnits,
    input.tokenOut.decimals,
    outPrice,
  );
  if (!impactAmountInUsd || !impactAmountOutUsd) {
    return { amountInUsd, amountOutUsd };
  }

  const taxBps = input.knownTransactionTaxBps;
  const comparableAmountOutUsd = taxBps !== undefined
    && Number.isInteger(taxBps)
    && taxBps >= 0
    && taxBps < 10_000
    ? impactAmountOutUsd * 10_000 / (10_000 - taxBps)
    : impactAmountOutUsd;
  const estimatedValueShortfallUsd = Math.max(0, impactAmountInUsd - comparableAmountOutUsd);
  const estimatedImpactBps = Math.round((estimatedValueShortfallUsd / impactAmountInUsd) * 10_000);
  return { amountInUsd, amountOutUsd, estimatedValueShortfallUsd, estimatedImpactBps };
}
