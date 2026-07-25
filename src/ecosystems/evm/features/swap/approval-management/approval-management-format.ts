const COMPACT_SUFFIXES = [
  { digits: 15, suffix: 'Q' },
  { digits: 12, suffix: 'T' },
  { digits: 9, suffix: 'B' },
  { digits: 6, suffix: 'M' },
  { digits: 3, suffix: 'K' },
] as const;

function trimFraction(value: string): string {
  return value.replace(/0+$/, '');
}

export function formatCompactDecimalAmount(value: string): string {
  const [rawInteger = '0', rawFraction = ''] = value.split('.');
  const integer = rawInteger.replace(/^0+(?=\d)/, '');

  if (integer.length > 18) {
    const significant = trimFraction(integer.slice(1, 3));
    return `${integer[0]}${significant ? `.${significant}` : ''}e${integer.length - 1}`;
  }

  for (const tier of COMPACT_SUFFIXES) {
    if (integer.length <= tier.digits) continue;
    const wholeLength = integer.length - tier.digits;
    const whole = integer.slice(0, wholeLength);
    const fractionLength = Math.max(0, 3 - wholeLength);
    const fraction = trimFraction(`${integer.slice(wholeLength)}${rawFraction}`.slice(0, fractionLength));
    return `${whole}${fraction ? `.${fraction}` : ''}${tier.suffix}`;
  }

  const normalizedFraction = trimFraction(rawFraction);
  const normalized = normalizedFraction ? `${integer}.${normalizedFraction}` : integer;
  return normalized.length <= 18 ? normalized : `${normalized.slice(0, 15)}…`;
}
