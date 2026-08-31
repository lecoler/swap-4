const BALANCE_DISPLAY_DECIMALS = 6;
const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];

interface EvmTokenAmountFormatOptions {
  rounding?: 'half-up' | 'truncate';
}

function formatSubscript(value: number): string {
  return value
    .toString()
    .split('')
    .map((digit) => SUBSCRIPT_DIGITS[Number.parseInt(digit, 10)])
    .join('');
}

function formatFixedDecimal(integer: string, fraction: string, rounding: EvmTokenAmountFormatOptions['rounding']): string {
  const retainedFraction = fraction
    .slice(0, BALANCE_DISPLAY_DECIMALS)
    .padEnd(BALANCE_DISPLAY_DECIMALS, '0');
  const shouldRoundUp = rounding !== 'truncate' && (fraction[BALANCE_DISPLAY_DECIMALS] ?? '0') >= '5';
  const scaled = BigInt(`${integer}${retainedFraction}`) + (shouldRoundUp ? 1n : 0n);
  const fixedDigits = scaled.toString().padStart(BALANCE_DISPLAY_DECIMALS + 1, '0');
  const roundedInteger = fixedDigits.slice(0, -BALANCE_DISPLAY_DECIMALS);
  const roundedFraction = fixedDigits.slice(-BALANCE_DISPLAY_DECIMALS).replace(/0+$/, '');
  return `${roundedInteger}${roundedFraction ? `.${roundedFraction}` : ''}`;
}

export function formatEvmTokenBalance(
  value: string | undefined,
  options: EvmTokenAmountFormatOptions = {},
): string | undefined {
  if (value === undefined) return undefined;
  const text = value.trim();
  if (!text) return text;
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text);
  if (!match) return undefined;

  const [, rawInteger, fraction = ''] = match;
  const integer = rawInteger.replace(/^0+(?=\d)/, '');
  if (integer !== '0') return formatFixedDecimal(integer, fraction, options.rounding);

  const leadingZeroes = fraction.search(/[1-9]/);
  if (leadingZeroes < 0) return '0';
  if (leadingZeroes <= 3) return formatFixedDecimal(integer, fraction, options.rounding);

  // 极小余额保留首个有效数字的位置和六位有效数字，避免 0–255 decimals 被 Number 截断或转成科学计数法。
  return `0.0${formatSubscript(leadingZeroes)}${fraction.slice(leadingZeroes, leadingZeroes + BALANCE_DISPLAY_DECIMALS)}`;
}
