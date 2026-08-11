import { routeFiVenueKey } from './protocol-label';
import type {
  QuoteParams,
  RouteFiExactOutputCompatibility,
  RouteFiOnchainQuoteResult,
  RouteFiOnchainRoute,
} from './types';
import { bufferEvmGasLimit } from '../../wallet/gas-limit-policy';
import { grossUpRouteFiExactOutput } from './exact-output-compat';
import { computeExactInputAmountOutMin } from '../../quotes/exact-input-min-receive';

const BPS_DENOMINATOR = 10_000n;
const FST_SWAP_VENUE_KEY = routeFiVenueKey('FST_SWAP').toLowerCase();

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

export function bufferRouteFiGasLimit(estimatedGas: bigint): bigint {
  return bufferEvmGasLimit(estimatedGas);
}

export function resolveRouteFiSubmissionBounds(input: {
  params: QuoteParams;
  quote: RouteFiOnchainQuoteResult;
  baseSlippageBps?: number;
  exactOutputCompatibility?: RouteFiExactOutputCompatibility;
}): { amountOutMin: bigint; maxAmountIn: bigint; requiredInput: bigint } {
  if (input.exactOutputCompatibility) {
    const expectedGrossAmountOut = grossUpRouteFiExactOutput(
      input.exactOutputCompatibility.requestedAmountOut,
      input.exactOutputCompatibility.taxBps,
    );
    if (
      input.exactOutputCompatibility.mode !== 'tax-compensated-exact-input'
      || isExactOutput(input.params)
      || input.params.amountIn <= 0n
      || input.params.amountOut !== 0n
      || input.params.amountIn !== input.quote.maxAmountIn
      || input.exactOutputCompatibility.requestedAmountOut <= 0n
      || input.exactOutputCompatibility.grossAmountOut !== expectedGrossAmountOut
      || input.quote.amountOut < input.exactOutputCompatibility.grossAmountOut
      || !Number.isSafeInteger(input.exactOutputCompatibility.marketSlippageBps)
      || input.exactOutputCompatibility.marketSlippageBps < 0
      || input.exactOutputCompatibility.marketSlippageBps >= Number(BPS_DENOMINATOR)
    ) {
      throw new Error('ROUTEFI_EXACT_OUTPUT_COMPATIBILITY_INVALID');
    }
    return {
      amountOutMin: input.exactOutputCompatibility.requestedAmountOut,
      maxAmountIn: input.params.amountIn,
      requiredInput: input.params.amountIn,
    };
  }

  if (isExactOutput(input.params)) {
    return {
      amountOutMin: input.quote.amountOutMin,
      maxAmountIn: input.quote.maxAmountIn,
      requiredInput: input.quote.maxAmountIn,
    };
  }

  if (input.baseSlippageBps === undefined) throw new Error('ROUTEFI_SUBMIT_SLIPPAGE_REQUIRED');
  const amountOutMin = computeExactInputAmountOutMin(
    input.quote.amountOut,
    resolveRouteFiSubmitSlippageBps(input.quote.route, input.baseSlippageBps),
  );
  return {
    amountOutMin,
    maxAmountIn: input.quote.maxAmountIn,
    requiredInput: input.params.amountIn,
  };
}
