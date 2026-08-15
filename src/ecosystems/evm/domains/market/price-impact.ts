export const HIGH_PRICE_IMPACT_BPS = 1000;
export const SEVERE_PRICE_IMPACT_BPS = 5000;

export type PriceImpactRiskCardTone = 'warning' | 'danger';

function formatPercentMagnitude(value: number): string {
  const absValue = Math.abs(value);
  const text = Number.isInteger(absValue)
    ? absValue.toFixed(0)
    : absValue.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${text}%`;
}

export function formatPriceImpactBps(bps: number | undefined): string {
  if (bps === undefined || !Number.isFinite(bps)) return '';
  const value = -(bps / 100);
  if (value === 0) return '0%';
  return `${value > 0 ? '+' : '-'}${formatPercentMagnitude(value)}`;
}

export function formatPriceImpactMagnitudeBps(bps: number | undefined): string {
  if (bps === undefined || !Number.isFinite(bps)) return '';
  return formatPercentMagnitude(bps / 100);
}

export function isHighPriceImpact(bps: number | undefined): boolean {
  return bps !== undefined && Number.isFinite(bps) && bps >= HIGH_PRICE_IMPACT_BPS;
}

export function isSeverePriceImpact(bps: number | undefined): boolean {
  return bps !== undefined && Number.isFinite(bps) && bps >= SEVERE_PRICE_IMPACT_BPS;
}

export function getPriceImpactRiskCardTone(
  bps: number | undefined,
): PriceImpactRiskCardTone | undefined {
  if (bps === undefined || !Number.isFinite(bps) || bps <= HIGH_PRICE_IMPACT_BPS) return undefined;
  return bps > SEVERE_PRICE_IMPACT_BPS ? 'danger' : 'warning';
}

export function getPriceImpactLevel(bps: number | undefined): 'low' | 'medium' | 'high' | undefined {
  if (bps === undefined || !Number.isFinite(bps)) return undefined;
  if (isHighPriceImpact(bps)) return 'high';
  if (bps >= 100) return 'medium';
  return 'low';
}
