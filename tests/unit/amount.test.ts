import { describe, expect, it } from 'vitest';
import {
  decimalToUnits,
  limitDecimalPlaces,
  limitSignificantFractionDigits,
  normalizeDecimalInput,
  percentDecimalAmount,
  trimDecimal,
  unitsToDecimal,
} from '../../src/shared/amount';
import {
  sanitizeDecimalInputDraft,
  validateDecimalInputDraft,
} from '../../src/shared/amount-input';

describe('amount utilities', () => {
  it('converts 6 decimal token amounts to smallest units', () => {
    expect(decimalToUnits('1.25', 6)).toBe('1250000');
  });

  it('converts 18 decimal token amounts to smallest units', () => {
    expect(decimalToUnits('0.000000000000000001', 18)).toBe('1');
  });

  it('rejects too many decimals', () => {
    expect(() => decimalToUnits('1.0000001', 6)).toThrow('最多支持 6 位小数');
  });

  it('rejects negative and scientific notation', () => {
    expect(() => normalizeDecimalInput('-1')).toThrow();
    expect(() => normalizeDecimalInput('1e5')).toThrow();
  });

  it('converts units back to decimal text', () => {
    expect(unitsToDecimal('1250000', 6)).toBe('1.25');
  });

  it('trims decimal display without rounding', () => {
    expect(trimDecimal('1.23456789', 4)).toBe('1.2345');
  });

  it('preserves generated amounts by token precision and supports an explicit display cap', () => {
    expect(limitDecimalPlaces('0.123456789987654321', 18)).toBe('0.123456789987654321');
    expect(limitDecimalPlaces('0.123456789987654321', 18, 9)).toBe('0.123456789');
    expect(limitDecimalPlaces('0.123456789987654321', 6)).toBe('0.123456');
    expect(limitDecimalPlaces('123', 18)).toBe('123');
  });

  it('removes redundant leading zeroes while preserving editable decimal text', () => {
    expect(limitDecimalPlaces('00000.1', 18)).toBe('0.1');
    expect(limitDecimalPlaces('00001', 18)).toBe('1');
    expect(limitDecimalPlaces('00000.', 18)).toBe('0.');
    expect(limitDecimalPlaces('00000.0100', 18)).toBe('0.0100');
  });

  it('keeps invalid decimal text so the form can show a validation state', () => {
    expect(limitDecimalPlaces('0.0.1212', 18)).toBe('0.0.1212');
  });

  it('sanitizes an editable Swap decimal draft without admitting invalid characters', () => {
    expect(sanitizeDecimalInputDraft('', 18)).toBe('');
    expect(sanitizeDecimalInputDraft('.', 18)).toBe('0.');
    expect(sanitizeDecimalInputDraft('00012.0300', 18)).toBe('12.0300');
    expect(sanitizeDecimalInputDraft('0.000000000516388494', 18)).toBe('0.000000000516388494');
    expect(sanitizeDecimalInputDraft('0.1234567899', 18)).toBeUndefined();
    expect(sanitizeDecimalInputDraft('0.1234567', 6)).toBeUndefined();
    expect(sanitizeDecimalInputDraft('1e5', 18)).toBeUndefined();
    expect(sanitizeDecimalInputDraft('-1', 18)).toBeUndefined();
    expect(sanitizeDecimalInputDraft('1.2.3', 18)).toBeUndefined();
    expect(sanitizeDecimalInputDraft('1 USD', 18)).toBeUndefined();
  });

  it('classifies manual precision errors without silently truncating the draft', () => {
    expect(validateDecimalInputDraft('1.', 0)).toEqual({
      ok: false,
      issue: { kind: 'integer-only' },
    });
    expect(validateDecimalInputDraft('1.1234567', 6)).toEqual({
      ok: false,
      issue: { kind: 'token-decimals', decimals: 6 },
    });
    expect(validateDecimalInputDraft('0.1234567899', 18)).toEqual({
      ok: false,
      issue: { kind: 'significant-fraction', maxDigits: 9 },
    });
  });

  it('limits generated amounts by significant fractional digits without zeroing tiny values', () => {
    expect(limitSignificantFractionDigits('0.308641972808641972')).toBe('0.308641972');
    expect(limitSignificantFractionDigits('0.0000000005163884949')).toBe('0.000000000516388494');
    expect(limitSignificantFractionDigits('12345678901234567890.1234567899')).toBe('12345678901234567890.123456789');
    expect(limitSignificantFractionDigits('1.2300000009')).toBe('1.23');
  });

  it('calculates quick percentage amounts without scientific notation', () => {
    expect(percentDecimalAmount('0.008745208', 18, 25)).toBe('0.002186302');
    expect(percentDecimalAmount('0.000000000516388494', 18, 100)).toBe('0.000000000516388494');
    expect(percentDecimalAmount('0.000000000516388494', 18, 50, 18)).toBe('0.000000000258194247');
    expect(percentDecimalAmount('1.234567891234567890', 18, 25)).toBe('0.308641972');
  });
});
