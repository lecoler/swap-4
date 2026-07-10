import { routeFiVenueKey } from './protocol-label';
import type { QuoteParams, RouteFiOnchainQuoteResult, RouteFiOnchainRoute } from './types';

const BPS_DENOMINATOR = 10_000n;
const FST_SWAP_VENUE_KEY = routeFiVenueKey('FST_SWAP').toLowerCase();

export const ROUTEFI_GAS_BUFFER_NUMERATOR = 120n;
export const ROUTEFI_GAS_BUFFER_DENOMINATOR = 100n;
export const FST_SWAP_SUBMIT_EXTRA_SLIPPAGE_BPS = 1_000;

function isExactOutput(params: QuoteParams): boolean {
  return params.amountIn === 0n && params.amountOut > 0n;
}

export function routeHasFstSwapVenue(route: RouteFiOnchainRoute): boolean {
  return route.legs.some((leg) => leg.venueKey.toLowerCase() === FST_SWAP_VENUE_KEY);
}

export function resolveRouteFiSubmitSlippageBps(route: RouteFiOnchainRoute, userSlippageBps: number): number {
  const resolved = userSlippageBps + (routeHasFstSwapVenue(route) ? FST_SWAP_SUBMIT_EXTRA_SLIPPAGE_BPS : 0);
  if (!Number.isSafeInteger(resolved) || resolved < 0 || resolved >= Number(BPS_DENOMINATOR)) {
    throw new Error('ROUTEFI_SUBMIT_SLIPPAGE_TOO_HIGH');
  }
  return resolved;
}

export function computeRouteFiMinOut(amountOut: bigint, slippageBps: number): bigint {
  return (amountOut * (BPS_DENOMINATOR - BigInt(slippageBps))) / BPS_DENOMINATOR;
}

export function bufferRouteFiGasLimit(estimatedGas: bigint): bigint {
  return (
    estimatedGas * ROUTEFI_GAS_BUFFER_NUMERATOR + ROUTEFI_GAS_BUFFER_DENOMINATOR - 1n
  ) / ROUTEFI_GAS_BUFFER_DENOMINATOR;
}

export function resolveRouteFiSubmissionBounds(input: {
  params: QuoteParams;
  quote: RouteFiOnchainQuoteResult;
  baseSlippageBps?: number;
}): { amountOutMin: bigint; maxAmountIn: bigint; requiredInput: bigint } {
  if (isExactOutput(input.params)) {
    return {
      amountOutMin: input.quote.amountOutMin,
      maxAmountIn: input.quote.maxAmountIn,
      requiredInput: input.quote.maxAmountIn,
    };
  }

  const fstRoute = routeHasFstSwapVenue(input.quote.route);
  if (fstRoute && input.baseSlippageBps === undefined) throw new Error('ROUTEFI_SUBMIT_SLIPPAGE_REQUIRED');
  const amountOutMin = fstRoute
    ? computeRouteFiMinOut(
        input.quote.amountOut,
        resolveRouteFiSubmitSlippageBps(input.quote.route, input.baseSlippageBps as number),
      )
    : input.quote.amountOutMin;
  return {
    amountOutMin,
    maxAmountIn: input.quote.maxAmountIn,
    requiredInput: input.params.amountIn,
  };
}
