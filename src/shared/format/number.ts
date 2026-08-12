const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];

function trimTrailingZero(value: string): string {
  if (!value.includes('.')) return value;
  return value.replace(/0+$/, '').replace(/\.$/, '');
}

function expandScientificNotation(text: string): string {
  if (!/[eE]/.test(text)) return text;
  const match = text.match(/^([+-]?)(\d+)(?:\.(\d*))?[eE]([+-]?\d+)$/);
  if (!match) return text;
  const [, sign, integer, fraction = '', rawExponent] = match;
  const digits = `${integer}${fraction}`;
  const decimalIndex = integer.length + Number.parseInt(rawExponent, 10);
  if (decimalIndex <= 0) {
    return `${sign}0.${'0'.repeat(-decimalIndex)}${digits}`;
  }
  if (decimalIndex >= digits.length) {
    return `${sign}${digits}${'0'.repeat(decimalIndex - digits.length)}`;
  }
  return `${sign}${digits.slice(0, decimalIndex)}.${digits.slice(decimalIndex)}`;
}

export function formatDisplayNumber(value: string | number | undefined, precision = 6): string | undefined {
  if (value === undefined) return undefined;
  const rawText = String(value);
  const text = rawText.trim();
  if (!text) return text;
  const numeric = Number.parseFloat(text);
  if (Number.isNaN(numeric)) return undefined;
  if (numeric === 0) return '0';
  if (numeric >= 1) return trimTrailingZero(numeric.toFixed(precision));

  const decimalText = expandScientificNotation(text);
  const decimal = decimalText.split('.')[1] ?? '';
  if (decimal.length <= 3) return text;

  const leadingZeroes = decimal.split('').findIndex((char) => char !== '0');
  if (leadingZeroes < 0) return '0';
  if (leadingZeroes <= 3) return trimTrailingZero(numeric.toFixed(precision));

  const subscriptNumber = String(leadingZeroes)
    .split('')
    .map((digit) => SUBSCRIPT_DIGITS[Number.parseInt(digit, 10)])
    .join('');

  // 极小余额用下标零数量压缩，避免一长串 0 把选择代币列表撑宽。
  return `0.0${subscriptNumber}${decimal.substring(leadingZeroes, leadingZeroes + precision)}`;
}

export function formatBalanceAmount(value: string | number | undefined): string | undefined {
  return formatDisplayNumber(value, 6);
}

export function formatUsdAmount(value: number | undefined): string {
  if (value === undefined || Number.isNaN(value) || !Number.isFinite(value)) return '--';
  const formatted = formatDisplayNumber(Math.abs(value), 6);
  if (formatted === undefined) return '--';
  return `$${value < 0 ? '-' : ''}${formatted}`;
}
