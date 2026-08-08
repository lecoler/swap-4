import { buildPriceCacheKey } from '../market/price-cache';
import type { Token } from '../routefi/types';
import type { HandlerPoolKind } from './handler-types';
import { buildHandlerPoolKindKey } from './handler-pool-kind-key';

export function buildHandlerPriceCacheKey(
  chainId: number,
  tokens: readonly Token[],
  poolKinds: Record<string, HandlerPoolKind> | undefined,
  contextKey: string,
): string {
  return buildPriceCacheKey(
    `handler:${chainId}:${buildHandlerPoolKindKey(poolKinds)}:${contextKey}`,
    tokens.map((token) => token.address),
  );
}
