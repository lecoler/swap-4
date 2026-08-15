import type { Token } from '../routefi/types';

export type TradeExecutionPriceSide = 'buy' | 'sell';

export interface TradeExecutionPrice {
  tokenSymbol: string;
  side: TradeExecutionPriceSide;
  priceUsd: number;
}

export interface TradeExecutionPricePlan {
  displayToken: Token;
  displayAmount: string;
  referenceToken: Token;
  referenceAmount: string;
  side: TradeExecutionPriceSide;
}

function isReferenceToken(token: Token, referenceTokenAddresses: ReadonlySet<string>): boolean {
  return referenceTokenAddresses.has(token.address.toLowerCase());
}

function positiveDecimal(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function resolveTradeExecutionPricePlan(input: {
  tokenIn: Token;
  tokenOut: Token;
  amountIn: string;
  amountOut: string;
  referenceTokenAddresses: readonly string[];
}): TradeExecutionPricePlan | undefined {
  const referenceTokenAddresses = new Set(
    input.referenceTokenAddresses.map((address) => address.toLowerCase()),
  );
  const inputIsReference = isReferenceToken(input.tokenIn, referenceTokenAddresses);
  const outputIsReference = isReferenceToken(input.tokenOut, referenceTokenAddresses);

  if (inputIsReference) {
    return {
      displayToken: input.tokenOut,
      displayAmount: input.amountOut,
      referenceToken: input.tokenIn,
      referenceAmount: input.amountIn,
      side: 'buy',
    };
  }
  if (outputIsReference) {
    return {
      displayToken: input.tokenIn,
      displayAmount: input.amountIn,
      referenceToken: input.tokenOut,
      referenceAmount: input.amountOut,
      side: 'sell',
    };
  }
  return undefined;
}

export function calculateTradeExecutionPrice(
  plan: TradeExecutionPricePlan,
  referenceTokenPriceUsd: number,
): TradeExecutionPrice | undefined {
  const displayAmount = positiveDecimal(plan.displayAmount);
  const referenceAmount = positiveDecimal(plan.referenceAmount);
  if (
    displayAmount === undefined
    || referenceAmount === undefined
    || !Number.isFinite(referenceTokenPriceUsd)
    || referenceTokenPriceUsd <= 0
  ) return undefined;

  const priceUsd = (referenceAmount * referenceTokenPriceUsd) / displayAmount;
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) return undefined;
  return {
    tokenSymbol: plan.displayToken.symbol,
    side: plan.side,
    priceUsd,
  };
}
