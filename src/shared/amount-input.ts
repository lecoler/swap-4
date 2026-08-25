/**
 * Normalizes a user-editable Swap amount without admitting ambiguous text.
 * `undefined` means the current edit must be rejected and the controlled input
 * should keep its previous value.
 */
export function sanitizeDecimalInputDraft(
  value: string,
  tokenDecimals: number,
  maxPlaces = 9,
): string | undefined {
  if (!/^\d*(?:\.\d*)?$/.test(value)) return undefined;
  if (!value) return value;

  const [whole, fraction = ''] = value.split('.');
  const safeWhole = whole.replace(/^0+(?=\d)/, '') || '0';
  if (!value.includes('.')) return safeWhole;

  const places = Math.max(0, Math.min(tokenDecimals, maxPlaces));
  if (places === 0) return safeWhole;
  return `${safeWhole}.${fraction.slice(0, places)}`;
}
