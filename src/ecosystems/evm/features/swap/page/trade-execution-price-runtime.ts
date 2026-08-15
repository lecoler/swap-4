import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import { HandlerTokenPriceClient } from '../../../domains/handler/handler-token-price-client';
import {
  calculateTradeExecutionPrice,
  resolveTradeExecutionPricePlan,
  type TradeExecutionPrice,
} from '../../../domains/history/trade-execution-price';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/routefi/types';
import { getCommonTokens } from '../../../domains/tokens/common-tokens';
import { buildKnownHandlerPoolKinds } from './swap-tax-token-helpers';

const priceClient = new HandlerTokenPriceClient();

export async function resolveConfirmedTradeExecutionPrice(input: {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  amountIn: string;
  amountOut: string;
  quoteResult?: QuoteResult;
  selectionPoolKinds?: Record<string, HandlerPoolKind>;
  additionalReferenceTokenAddresses?: readonly string[];
}): Promise<TradeExecutionPrice | undefined> {
  const referenceTokenAddresses = [
    ...getCommonTokens(input.chainId).map((token) => token.address),
    ...(input.additionalReferenceTokenAddresses ?? []),
  ];
  const plan = resolveTradeExecutionPricePlan({
    tokenIn: input.tokenIn,
    tokenOut: input.tokenOut,
    amountIn: input.amountIn,
    amountOut: input.amountOut,
    referenceTokenAddresses,
  });
  if (!plan) return undefined;

  const poolKinds = buildKnownHandlerPoolKinds(
    [input.tokenIn, input.tokenOut],
    input.quoteResult,
    input.selectionPoolKinds,
  );
  const prices = await priceClient.getTokenPrices(
    input.chainId,
    [plan.referenceToken],
    poolKinds,
    { quoteResult: input.quoteResult },
  );
  const referenceTokenPriceUsd = prices[plan.referenceToken.address.toLowerCase()];
  if (referenceTokenPriceUsd === undefined) return undefined;
  return calculateTradeExecutionPrice(plan, referenceTokenPriceUsd);
}
