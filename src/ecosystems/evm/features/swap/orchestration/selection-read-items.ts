import type { AggregateReadItem, AggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import type { Token } from '../../../domains/trading/types';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { buildTokenBalanceReadItems } from '../../../domains/wallet/balance-read-items';
import { buildMissingTokenMetadataReadItems } from '../../../domains/wallet/token-metadata-reader';

export interface SelectionReadPlanBuildResult {
  plan: AggregateReadPlan;
}

function uniqueTokens(tokens: readonly Token[]): Token[] {
  return Array.from(new Map(tokens.map((token) => [tokenKey(token), token])).values());
}

export function buildSelectionReadPlan(input: {
  chainId: number;
  owner?: `0x${string}`;
  tokens: readonly Token[];
  chainItems?: readonly AggregateReadItem<unknown>[];
  skipBalanceKeys?: ReadonlySet<string>;
}): SelectionReadPlanBuildResult {
  const items: AggregateReadItem<unknown>[] = [...(input.chainItems ?? [])];
  const balanceTokens = input.tokens.filter((token) => !input.skipBalanceKeys?.has(tokenKey(token)));
  items.push(...buildTokenBalanceReadItems({ owner: input.owner, tokens: balanceTokens }));
  items.push(...buildMissingTokenMetadataReadItems({ chainId: input.chainId, tokens: uniqueTokens(input.tokens) }));
  return {
    plan: { items },
  };
}
