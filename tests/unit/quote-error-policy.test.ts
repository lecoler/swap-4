import { describe, expect, it } from 'vitest';
import { isTransientQuoteError } from '../../src/ecosystems/evm/features/swap/quote/quote-error-policy';

describe('quote error policy', () => {
  it('recognizes transport, timeout and rate-limit failures', () => {
    expect(isTransientQuoteError({ status: 429 })).toBe(true);
    expect(isTransientQuoteError(new Error('request timeout'))).toBe(true);
    expect(isTransientQuoteError({ cause: new Error('fetch failed') })).toBe(true);
  });

  it('keeps deterministic quote failures hard', () => {
    expect(isTransientQuoteError(new Error('NO_ROUTE'))).toBe(false);
    expect(isTransientQuoteError(new Error('TOKEN_TO_TOKEN_NOT_ALLOWED'))).toBe(false);
  });
});
