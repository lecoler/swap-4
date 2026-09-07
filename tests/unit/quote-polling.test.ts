import { describe, expect, it, vi } from 'vitest';
import { canPollQuote, requestQuoteFromRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-polling';
import type { QuoteRequestContext, QuoteSource } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { createQuoteSourceRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-source-registry';

describe('quote polling', () => {
  it('polls only when the quote is stable and the page is usable', () => {
    expect(
      canPollQuote({
        enabled: true,
        pageVisible: true,
        hasActiveAmount: true,
        inputIdle: true,
        submitting: false,
        estimatedQuoteActive: false,
      }),
    ).toBe(true);
  });

  it('does not poll while local estimate is active', () => {
    expect(
      canPollQuote({
        enabled: true,
        pageVisible: true,
        hasActiveAmount: true,
        inputIdle: true,
        submitting: false,
        estimatedQuoteActive: true,
      }),
    ).toBe(false);
  });

  it('does not poll while the active quote is not fresh', () => {
    expect(
      canPollQuote({
        enabled: false,
        pageVisible: true,
        hasActiveAmount: true,
        inputIdle: true,
        submitting: false,
        estimatedQuoteActive: false,
      }),
    ).toBe(false);
  });

  it('does not poll while the page is hidden or a trade is submitting', () => {
    expect(
      canPollQuote({
        enabled: true,
        pageVisible: false,
        hasActiveAmount: true,
        inputIdle: true,
        submitting: false,
        estimatedQuoteActive: false,
      }),
    ).toBe(false);
    expect(
      canPollQuote({
        enabled: true,
        pageVisible: true,
        hasActiveAmount: true,
        inputIdle: true,
        submitting: true,
        estimatedQuoteActive: false,
      }),
    ).toBe(false);
  });

  it('requests the selected source from the registry', async () => {
    const quote = vi.fn().mockResolvedValue({ presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: 'k1', routeTokens: [], raw: null });
    const source: QuoteSource = {
      id: 'routefi',
      name: 'RouteFi',
      priority: 10,
      supports: () => true,
      quote,
    };
    const context = {
      chainId: 56,
      inputToken: {
        chainId: 56,
        address: '0x0000000000000000000000000000000000000000',
        symbol: 'BNB',
        decimals: 18,
      },
      outputToken: {
        chainId: 56,
        address: '0x55d398326f99059ff775485246999027b3197955',
        symbol: 'USDT',
        decimals: 18,
      },
      payAmount: '1',
      receiveAmount: '',
      quoteSide: 'exactIn',
      slippageBps: 50,
      feeMode: 'FROM_INPUT',
    } satisfies QuoteRequestContext;

    await requestQuoteFromRegistry(createQuoteSourceRegistry([() => source]), context, { requestKey: 'k1' });

    expect(quote).toHaveBeenCalledWith(context, expect.objectContaining({ requestKey: 'k1' }));
  });
});
