import { describe, expect, it } from 'vitest';
import { FourMemeQuoteSource } from '../quotes/internal/fourmeme-quote-source';
import { INTERNAL_POOL_CONTRACTS } from '../quotes/internal/internal-pool-detector';
import { createQuoteSourceRegistry } from '../quotes/quote-source-registry';
import type { QuoteRequestContext, QuoteSource } from '../quotes/quote-source';
import type { Token } from '../routefi/types';

function fourContext(): QuoteRequestContext {
  const fourToken = {
    chainId: 56,
    address: '0x1111111111111111111111111111111111111111',
    symbol: 'FOUR',
    name: 'Four Token',
    decimals: 18,
    ownerAddress: INTERNAL_POOL_CONTRACTS.fourmeme[56].owner,
  } as Token;
  return {
    chainId: 56,
    inputToken: fourToken,
    outputToken: {
      chainId: 56,
      address: '0x55d398326f99059ff775485246999027b3197955',
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 18,
    },
    payAmount: '1',
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 50,
    feeMode: 'FROM_INPUT',
    feeConfigVersion: '7',
  };
}

describe('FourMemeQuoteSource', () => {
  it('supports only detected FourMeme internal pools', async () => {
    await expect(new FourMemeQuoteSource().supports(fourContext())).resolves.toBe(true);
  });

  it('keeps FourMeme ahead of RouteFi when the pair is internal', async () => {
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
      () => new FourMemeQuoteSource(),
    ]);

    await expect(registry.select(fourContext())).resolves.toMatchObject({ id: 'fourmeme' });
  });
});
