import type { HandlerPoolKind } from './handler-types';

export function buildHandlerPoolKindKey(
  poolKinds: Record<string, HandlerPoolKind> | undefined,
): string {
  if (!poolKinds) return 'auto';
  return Object.entries(poolKinds)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([address, kind]) => `${address}:${kind}`)
    .join('|');
}
