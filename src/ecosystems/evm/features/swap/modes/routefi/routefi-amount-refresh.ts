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

export function buildRouteFiAmountRefreshPlan(input: RouteFiAmountRefreshInput): AggregateReadPlan {
  const items: AggregateReadItem<unknown>[] = [];
  // Handler 的 RouteFi 价格读取会在同一笔 aggregate3 内调用 QuoteEngine。
  // 先执行正式 quote，避免后续再次调用 QuoteEngine 时出现空 revert data。
  items.push(buildRouteFiQuoteReadItem({
    context: buildContext(input),
    id: 'routefi.quote',
    allowFailure: false,
  }));
  const priceItem = buildHandlerPriceReadItem({
    chainId: input.chainId,
    tokens: [input.tokenIn, input.tokenOut],
    poolKinds: input.poolKinds,
    id: 'handler.price',
    allowFailure: true,
  });
  if (priceItem) items.push(priceItem);
  return { items };
}
