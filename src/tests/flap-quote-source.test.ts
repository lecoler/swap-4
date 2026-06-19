import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../config/chains';
import { FlapQuoteSource } from '../quotes/internal/flap-quote-source';
import { createQuoteSourceRegistry } from '../quotes/quote-source-registry';
import { QuoteUnsupportedError, type QuoteRequestContext, type QuoteSource } from '../quotes/quote-source';
import type { Token } from '../routefi/types';

function flapContext(overrides: Partial<QuoteRequestContext> = {}): QuoteRequestContext {
  const flapToken = {
    chainId: 56,
    address: '0x1111111111111111111111111111111111111111',
    symbol: 'FLAP',
    name: 'Flap Token',
    decimals: 18,
    internalPoolKind: 'flap',
  } as Token;
  return {
    chainId: 56,
    inputToken: {
      chainId: 56,
      address: ZERO_ADDRESS,
      symbol: 'BNB',
      name: 'BNB',
      decimals: 18,
    },
    outputToken: flapToken,
    payAmount: '1',
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 50,
    feeMode: 'FROM_INPUT',
    feeConfigVersion: '7',
    ...overrides,
  };
}

describe('FlapQuoteSource', () => {
  it('keeps Flap ahead of RouteFi when the pair is internal', async () => {
    const routefi: QuoteSource = {
      id: 'routefi',
      name: 'RouteFi',
      priority: 10,
      supports: () => true,
      quote: async () => {
        throw new Error('not used');
      },
    };
    const registry = createQuoteSourceRegistry([
      () => routefi,
      () => new FlapQuoteSource(),
    ]);

    await expect(registry.select(flapContext())).resolves.toMatchObject({ id: 'flap' });
  });

  it('does not fall back to RouteFi for unsupported Flap exact-output quotes', async () => {
    await expect(
      new FlapQuoteSource().quote(flapContext({ quoteSide: 'exactOut' }), { requestKey: 'k1' }),
    ).rejects.toBeInstanceOf(QuoteUnsupportedError);
  });
});
