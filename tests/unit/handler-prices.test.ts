import '../fixtures/legacy-bsc-profile';
import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handlerLegacyScientificPriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-legacy-scientific-price-abi';
import { handlerScientificPriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-scientific-price-abi';
import {
  buildHandlerPriceRequests,
  clearHandlerPriceState,
  decodeScientificUsdPrice,
  getHandlerTokenPrices,
} from '../../src/ecosystems/evm/domains/handler/handler-prices';
import { buildHandlerPriceContextKey } from '../../src/ecosystems/evm/domains/handler/handler-price-context';
import {
  HandlerInternalAnchorPriceSource,
  HandlerPriceKind,
  HandlerPriceStatus,
} from '../../src/ecosystems/evm/domains/handler/handler-types';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const four: Token = {
  chainId: 56,
  address: '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444',
  symbol: 'FOUR',
  decimals: 18,
};

const normal: Token = {
  chainId: 56,
  address: '0x000ae314e2a2172a039b26378814c252734f556a',
  symbol: 'NORMAL',
  decimals: 18,
};

const cheese: Token = {
  chainId: 56,
  address: '0x6977804f1b60068fd2f575bfd647a90739c36666',
  symbol: 'CHEESE',
  decimals: 18,
};

const baseToken: Token = {
  chainId: 8453,
  address: '0x2Ce1340F1d402aE75aFEb55003d7491645dB1857',
  symbol: 'WAGMI',
  decimals: 18,
};

const baseTokenTwo: Token = {
  chainId: 8453,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'SECOND',
  decimals: 18,
};

const arbitrumToken: Token = {
  chainId: 42161,
  address: '0x1111111111111111111111111111111111114216',
  symbol: 'ARBTEST',
  decimals: 18,
};

const pgpFist: Token = {
  chainId: 860621,
  address: '0x800E5c441b84a3E809E2ec922BeEE9f32f954B11',
  symbol: 'FIST',
  decimals: 18,
};

const xLayerUsdc: Token = {
  chainId: 196,
  address: '0x74b7F16337b8972027F6196A17a631aC6dE26d22',
  symbol: 'USDC',
  decimals: 6,
};

const robinhoodMonkey: Token = {
  chainId: 4663,
  address: '0x8156EDd920Be55E364B49Cb95d2b3327d16bEF60',
  symbol: 'Monkey',
  decimals: 0,
};

describe('handler prices', () => {
  beforeEach(() => {
    clearHandlerPriceState();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds legacy price requests from Handler pool kinds', () => {
    expect(buildHandlerPriceRequests([four, normal, cheese], {
      [four.address]: 'fourmeme',
      [normal.address]: 'routefi',
      [cheese.address]: 'cheese',
    })).toEqual([
      { kind: HandlerPriceKind.FourMeme, token: four.address },
      { kind: HandlerPriceKind.RouteFi, token: normal.address },
      { kind: HandlerPriceKind.Cheese, token: cheese.address },
    ]);
  });

  it('calls the BSC price V2 Handler and decodes scientific USD prices', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerLegacyScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [
          {
            status: HandlerPriceStatus.Ok,
            source: HandlerInternalAnchorPriceSource.PoolSpot,
            priceUsdMantissa: 25n,
            priceUsdExponent10: -3,
            quoteSpotDeviationBps: 0n,
          },
          {
            status: HandlerPriceStatus.Ok,
            source: HandlerInternalAnchorPriceSource.PoolSpot,
            priceUsdMantissa: 15n,
            priceUsdExponent10: -1,
            quoteSpotDeviationBps: 0n,
          },
        ],
      }),
    });

    const prices = await getHandlerTokenPrices({
      chainId: 56,
      tokens: [four, normal],
      poolKinds: {
        [four.address]: 'fourmeme',
        [normal.address]: 'routefi',
      },
      client: { call },
    });

    expect(call).toHaveBeenCalledOnce();
    expect(call.mock.calls[0][0].to).toBe('0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309');
    const decoded = decodeFunctionData({
      abi: handlerLegacyScientificPriceAbi,
      data: call.mock.calls[0][0].data,
    });
    expect(decoded.functionName).toBe('getTokenPricesV2');
    expect(decoded.args[0]).toEqual({
      quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
      swapExecutor: '0x5676367988904FDc749ADC994686Bbb1DB2e2184',
    });
    expect(prices[four.address]).toBe(0.025);
    expect(prices[normal.address]).toBe(1.5);
  });

  it('logs Handler price events when the debug scope is enabled', async () => {
    localStorage.setItem('w.debugScopes', 'handler-price');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerLegacyScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [{
          status: HandlerPriceStatus.Ok,
          source: HandlerInternalAnchorPriceSource.PoolSpot,
          priceUsdMantissa: 15n,
          priceUsdExponent10: -1,
          quoteSpotDeviationBps: 0n,
        }],
      }),
    });

    await getHandlerTokenPrices({
      chainId: 56,
      tokens: [normal],
      poolKinds: { [normal.address]: 'routefi' },
      client: { call },
    });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:handler-price]',
      'prices:start',
      expect.objectContaining({ chainId: 56, tokens: [normal.address] }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:handler-price]',
      'prices:end',
      expect.objectContaining({ chainId: 56, priceCount: 1 }),
    );
  });

  it('deduplicates concurrent legacy price requests', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerLegacyScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [{
          status: HandlerPriceStatus.Ok,
          source: HandlerInternalAnchorPriceSource.PoolSpot,
          priceUsdMantissa: 1n,
          priceUsdExponent10: 0,
          quoteSpotDeviationBps: 0n,
        }],
      }),
    });
    const input = {
      chainId: 56,
      tokens: [normal],
      poolKinds: { [normal.address]: 'routefi' as const },
      client: { call },
    };

    await Promise.all([getHandlerTokenPrices(input), getHandlerTokenPrices(input)]);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('keeps legacy in-flight requests separate when pool kinds differ', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerLegacyScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [{
          status: HandlerPriceStatus.Ok,
          source: HandlerInternalAnchorPriceSource.PoolSpot,
          priceUsdMantissa: 1n,
          priceUsdExponent10: 0,
          quoteSpotDeviationBps: 0n,
        }],
      }),
    });

    await Promise.all([
      getHandlerTokenPrices({
        chainId: 56,
        tokens: [normal],
        poolKinds: { [normal.address]: 'routefi' },
        client: { call },
      }),
      getHandlerTokenPrices({
        chainId: 56,
        tokens: [normal],
        poolKinds: { [normal.address]: 'fourmeme' },
        client: { call },
      }),
    ]);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('calls the Base internal-anchor Handler without depending on the user quote route', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [{
          status: HandlerPriceStatus.Ok,
          source: HandlerInternalAnchorPriceSource.PoolSpot,
          priceUsdMantissa: 61_373_584_652_612n,
          priceUsdExponent10: -17,
          quoteSpotDeviationBps: 20n,
        }],
      }),
    });

    const prices = await getHandlerTokenPrices({
      chainId: 8453,
      tokens: [baseToken],
      client: { call },
    });

    expect(prices[baseToken.address.toLowerCase()]).toBe(0.00061373584652612);
    expect(call.mock.calls[0][0].to).toBe('0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042');
    const decoded = decodeFunctionData({
      abi: handlerScientificPriceAbi,
      data: call.mock.calls[0][0].data,
    });
    expect(decoded.functionName).toBe('getTokenPricesV2');
    expect(decoded.args).toEqual([
      '0xfE9A402B9684f0B1899CCc47C9A064B2D09CefD1',
      [baseToken.address],
    ]);
  });

  it('publishes PoolSpot and QuoteEstimate sources but ignores non-OK items', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [
          {
            status: HandlerPriceStatus.Ok,
            source: HandlerInternalAnchorPriceSource.QuoteEstimate,
            priceUsdMantissa: 25n,
            priceUsdExponent10: -1,
            quoteSpotDeviationBps: 0n,
          },
          {
            status: HandlerPriceStatus.OracleUnavailable,
            source: HandlerInternalAnchorPriceSource.None,
            priceUsdMantissa: 0n,
            priceUsdExponent10: 0,
            quoteSpotDeviationBps: 0n,
          },
        ],
      }),
    });

    await expect(getHandlerTokenPrices({
      chainId: 8453,
      tokens: [baseToken, baseTokenTwo],
      client: { call },
    })).resolves.toEqual({
      [baseToken.address.toLowerCase()]: 2.5,
    });
  });

  it('calls the Arbitrum Handler with only the current QuoteEngine and token list', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [{
          status: HandlerPriceStatus.Ok,
          source: HandlerInternalAnchorPriceSource.QuoteEstimate,
          priceUsdMantissa: 75n,
          priceUsdExponent10: -2,
          quoteSpotDeviationBps: 12n,
        }],
      }),
    });

    await expect(getHandlerTokenPrices({
      chainId: 42161,
      tokens: [arbitrumToken],
      quoteResult: { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: 'unrelated-non-native-input' } as QuoteResult,
      client: { call },
    })).resolves.toEqual({
      [arbitrumToken.address.toLowerCase()]: 0.75,
    });

    expect(call.mock.calls[0][0].to).toBe('0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3');
    expect(decodeFunctionData({
      abi: handlerScientificPriceAbi,
      data: call.mock.calls[0][0].data,
    }).args).toEqual([
      '0xdC7c03c7B00441564b47C59e1d2381e7f3E9B417',
      [arbitrumToken.address.toLowerCase()],
    ]);
    expect(buildHandlerPriceContextKey(42161)).toBe(
      'arbitrum-handler-v2-scientific-price:0xdc7c03c7b00441564b47c59e1d2381e7f3e9b417',
    );
  });

  it('calls the funded PGP stable-anchor Handler with the PGP QuoteEngine', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [{
          status: HandlerPriceStatus.Ok,
          source: HandlerInternalAnchorPriceSource.PoolSpot,
          priceUsdMantissa: 318n,
          priceUsdExponent10: -3,
          quoteSpotDeviationBps: 15n,
        }],
      }),
    });

    await expect(getHandlerTokenPrices({
      chainId: 860621,
      tokens: [pgpFist],
      client: { call },
    })).resolves.toEqual({
      [pgpFist.address.toLowerCase()]: 0.318,
    });

    expect(call.mock.calls[0][0].to).toBe(
      '0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3',
    );
    expect(decodeFunctionData({
      abi: handlerScientificPriceAbi,
      data: call.mock.calls[0][0].data,
    }).args).toEqual([
      '0x297322d895026FAEf94f3C0d2581685cBA470a8A',
      [pgpFist.address],
    ]);
    expect(buildHandlerPriceContextKey(860621)).toBe(
      'pgp-handler-v2-scientific-price:0x297322d895026faef94f3c0d2581685cba470a8a',
    );
  });

  it('calls the funded X Layer internal-anchor Handler with the X Layer QuoteEngine', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [{
          status: HandlerPriceStatus.Ok,
          source: HandlerInternalAnchorPriceSource.QuoteEstimate,
          priceUsdMantissa: 1n,
          priceUsdExponent10: 0,
          quoteSpotDeviationBps: 4n,
        }],
      }),
    });

    await expect(getHandlerTokenPrices({
      chainId: 196,
      tokens: [xLayerUsdc],
      client: { call },
    })).resolves.toEqual({
      [xLayerUsdc.address.toLowerCase()]: 1,
    });

    expect(call.mock.calls[0][0].to).toBe(
      '0xd8E86f547dfD20328536F80db59aAE73D800037E',
    );
    expect(decodeFunctionData({
      abi: handlerScientificPriceAbi,
      data: call.mock.calls[0][0].data,
    }).args).toEqual([
      '0x0Cbc299fa9Df8A955119484dDCcDaA8139662A59',
      [xLayerUsdc.address],
    ]);
    expect(buildHandlerPriceContextKey(196)).toBe(
      'xlayer-handler-v2-scientific-price:0x0cbc299fa9df8a955119484ddccdaa8139662a59',
    );
  });

  it('calls Robinhood price V2 and preserves a positive price below the X18 floor', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [{
          status: HandlerPriceStatus.Ok,
          source: HandlerInternalAnchorPriceSource.PoolSpot,
          priceUsdMantissa: 108_946_943_865_998_164n,
          priceUsdExponent10: -43,
          quoteSpotDeviationBps: 9_989n,
        }],
      }),
    });

    await expect(getHandlerTokenPrices({
      chainId: 4663,
      tokens: [robinhoodMonkey],
      client: { call },
    })).resolves.toEqual({
      [robinhoodMonkey.address.toLowerCase()]: 1.0894694386599816e-26,
    });

    expect(call.mock.calls[0][0].to).toBe(
      '0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1',
    );
    const decoded = decodeFunctionData({
      abi: handlerScientificPriceAbi,
      data: call.mock.calls[0][0].data,
    });
    expect(decoded.functionName).toBe('getTokenPricesV2');
    expect(decoded.args).toEqual([
      '0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433',
      [robinhoodMonkey.address],
    ]);
    expect(buildHandlerPriceContextKey(4663)).toBe(
      'robinhood-handler-v2-scientific-price:0xb283e38bd52551e9875ecfa29c6dfba9c2e9a433',
    );
  });

  it('decodes scientific Handler prices below the old USD X18 floor', () => {
    expect(decodeScientificUsdPrice(108_946_943_865_998_164n, -43)).toBe(
      1.0894694386599816e-26,
    );
    expect(decodeScientificUsdPrice(0n, -43)).toBeUndefined();
  });

  it('uses the Handler schema and QuoteEngine identity regardless of user quote changes', async () => {
    expect(buildHandlerPriceContextKey(8453)).toBe(
      'base-handler-v3-scientific-price:0xfe9a402b9684f0b1899ccc47c9a064b2d09cefd1',
    );
    expect(buildHandlerPriceContextKey(8453, { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
      sourceId: 'routefi',
      requestKey: 'unrelated-user-route',
    } as QuoteResult)).toBe(
      'base-handler-v3-scientific-price:0xfe9a402b9684f0b1899ccc47c9a064b2d09cefd1',
    );
    expect(buildHandlerPriceContextKey(1)).toBe(
      'ethereum-handler-v3-scientific-price:0x8d0e9b200739d102eddfcba77cb1d702ed8d1032',
    );
    expect(buildHandlerPriceContextKey(56, {
      raw: {
        kind: 'unified-single-plan-v7',
        executionPlan: { mainRoute: { routeHash: `0x${'ab'.repeat(32)}` } },
      },
    } as QuoteResult)).toBe('unified-market-price');

    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerScientificPriceAbi,
        functionName: 'getTokenPricesV2',
        result: [{
          status: HandlerPriceStatus.Ok,
          source: HandlerInternalAnchorPriceSource.PoolSpot,
          priceUsdMantissa: 1n,
          priceUsdExponent10: 0,
          quoteSpotDeviationBps: 0n,
        }],
      }),
    });
    await Promise.all([
      getHandlerTokenPrices({
        chainId: 8453,
        tokens: [baseToken],
        quoteResult: { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: 'route-a' } as QuoteResult,
        client: { call },
      }),
      getHandlerTokenPrices({
        chainId: 8453,
        tokens: [baseToken],
        quoteResult: { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: 'route-b' } as QuoteResult,
        client: { call },
      }),
    ]);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('does not request Handler prices on unsupported chains', async () => {
    const call = vi.fn();
    await expect(getHandlerTokenPrices({
      chainId: 97,
      tokens: [normal],
      client: { call },
    })).resolves.toEqual({});
    expect(call).not.toHaveBeenCalled();
  });
});
