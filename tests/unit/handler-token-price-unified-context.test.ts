import '../fixtures/legacy-bsc-profile';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { UnifiedExecutionPlan } from '../../src/ecosystems/evm/domains/unified/core/types';

const helperMocks = vi.hoisted(() => ({ getPrices: vi.fn() }));

vi.mock('../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client', () => ({
  getBscUnifiedTokenPrices: helperMocks.getPrices,
}));
vi.mock('../../src/ecosystems/evm/domains/unified/core/chain-engine', () => ({
  isUnifiedSwapRuntime: (chainId: number) => chainId === 56,
}));

import { HandlerTokenPriceClient } from '../../src/ecosystems/evm/domains/handler/handler-token-price-client';

const tokenIn: Token = {
  chainId: 56,
  address: '0xbe9D156892E55e7154BcD3cB0FEA677F9D3103E1',
  symbol: 'SPCXB',
  decimals: 18,
};
const tokenOut: Token = {
  chainId: 56,
  address: '0x7138b48df7D98D7e3cc221BfE7192D0a178182D8',
  symbol: 'SPYB',
  decimals: 18,
};
const pairRoute: UnifiedExecutionPlan['mainRoute'] = {
  legs: [{
    protocolType: 0,
    venueKey: `0x${'11'.repeat(32)}`,
    adapter: '0x1111111111111111111111111111111111111111',
    tokenIn: tokenIn.address,
    tokenOut: tokenOut.address,
    pool: '0x2222222222222222222222222222222222222222',
    fee: 25,
    adapterData: '0x',
    poolHops: 1,
  }],
  poolHopCount: 1,
  routeHash: `0x${'22'.repeat(32)}`,
};

describe('HandlerTokenPriceClient BSC Unified context', () => {
  beforeEach(() => {
    helperMocks.getPrices.mockReset();
    helperMocks.getPrices.mockResolvedValue({});
  });

  it('keeps market pricing independent from the current Unified A-to-B route', async () => {
    const quoteResult = {
      raw: {
        kind: 'unified-single-plan-v7',
        executionPlan: { mainRoute: pairRoute },
      },
    } as QuoteResult;

    await new HandlerTokenPriceClient().getTokenPrices(
      56,
      [tokenIn, tokenOut],
      undefined,
      { quoteResult },
    );

    expect(helperMocks.getPrices).toHaveBeenCalledWith({
      tokens: [tokenIn, tokenOut],
      poolKinds: undefined,
    });
  });

  it('does not forward a route from a non-Unified quote', async () => {
    await new HandlerTokenPriceClient().getTokenPrices(
      56,
      [tokenIn, tokenOut],
      undefined,
      { quoteResult: { raw: { kind: 'routefi' } } as QuoteResult },
    );

    expect(helperMocks.getPrices).toHaveBeenCalledWith({
      tokens: [tokenIn, tokenOut],
      poolKinds: undefined,
    });
  });
});
