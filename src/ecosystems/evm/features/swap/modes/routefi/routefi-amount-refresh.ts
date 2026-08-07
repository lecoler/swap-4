import { buildRouteFiQuoteReadItem } from '../../../../domains/quotes/routefi-onchain-quote-source';
import type { QuoteRequestContext, QuoteSide } from '../../../../domains/quotes/quote-source';
import type { AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { FeeMode, Token } from '../../../../domains/routefi/types';
import type { RouteFiOnchainRoute } from '../../../../domains/routefi/onchain/types';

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
  exactOutTaxBps?: number;
  account?: `0x${string}`;
  route?: RouteFiOnchainRoute;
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
    exactOutTaxBps: input.exactOutTaxBps,
    account: input.account,
  };
}

export function buildRouteFiAmountRefreshPlan(input: RouteFiAmountRefreshInput): AggregateReadPlan {
  return {
    items: [buildRouteFiQuoteReadItem({
      context: buildContext(input),
      route: input.route,
      id: 'routefi.quote',
      allowFailure: false,
    })],
  };
}
