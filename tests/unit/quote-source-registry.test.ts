import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuoteRequestContext, QuoteSource } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { createDefaultQuoteSourceRegistry } from '../../src/ecosystems/evm/features/swap/modes/default-quote-source-registry';
import { createQuoteSourceRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-source-registry';
import { createLazyQuoteSource } from '../../src/ecosystems/evm/domains/quotes/lazy-quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const detectHandlerPoolTypesMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/handler/handler-pool-types', () => ({
  detectHandlerPoolTypes: detectHandlerPoolTypesMock,
}));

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

const wbnb: Token = {
  chainId: 56,
  address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  symbol: 'WBNB',
  name: 'Wrapped BNB',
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
    feeConfigVersion: '8',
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
  beforeEach(() => {
    detectHandlerPoolTypesMock.mockReset();
    detectHandlerPoolTypesMock.mockResolvedValue({
      [bnb.address]: 'routefi',
      [usdt.address]: 'routefi',
      [wbnb.address]: 'routefi',
    });
  });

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

  it('selects native-wrap before RouteFi for configured native wrapper pairs', async () => {
    const registry = createDefaultQuoteSourceRegistry();

    await expect(registry.select(context({ outputToken: wbnb }))).resolves.toMatchObject({ id: 'native-wrap' });
  });

  it('shares one lazy source between selection preparation and real amount quotes', async () => {
    const source = mockSource('external:test', 1, true);
    const readRate = vi.fn(), warmup = vi.fn();
    source.selection = { readRate, warmup };
    const load = vi.fn(async () => source);
    const lazy = createLazyQuoteSource({ id: source.id, name: source.name, priority: 1, selection: true,
      supports: () => true, load });
    const input = context(), selection = { signal: new AbortController().signal, onRate: vi.fn() };
    expect(load).not.toHaveBeenCalled();
    await Promise.all([lazy.selection!.readRate(input), lazy.selection!.warmup(input, selection)]);
    await lazy.quote(input, { requestKey: 'real-amount' });
    expect(load).toHaveBeenCalledTimes(1);
    expect(readRate).toHaveBeenCalledWith(input);
    expect(warmup).toHaveBeenCalledWith(input, selection);
    expect(source.quote).toHaveBeenCalledWith(input, { requestKey: 'real-amount' });
  });
});
