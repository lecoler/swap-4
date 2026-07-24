import { describe, expect, it } from 'vitest';
import { decodeQuoteFailureReason } from '../../src/ecosystems/evm/domains/routefi/onchain/quote-failure-reason';

function bytes32Text(value: string): string {
  return `0x${Array.from(new TextEncoder().encode(value))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .padEnd(64, '0')}`;
}

describe('lightweight quote failure reason decoder', () => {
  it('decodes and normalizes QuoteEngine bytes32 text without the full error runtime', () => {
    expect(decodeQuoteFailureReason(bytes32Text('NO_ROUTE'))).toBe('NO_ROUTE');
    expect(decodeQuoteFailureReason(bytes32Text('ONCHAIN_V3:NO-ROUTE')))
      .toBe('NO_ROUTE');
  });

  it('keeps documented hashed reasons and rejects non-text bytes32 values', () => {
    expect(
      decodeQuoteFailureReason(
        '0xd4d22412d03220aa70219850fa3af5fa5a9d588a080fb1c788eee96f63009872',
      ),
    ).toBe('UNSUPPORTED_EXACT_OUTPUT_PROTOCOL');
    expect(decodeQuoteFailureReason(`0x${'ff'.repeat(32)}`)).toBeUndefined();
  });
});
