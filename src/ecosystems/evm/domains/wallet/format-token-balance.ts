import { formatBalanceAmount } from '../../../../shared/format/number';

const LARGE_BALANCE_INTEGER_DIGITS = 16;
const BALANCE_DISPLAY_DECIMALS = 6;

export function formatEvmTokenBalance(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const match = /^(\d+)(?:\.(\d*))?$/.exec(value.trim());
  if (!match) return formatBalanceAmount(value);

  const [, rawInteger, fraction = ''] = match;
  const integer = rawInteger.replace(/^0+(?=\d)/, '');
  if (integer.length < LARGE_BALANCE_INTEGER_DIGITS) return formatBalanceAmount(value);

  const retainedFraction = fraction
    .slice(0, BALANCE_DISPLAY_DECIMALS)
    .padEnd(BALANCE_DISPLAY_DECIMALS, '0');
  const shouldRoundUp = (fraction[BALANCE_DISPLAY_DECIMALS] ?? '0') >= '5';
  const scaled = BigInt(`${integer}${retainedFraction}`) + (shouldRoundUp ? 1n : 0n);
  const fixedDigits = scaled.toString().padStart(BALANCE_DISPLAY_DECIMALS + 1, '0');
  const roundedInteger = fixedDigits.slice(0, -BALANCE_DISPLAY_DECIMALS);
  const roundedFraction = fixedDigits.slice(-BALANCE_DISPLAY_DECIMALS).replace(/0+$/, '');
  return `${roundedInteger}${roundedFraction ? `.${roundedFraction}` : ''}`;
}
