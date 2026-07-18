import { ZERO_ADDRESS } from '../../../config/chains';
import { buildHandlerDetectPoolTypesReadItem } from '../../../domains/handler/handler-pool-types';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { AggregateReadItem, AggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import type { Token } from '../../../domains/routefi/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { buildTokenBalanceReadItems } from '../../../domains/wallet/balance-read-items';
import { buildMissingTokenMetadataReadItems } from '../../../domains/wallet/token-metadata-reader';

export interface SelectionReadPlanBuildResult {
  plan: AggregateReadPlan;
  defaultPoolKinds: Record<string, HandlerPoolKind>;
  detectTokens: `0x${string}`[];
}

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function uniqueTokens(tokens: readonly Token[]): Token[] {
  return Array.from(new Map(tokens.map((token) => [tokenKey(token), token])).values());
}

function buildSelectionPoolKindInput(input: {
  chainId: number;
  tokens: readonly Token[];
  knownPoolKinds?: Record<string, HandlerPoolKind>;
}): { detectTokens: `0x${string}`[]; defaultPoolKinds: Record<string, HandlerPoolKind> } {
  const defaultPoolKinds: Record<string, HandlerPoolKind> = {};
  const detectTokens: `0x${string}`[] = [];
  const seen = new Set<string>();

  for (const token of uniqueTokens(input.tokens)) {
    const address = normalizeAddress(token.address);
    const knownPoolKind = input.knownPoolKinds?.[address];
    if (knownPoolKind && knownPoolKind !== 'unknown') {
      defaultPoolKinds[address] = knownPoolKind;
      continue;
    }
    if (address === ZERO_ADDRESS || isCommonToken(token)) {
      defaultPoolKinds[address] = 'routefi';
      continue;
    }
    if (seen.has(address)) continue;
    seen.add(address);
    detectTokens.push(address);
  }

  return { detectTokens, defaultPoolKinds };
}

export function buildSelectionReadPlan(input: {
  chainId: number;
  owner?: `0x${string}`;
  tokens: readonly Token[];
  skipHandlerDetect?: boolean;
  knownPoolKinds?: Record<string, HandlerPoolKind>;
  skipBalanceKeys?: ReadonlySet<string>;
}): SelectionReadPlanBuildResult {
  const poolInput = buildSelectionPoolKindInput({
    chainId: input.chainId,
    tokens: input.tokens,
    knownPoolKinds: input.knownPoolKinds,
  });
  const items: AggregateReadItem<unknown>[] = [];
  const detectItem = input.skipHandlerDetect
    ? undefined
    : buildHandlerDetectPoolTypesReadItem({ chainId: input.chainId, tokens: poolInput.detectTokens, allowFailure: true });
  if (detectItem) items.push(detectItem);
  const balanceTokens = input.tokens.filter((token) => !input.skipBalanceKeys?.has(tokenKey(token)));
  items.push(...buildTokenBalanceReadItems({ owner: input.owner, tokens: balanceTokens }));
  items.push(...buildMissingTokenMetadataReadItems({ chainId: input.chainId, tokens: uniqueTokens(input.tokens) }));
  return {
    plan: { items },
    defaultPoolKinds: poolInput.defaultPoolKinds,
    detectTokens: poolInput.detectTokens,
  };
}
