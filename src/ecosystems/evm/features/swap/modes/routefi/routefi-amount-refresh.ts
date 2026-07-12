import { buildHandlerPriceReadItem } from '../../../../domains/handler/handler-prices';
import type { HandlerPoolKind } from '../../../../domains/handler/handler-types';
import { buildRouteFiQuoteReadItem } from '../../../../domains/quotes/routefi-onchain-quote-source';
import type { QuoteRequestContext, QuoteSide } from '../../../../domains/quotes/quote-source';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { FeeMode, Token } from '../../../../domains/routefi/types';

export interface RouteFiAmountRefreshInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  payAmount: string;
  receiveAmount: string;
  quoteSide: QuoteSide;
  slippageBps: number;
  feeMode: FeeMode;
  feeConfigVersion?: string;
  account?: `0x${string}`;
  poolKinds: Record<string, HandlerPoolKind>;
}

function buildContext(input: RouteFiAmountRefreshInput): QuoteRequestContext {
  return {
    chainId: input.chainId,
    inputToken: input.tokenIn,
    outputToken: input.tokenOut,
    payAmount: input.payAmount,
    receiveAmount: input.receiveAmount,
    quoteSide: input.quoteSide,
    slippageBps: input.slippageBps,
    feeMode: input.feeMode,
    feeConfigVersion: input.feeConfigVersion,
    account: input.account,
  };
}

export function buildRouteFiAmountRefreshPlans(input: RouteFiAmountRefreshInput): {
  quote: AggregateReadPlan;
  price: AggregateReadPlan;
} {
  const quote: AggregateReadPlan = {
    items: [buildRouteFiQuoteReadItem({
      context: buildContext(input),
      id: 'routefi.quote',
      allowFailure: false,
    })],
  };
  const priceItems: AggregateReadItem<unknown>[] = [];
  const priceItem = buildHandlerPriceReadItem({
    chainId: input.chainId,
    tokens: [input.tokenIn, input.tokenOut],
    poolKinds: input.poolKinds,
    id: 'handler.price',
    allowFailure: true,
  });
  if (priceItem) priceItems.push(priceItem);
  return { quote, price: { items: priceItems } };
}
