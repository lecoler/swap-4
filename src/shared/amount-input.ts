export const MAX_SIGNIFICANT_FRACTION_DIGITS = 9;

/**
 * Truncates a generated amount to the same significant-fraction limit used by
 * manual amount inputs. Leading zeroes before the first non-zero digit do not
 * count towards the limit, so a positive tiny amount never becomes zero.
 */
export function limitSignificantFractionDigits(value: string): string {
  const decimalIndex = value.indexOf('.');
  if (decimalIndex < 0) return value;
  const firstSignificantIndex = value.slice(decimalIndex + 1).search(/[1-9]/);
  if (firstSignificantIndex < 0) return value.slice(0, decimalIndex);
  return value
    .slice(0, decimalIndex + firstSignificantIndex + MAX_SIGNIFICANT_FRACTION_DIGITS + 1)
    .replace(/0+$/, '');
}

type AmountInputTranslate = (
  key: string,
  params?: Record<string, string | number>,
) => string;

export type AmountInputIssue =
  | { kind: 'invalid-format' }
  | { kind: 'integer-only' }
  | { kind: 'token-decimals'; decimals: number }
  | { kind: 'significant-fraction'; maxDigits: number };

export type DecimalInputDraftResult =
  | { ok: true; value: string }
  | { ok: false; issue: AmountInputIssue };

export function getAmountInputIssueText(
  issue: AmountInputIssue,
  translate: AmountInputTranslate,
): string {
  switch (issue.kind) {
    case 'integer-only':
      return translate('This token only supports whole-number amounts');
    case 'token-decimals':
      return translate('Up to {{decimals}} decimal places are supported', { decimals: issue.decimals });
    case 'significant-fraction':
      return translate('The fractional part supports up to {{digits}} significant digits', {
        digits: issue.maxDigits,
      });
    default:
      return translate('Enter a valid number');
  }
}

function normalizePrecision(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

/**
 * Validates a manually edited token amount. The product limit applies to
 * significant fractional digits, so leading zeroes after the decimal point do
 * not make a tiny but valid amount unusable. Invalid edits are rejected rather
 * than silently truncated.
 */
export function validateDecimalInputDraft(
  value: string,
  tokenDecimals: number,
  maxSignificantDigits = MAX_SIGNIFICANT_FRACTION_DIGITS,
): DecimalInputDraftResult {
  if (!/^\d*(?:\.\d*)?$/.test(value)) {
    return { ok: false, issue: { kind: 'invalid-format' } };
  }
  if (!value) return { ok: true, value };

  const [whole, fraction = ''] = value.split('.');
  const safeWhole = whole.replace(/^0+(?=\d)/, '') || '0';
  if (!value.includes('.')) return { ok: true, value: safeWhole };

  const decimals = normalizePrecision(tokenDecimals);
  if (decimals === 0) {
    return { ok: false, issue: { kind: 'integer-only' } };
  }
  if (fraction.length > decimals) {
    return { ok: false, issue: { kind: 'token-decimals', decimals } };
  }

  const significantFraction = fraction.replace(/^0+/, '');
  const significantLimit = normalizePrecision(maxSignificantDigits);
  if (significantFraction.length > significantLimit) {
    return {
      ok: false,
      issue: { kind: 'significant-fraction', maxDigits: significantLimit },
    };
  }
  return { ok: true, value: `${safeWhole}.${fraction}` };
}

/**
 * Backward-compatible convenience wrapper. `undefined` means the current edit
 * must be rejected and the controlled input should keep its previous value.
 */
export function sanitizeDecimalInputDraft(
  value: string,
  tokenDecimals: number,
  maxSignificantDigits = MAX_SIGNIFICANT_FRACTION_DIGITS,
): string | undefined {
  const result = validateDecimalInputDraft(value, tokenDecimals, maxSignificantDigits);
  return result.ok ? result.value : undefined;
}

export function applyDecimalInputDraft(
  input: HTMLInputElement,
  attemptedValue: string,
  currentValue: string,
  tokenDecimals: number,
  onAmount: (value: string) => void,
  onFeedback: (text: string) => void,
  translate: AmountInputTranslate,
  onIssue?: (invalid: boolean) => void,
  maxSignificantDigits = MAX_SIGNIFICANT_FRACTION_DIGITS,
): void {
  const result = validateDecimalInputDraft(attemptedValue, tokenDecimals, maxSignificantDigits);
  if (!result.ok) {
    onFeedback(getAmountInputIssueText(result.issue, translate));
    if (onIssue) {
      input.value = currentValue;
      onIssue(true);
    } else {
      input.value = '';
      onAmount('');
    }
    return;
  }

  input.value = result.value;
  onFeedback('');
  onIssue?.(false);
  if (result.value !== currentValue) onAmount(result.value);
}
