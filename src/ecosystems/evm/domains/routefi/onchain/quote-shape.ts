import type { RouteFiOnchainRawQuote } from './types';

export function isRouteFiOnchainRawQuote(value: unknown): value is RouteFiOnchainRawQuote {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Partial<RouteFiOnchainRawQuote>;
  return Boolean(raw.config?.enabled && raw.params && raw.quote?.route && Array.isArray(raw.quote.route.legs));
}
