import { t } from './i18n';
import {
  limitSignificantFractionDigits,
} from './amount-input';

export {
  limitSignificantFractionDigits,
  MAX_SIGNIFICANT_FRACTION_DIGITS,
} from './amount-input';

export function normalizeDecimalInput(value: string): string {
  const trimmed = value.trim();
  if (trimmed === '') return '';
  if (!/^\d*(?:\.\d*)?$/.test(trimmed)) {
    throw new Error(t('Enter a valid number'));
  }
  if (trimmed === '.') {
    throw new Error(t('Enter a valid number'));
  }
  const [whole = '0', fraction] = trimmed.split('.');
  const safeWhole = whole.replace(/^0+(?=\d)/, '') || '0';
  return fraction === undefined ? safeWhole : `${safeWhole}.${fraction}`;
}

export function decimalToUnits(value: string, decimals: number): string {
  const normalized = normalizeDecimalInput(value);
  if (!normalized) return '0';
  const [whole, fraction = ''] = normalized.split('.');
  if (fraction.length > decimals) {
    throw new Error(t('Up to {{decimals}} decimal places are supported', { decimals }));
  }
  const padded = fraction.padEnd(decimals, '0');
  const result = `${whole}${padded}`.replace(/^0+(?=\d)/, '');
  return result || '0';
}

export function unitsToDecimal(value: string | undefined, decimals: number): string {
  if (!value) return '';
  const digits = value.replace(/^0+(?=\d)/, '') || '0';
  if (decimals === 0) return digits;
  const padded = digits.padStart(decimals + 1, '0');
  const whole = padded.slice(0, -decimals);
  const fraction = padded.slice(-decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

export function limitDecimalPlaces(
  value: string,
  tokenDecimals: number,
  maxPlaces = tokenDecimals,
): string {
  if (!value) return value;
  if (!/^\d*(?:\.\d*)?$/.test(value)) return value;
  const [whole, fraction = ''] = value.split('.');
  const safeWhole = whole.replace(/^0+(?=\d)/, '') || '0';
  if (!value.includes('.')) return safeWhole;
  const places = Math.max(0, Math.min(tokenDecimals, maxPlaces));
  if (places === 0) return safeWhole;
  return `${safeWhole}.${fraction.slice(0, places)}`;
}

export function percentDecimalAmount(
  value: string,
  tokenDecimals: number,
  percent: number,
  maxPlaces = tokenDecimals,
): string {
  const normalized = normalizeDecimalInput(value);
  if (!normalized) return '';
  const percentBps = BigInt(Math.max(0, Math.min(10000, Math.round(percent * 100))));
  const baseUnits = BigInt(decimalToUnits(normalized, tokenDecimals));
  const nextUnits = (baseUnits * percentBps) / 10000n;
  // 快捷比例必须保留普通十进制文本，避免极小余额被 Number 转成科学计数法。
  return limitSignificantFractionDigits(
    limitDecimalPlaces(unitsToDecimal(nextUnits.toString(), tokenDecimals), tokenDecimals, maxPlaces),
  );
}

export function trimDecimal(value: string, places = 6): string {
  if (!value || !value.includes('.')) return value;
  const [whole, fraction = ''] = value.split('.');
  const trimmed = fraction.slice(0, places).replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}` : whole;
}
