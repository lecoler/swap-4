const DECIMAL_PATTERN = /^\d+(?:\.\d*)?$/;

export function parseSolanaUnits(value: string, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new Error(`Invalid Solana decimals: ${decimals}`);
  }

  const trimmed = value.trim();
  if (!DECIMAL_PATTERN.test(trimmed)) {
    throw new Error(`Invalid Solana amount: ${value}`);
  }

  const [wholePart, fractionPart = ''] = trimmed.split('.');
  if (fractionPart.length > decimals) {
    throw new Error(`Solana amount exceeds ${decimals} decimals`);
  }

  const whole = BigInt(wholePart || '0') * 10n ** BigInt(decimals);
  const fraction = fractionPart.padEnd(decimals, '0');
  return whole + BigInt(fraction || '0');
}

export function formatSolanaUnits(value: bigint, decimals: number, options: { trimTrailingZeros?: boolean } = {}): string {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new Error(`Invalid Solana decimals: ${decimals}`);
  }

  const sign = value < 0n ? '-' : '';
  const absolute = value < 0n ? -value : value;
  const base = 10n ** BigInt(decimals);
  const whole = absolute / base;
  const fraction = absolute % base;

  if (decimals === 0) return `${sign}${whole.toString()}`;

  const fractionText = fraction.toString().padStart(decimals, '0');
  const renderedFraction = options.trimTrailingZeros === false
    ? fractionText
    : fractionText.replace(/0+$/, '');

  return renderedFraction ? `${sign}${whole.toString()}.${renderedFraction}` : `${sign}${whole.toString()}`;
}
