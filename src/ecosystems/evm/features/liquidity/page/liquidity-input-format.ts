import { trimDecimal } from '../../../../../shared/amount';

export function formatRangePriceInput(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  const text =
    value >= 1
      ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 })
      : value.toPrecision(8);
  return trimDecimal(text.includes('e') ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 12 }) : text, 10);
}

export function parsePositivePriceInput(value: string): number | undefined {
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function formatInvertedPriceInput(value: string): string {
  const parsed = parsePositivePriceInput(value);
  if (!parsed) return '';
  const inverted = 1 / parsed;
  const roundedInteger = Math.round(inverted);
  // 汇率分母切换常见于 600 <-> 0.0016666667 这类价格，接近整数时收敛展示，避免浮点尾差扰动输入框。
  if (roundedInteger > 0 && Math.abs(inverted - roundedInteger) / roundedInteger < 0.0000001) return String(roundedInteger);
  return formatRangePriceInput(inverted);
}

export function parseV3RangePercentInput(value: string): number | undefined {
  const parsed = Number(value.trim());
  // 自定义快捷范围按产品要求限制在 (0, 100]，超出范围不参与推荐区间计算。
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100) return undefined;
  return parsed;
}

export function formatAutoAmountInput(value: number, decimals: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  const maxDigits = Math.min(10, Math.max(0, decimals));
  const text =
    value >= 1
      ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: maxDigits })
      : value.toPrecision(Math.min(10, Math.max(4, maxDigits)));
  return trimDecimal(text.includes('e') ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: maxDigits }) : text, maxDigits);
}
