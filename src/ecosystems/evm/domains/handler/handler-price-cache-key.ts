import { buildPriceCacheKey } from '../market/price-cache';
import type { Token } from '../routefi/types';
import type { HandlerPoolKind } from './handler-types';

function buildPoolKindKey(poolKinds: Record<string, HandlerPoolKind> | undefined): string {
  if (!poolKinds) return 'auto';
  return Object.entries(poolKinds)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([address, kind]) => `${address}:${kind}`)
    .join('|');
}

export function buildHandlerPriceCacheKey(
  chainId: number,
  tokens: readonly Token[],
  poolKinds: Record<string, HandlerPoolKind> | undefined,
  contextKey: string,
): string {
  return buildPriceCacheKey(
    `handler:${chainId}:${buildPoolKindKey(poolKinds)}:${contextKey}`,
    tokens.map((token) => token.address),
  );
}
