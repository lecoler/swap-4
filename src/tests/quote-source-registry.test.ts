import { describe, expect, it, vi } from 'vitest';
import type { QuoteRequestContext, QuoteSource } from '../quotes/quote-source';
import { createQuoteSourceRegistry } from '../quotes/quote-source-registry';
import { RouteFiQuoteSource } from '../quotes/routefi-quote-source';
import { RouteFiClient } from '../routefi/client';
import type { Token } from '../routefi/types';

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

function context(overrides: Partial<QuoteRequestContext> = {}): QuoteRequestContext {
  return {
    chainId: 56,
    inputToken: bnb,
    outputToken: usdt,
    payAmount: '1',
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 50,
    feeMode: 'FROM_INPUT',
    feeConfigVersion: '7',
    ...overrides,
  };
}

function mockSource(id: QuoteSource['id'], priority: number, supported: boolean): QuoteSource {
  return {
    id,
    priority,
    name: id,
    supports: () => supported,
    quote: vi.fn(),
  };
}

describe('quote source registry', () => {
  it('selects the highest-priority supported source', async () => {
    const registry = createQuoteSourceRegistry([
      () => mockSource('routefi', 10, true),
      () => mockSource('fourmeme', 100, true),
      () => mockSource('flap', 90, false),
    ]);

    await expect(registry.select(context())).resolves.toMatchObject({ id: 'fourmeme' });
  });

  it('falls back to RouteFi only when no internal source supports the pair', async () => {
    const registry = createQuoteSourceRegistry([
      () => mockSource('fourmeme', 100, false),
      () => mockSource('flap', 90, false),
      () => mockSource('routefi', 10, true),
    ]);

    await expect(registry.select(context())).resolves.toMatchObject({ id: 'routefi' });
  });
});

describe('RouteFiQuoteSource', () => {
  it('maps a quote context into a RouteFi preview request', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          expectedAmountOut: '300000000000000000000',
          amountOutMin: '298000000000000000000',
          route: { label: 'Pancake', path: [bnb.address, usdt.address], protocols: ['V2'] },
        }),
        { status: 200 },
      ),
    );
    const source = new RouteFiQuoteSource(new RouteFiClient('https://api.example.com', fetcher));

    const result = await source.quote(context(), { requestKey: 'k1' });

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.example.com/v1/swap-preview',
      expect.objectContaining({
        body: expect.stringContaining('"amountIn":"1000000000000000000"'),
      }),
    );
    expect(result).toMatchObject({
      sourceId: 'routefi',
      requestKey: 'k1',
      outputAmount: '300000000000000000000',
      routeLabel: 'Pancake',
      dexType: 'V2',
    });
  });
});
