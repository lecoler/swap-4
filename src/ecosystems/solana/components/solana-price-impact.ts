import { formatDisplayNumber } from '../../../shared/format/number';

export function formatSolanaPriceImpactPercent(
  value: string | undefined,
): string | undefined {
  if (!value) return undefined;
  const numeric = Math.abs(Number(value));
  if (!Number.isFinite(numeric)) return undefined;
  const precision = numeric < 0.01 ? 4 : 2;
  const formatted = formatDisplayNumber(numeric, precision);
  return formatted ? `${formatted}%` : undefined;
}
