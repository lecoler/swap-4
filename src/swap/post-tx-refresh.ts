import { isCommonToken } from '../tokens/common-tokens';
import { tokenKey } from '../tokens/token-selector-model';
import { buildHandlerPriceReadItem } from '../handler/handler-prices';
import type { HandlerPoolKind } from '../handler/handler-types';
import { executeAggregateReadPlan, type AggregateReadItem } from '../rpc/aggregate-read-plan';
import type { Token } from '../routefi/types';
import { buildTokenBalanceReadItems, collectTokenBalanceReadValues } from '../wallet/balance-read-items';

export interface PostTxAggregateRefreshResult {
  payBalance?: string;
  receiveBalance?: string;
  prices: Record<string, number>;
}

export async function runPostTxAggregateRefresh(input: {
  chainId: number;
  owner: `0x${string}`;
  tokenIn?: Token;
  tokenOut?: Token;
  poolKinds?: Record<string, HandlerPoolKind>;
  execute?: typeof executeAggregateReadPlan;
}): Promise<PostTxAggregateRefreshResult> {
  const tokens = Array.from(
    new Map([input.tokenIn, input.tokenOut].filter((token): token is Token => Boolean(token)).map((token) => [tokenKey(token), token])).values(),
  );
  const items: AggregateReadItem<unknown>[] = [...buildTokenBalanceReadItems({ owner: input.owner, tokens })];
  const priceTokens = tokens.filter((token) => !isCommonToken(token));
  const priceItem = buildHandlerPriceReadItem({
    chainId: input.chainId,
    tokens: priceTokens,
    poolKinds: input.poolKinds ?? {},
    id: 'handler.price',
    allowFailure: true,
  });
  if (priceItem) items.push(priceItem);

  const execute = input.execute ?? executeAggregateReadPlan;
  const result = await execute({
    chainId: input.chainId,
    source: 'post-tx-refresh',
    plan: { items },
  });
  const balances = collectTokenBalanceReadValues(result.values);
  return {
    payBalance: input.tokenIn ? balances[tokenKey(input.tokenIn)]?.formatted : undefined,
    receiveBalance: input.tokenOut ? balances[tokenKey(input.tokenOut)]?.formatted : undefined,
    prices: (result.values['handler.price'] as Record<string, number> | undefined) ?? {},
  };
}
