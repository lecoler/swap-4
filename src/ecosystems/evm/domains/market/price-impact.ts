export const HIGH_PRICE_IMPACT_BPS = 1000;

export function formatPriceImpactBps(bps: number | undefined): string {
  if (bps === undefined) return '';
  const value = -(bps / 100);
  const absValue = Math.abs(value);
  const text = Number.isInteger(absValue) ? absValue.toFixed(0) : absValue.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  if (value === 0) return '0%';
  return `${value > 0 ? '+' : '-'}${text}%`;
}

export function isHighPriceImpact(bps: number | undefined): boolean {
  return bps !== undefined && bps >= HIGH_PRICE_IMPACT_BPS;
}

export function getPriceImpactLevel(bps: number | undefined): 'low' | 'medium' | 'high' | undefined {
  if (bps === undefined) return undefined;
  if (isHighPriceImpact(bps)) return 'high';
  if (bps >= 100) return 'medium';
  return 'low';
}
