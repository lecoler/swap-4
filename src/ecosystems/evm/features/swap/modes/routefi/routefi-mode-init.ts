import { isHandlerTaxExcludedToken } from '../../../../domains/handler/handler-tax-rules';
import { buildRouteFiQuoteReadItem } from '../../../../domains/quotes/routefi-onchain-quote-source';
import type { QuoteRequestContext } from '../../../../domains/quotes/quote-source';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { FeeMode, Token } from '../../../../domains/trading/types';
import { isCommonToken } from '../../../../domains/tokens/common-tokens';

export interface RouteFiModeInitInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  seedAmount: string;
  slippageBps: number;
  feeMode: FeeMode;
  feeConfigVersion?: string;
  account?: `0x${string}`;
}

export function buildRouteFiSeedContext(input: RouteFiModeInitInput): QuoteRequestContext {
  return {
    chainId: input.chainId,
    inputToken: input.tokenIn,
    outputToken: input.tokenOut,
    payAmount: input.seedAmount,
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: input.slippageBps,
    feeMode: input.feeMode,
    feeConfigVersion: input.feeConfigVersion,
    account: input.account,
  };
}

export function uniqueRouteFiTaxTargets(tokens: readonly Token[]): Token[] {
  return Array.from(
    new Map(
      tokens
        .filter((token) => !isCommonToken(token) && !isHandlerTaxExcludedToken(token))
        .map((token) => [token.address.toLowerCase(), token]),
    ).values(),
  );
}

export function buildRouteFiModeInitPlan(input: RouteFiModeInitInput): AggregateReadPlan {
  const items: AggregateReadItem<unknown>[] = [
    buildRouteFiQuoteReadItem({
      context: buildRouteFiSeedContext(input),
      id: 'routefi.seedQuote',
      allowFailure: true,
    }),
  ];
  return { items };
}
