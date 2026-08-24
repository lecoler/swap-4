import type { GoPlusSecurityPayload } from './goplus';

export function resolveGoPlusTaxFractionBps(value: string | undefined): number | undefined {
  if (value === undefined || !value.trim()) return undefined;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 1) return undefined;
  return Math.round(numeric * 10_000);
}

export function resolveGoPlusPayloadTaxBps(
  payload: GoPlusSecurityPayload | null | undefined,
  direction: 'buy' | 'sell',
): number | undefined {
  const value = direction === 'buy' ? payload?.buy_tax : payload?.sell_tax;
  return resolveGoPlusTaxFractionBps(value);
}
