import { describe, expect, it } from 'vitest';
import {
  COLD_QUOTE_BURST_WINDOW_MS,
  resolveQuoteRequestDelay,
} from '../../src/ecosystems/evm/features/swap/quote/quote-request-policy';

describe('quote request policy', () => {
  it('runs the first cold amount immediately', () => {
    expect(resolveQuoteRequestDelay({ hasUsableRate: false, pairKey: 'bnb-usdt', now: 1_000 }).delayMs).toBe(0);
  });

  it('debounces later inputs in the same cold burst', () => {
    const first = resolveQuoteRequestDelay({ hasUsableRate: false, pairKey: 'bnb-usdt', now: 1_000 });
    const next = resolveQuoteRequestDelay({
      hasUsableRate: false,
      pairKey: 'bnb-usdt',
      now: 1_100,
      previousBurst: first.nextBurst,
    });

    expect(next.delayMs).toBe(200);
  });

  it('starts a new leading request after the burst window or pair change', () => {
    const previousBurst = { pairKey: 'bnb-usdt', lastInputAt: 1_000 };
    expect(resolveQuoteRequestDelay({
      hasUsableRate: false,
      pairKey: 'bnb-usdt',
      now: 1_000 + COLD_QUOTE_BURST_WINDOW_MS + 1,
      previousBurst,
    }).delayMs).toBe(0);
    expect(resolveQuoteRequestDelay({
      hasUsableRate: false,
      pairKey: 'bnb-usdc',
      now: 1_100,
      previousBurst,
    }).delayMs).toBe(0);
  });

  it('keeps warm estimates on the trailing debounce', () => {
    expect(resolveQuoteRequestDelay({ hasUsableRate: true, pairKey: 'bnb-usdt', now: 1_000 }).delayMs).toBe(200);
  });
});
