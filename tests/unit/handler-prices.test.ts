import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handlerPriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-price-abi';
import { handlerRouteAwarePriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-route-aware-price-abi';
import {
  buildHandlerPriceRequests,
  buildHandlerRouteAwarePriceRequests,
  clearHandlerPriceState,
  getHandlerTokenPrices,
} from '../../src/ecosystems/evm/domains/handler/handler-prices';
import { buildHandlerPriceContextKey } from '../../src/ecosystems/evm/domains/handler/handler-price-context';
import { HandlerPriceKind, HandlerRouteAwarePriceStatus } from '../../src/ecosystems/evm/domains/handler/handler-types';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { FeeMode, type RouteFiOnchainRawQuote } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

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

const baseWeth = '0x4200000000000000000000000000000000000006' as const;
const baseToken: Token = {
  chainId: 8453,
  address: '0x2Ce1340F1d402aE75aFEb55003d7491645dB1857',
  symbol: 'WAGMI',
  decimals: 18,
};
const baseRouteHash = `0x${'a'.repeat(64)}` as const;
const baseSellRouteHash = `0x${'b'.repeat(64)}` as const;
const zeroBytes32 = `0x${'0'.repeat(64)}` as const;

function baseQuoteResult(): QuoteResult {
  const config = getRouteFiOnchainConfig(8453);
  if (!config.enabled) throw new Error('Base RouteFi config missing');
  const raw: RouteFiOnchainRawQuote = {
    config,
    params: {
      tokenIn: baseWeth,
      tokenOut: baseToken.address,
      amountIn: 100_000_000_000_000n,
      amountOut: 0n,
      feeMode: FeeMode.FROM_INPUT,
    },
    quote: {
      ok: true,
      route: {
        legs: [{
          protocolType: 1,
          venueKey: zeroBytes32,
          adapter: '0x1111111111111111111111111111111111111111',
          tokenIn: baseWeth,
          tokenOut: baseToken.address,
          pool: '0x2222222222222222222222222222222222222222',
          fee: 100,
          adapterData: '0x',
          poolHops: 1,
        }],
        poolHopCount: 1,
        routeHash: baseRouteHash,
      },
      amountIn: 100_000_000_000_000n,
      amountOut: 320_000_000_000_000_000n,
      amountOutMin: 316_800_000_000_000_000n,
      requiredAmountIn: 100_000_000_000_000n,
      maxAmountIn: 0n,
      feeAmount: 0n,
      feeToken: '0x0000000000000000000000000000000000000000',
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: zeroBytes32,
    },
  };
  return {
    sourceId: 'routefi',
    requestKey: 'base-price',
    inputAmount: raw.quote.amountIn.toString(),
    outputAmount: raw.quote.amountOut.toString(),
    routeLabel: 'RouteFi Onchain',
    routeTokens: [baseWeth, baseToken.address],
    raw,
  };
}

function baseSellQuoteResult(feeMode = FeeMode.FROM_OUTPUT): QuoteResult {
  const config = getRouteFiOnchainConfig(8453);
  if (!config.enabled) throw new Error('Base RouteFi config missing');
  const amountIn = 320_000_000_000_000_000n;
  const amountOut = 99_000_000_000_000n;
  const raw: RouteFiOnchainRawQuote = {
    config,
    params: {
      tokenIn: baseToken.address,
      tokenOut: baseWeth,
      amountIn,
      amountOut: 0n,
      feeMode,
    },
    quote: {
      ok: true,
      route: {
        legs: [{
          protocolType: 1,
          venueKey: zeroBytes32,
          adapter: '0x1111111111111111111111111111111111111111',
          tokenIn: baseToken.address,
          tokenOut: baseWeth,
          pool: '0x2222222222222222222222222222222222222222',
          fee: 100,
          adapterData: '0x',
          poolHops: 1,
        }],
        poolHopCount: 1,
        routeHash: baseSellRouteHash,
      },
      amountIn,
      amountOut,
      amountOutMin: 98_010_000_000_000n,
      requiredAmountIn: amountIn,
      maxAmountIn: 0n,
      feeAmount: 0n,
      feeToken: '0x0000000000000000000000000000000000000000',
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: zeroBytes32,
    },
  };
  return {
    sourceId: 'routefi',
    requestKey: 'base-sell-price',
    inputAmount: amountIn.toString(),
    outputAmount: amountOut.toString(),
    routeLabel: 'RouteFi Onchain',
    routeTokens: [baseToken.address, baseWeth],
    raw,
  };
}

describe('handler prices', () => {
  beforeEach(() => {
    clearHandlerPriceState();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds price requests from Handler pool kinds', () => {
    const requests = buildHandlerPriceRequests([four, normal], {
      [four.address]: 'fourmeme',
      [normal.address]: 'routefi',
    });

    expect(requests).toEqual([
      { kind: HandlerPriceKind.FourMeme, token: four.address },
      { kind: HandlerPriceKind.RouteFi, token: normal.address },
    ]);
  });

  it('calls Handler getTokenPrices through eth_call and decodes USD X18 prices', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerPriceAbi,
        functionName: 'getTokenPrices',
        result: [25_000_000_000_000_000n, 1_500_000_000_000_000_000n],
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
    expect(call.mock.calls[0][0].to).toBe('0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48');
    const decoded = decodeFunctionData({ abi: handlerPriceAbi, data: call.mock.calls[0][0].data });
    expect(decoded.args[0]).toEqual({
      quoteEngine: '0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95',
      swapExecutor: '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
    });
    expect(decoded.args[1].map((request) => ({ ...request, token: request.token.toLowerCase() }))).toEqual([
      { kind: HandlerPriceKind.FourMeme, token: four.address },
      { kind: HandlerPriceKind.RouteFi, token: normal.address },
    ]);
    expect(prices[four.address]).toBe(0.025);
    expect(prices[normal.address]).toBe(1.5);
  });

  it('logs Handler price events when handler-price scope is enabled', async () => {
    localStorage.setItem('w.debugScopes', 'handler-price');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerPriceAbi,
        functionName: 'getTokenPrices',
        result: [1_500_000_000_000_000_000n],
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

  it('deduplicates concurrent price requests', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerPriceAbi,
        functionName: 'getTokenPrices',
        result: [1_000_000_000_000_000_000n],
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

  it('keeps in-flight requests separate when pool kinds differ', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerPriceAbi,
        functionName: 'getTokenPrices',
        result: [1_000_000_000_000_000_000n],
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

  it('does not request Handler prices on unsupported chains', async () => {
    const call = vi.fn();

    await expect(getHandlerTokenPrices({ chainId: 1, tokens: [normal], client: { call } })).resolves.toEqual({});
    expect(call).not.toHaveBeenCalled();
  });

  it('builds Base route-aware requests and binds the cache context to the route hash', () => {
    const quoteResult = baseQuoteResult();
    const requests = buildHandlerRouteAwarePriceRequests({
      chainId: 8453,
      tokens: [baseToken],
      quoteResult,
    });

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      token: baseToken.address.toLowerCase(),
      params: {
        tokenIn: baseWeth,
        tokenOut: baseToken.address.toLowerCase(),
        amountIn: 100_000_000_000_000n,
        amountOut: 0n,
        feeMode: FeeMode.FROM_INPUT,
      },
      quotedAmountOut: 320_000_000_000_000_000n,
    });
    expect(requests[0]?.route.routeHash).toBe(baseRouteHash);
    expect(buildHandlerPriceContextKey(8453, quoteResult)).toBe(`base-handler-v1:${baseRouteHash}`);
    expect(buildHandlerPriceContextKey(8453)).toBe('base-handler-v1:no-route');
  });

  it('calls the Base route-aware Handler and keeps only successful prices', async () => {
    const quoteResult = baseQuoteResult();
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerRouteAwarePriceAbi,
        functionName: 'getTokenPricesWithRoutes',
        result: [
          {
            status: HandlerRouteAwarePriceStatus.Ok,
            priceUsdX18: 613_735_846_526_120n,
            quoteSpotDeviationBps: 20n,
          },
        ],
      }),
    });

    const prices = await getHandlerTokenPrices({
      chainId: 8453,
      tokens: [baseToken],
      quoteResult,
      client: { call },
    });

    expect(prices[baseToken.address.toLowerCase()]).toBe(0.00061373584652612);
    expect(call).toHaveBeenCalledOnce();
    expect(call.mock.calls[0][0].to).toBe('0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17');
    const decoded = decodeFunctionData({
      abi: handlerRouteAwarePriceAbi,
      data: call.mock.calls[0][0].data,
    });
    expect(decoded.functionName).toBe('getTokenPricesWithRoutes');
    expect(decoded.args[0]).toEqual({
      quoteEngine: '0xad063692b5BfcB2482008af0736Fc3479622E5c8',
      swapExecutor: '0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3',
    });
    expect(decoded.args[1][0].route.routeHash).toBe(baseRouteHash);
  });

  it('builds a reverse token-to-WETH price request when the input token is not native', () => {
    const requests = buildHandlerRouteAwarePriceRequests({
      chainId: 8453,
      tokens: [baseToken],
      quoteResult: baseSellQuoteResult(),
    });

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      token: baseToken.address.toLowerCase(),
      params: {
        tokenIn: baseToken.address.toLowerCase(),
        tokenOut: baseWeth,
        amountIn: 320_000_000_000_000_000n,
        amountOut: 0n,
        feeMode: FeeMode.FROM_OUTPUT,
      },
      quotedAmountOut: 99_000_000_000_000n,
    });
    expect(requests[0]?.route.routeHash).toBe(baseSellRouteHash);
    expect(buildHandlerPriceContextKey(8453, baseSellQuoteResult()))
      .toBe(`base-handler-v1:${baseSellRouteHash}`);
  });

  it('accepts a common input token reverse quote that charges the fee from input', () => {
    const requests = buildHandlerRouteAwarePriceRequests({
      chainId: 8453,
      tokens: [baseToken],
      quoteResult: baseSellQuoteResult(FeeMode.FROM_INPUT),
    });

    expect(requests).toHaveLength(1);
    expect(requests[0]?.params.feeMode).toBe(FeeMode.FROM_INPUT);
  });

  it('rejects a reverse price quote whose fee requires output conversion', () => {
    const requests = buildHandlerRouteAwarePriceRequests({
      chainId: 8453,
      tokens: [baseToken],
      quoteResult: baseSellQuoteResult(FeeMode.FROM_OUTPUT_CONVERT),
    });

    expect(requests).toEqual([]);
  });

  it('does not publish a Base price when the Handler rejects route quality', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: handlerRouteAwarePriceAbi,
        functionName: 'getTokenPricesWithRoutes',
        result: [{
          status: HandlerRouteAwarePriceStatus.QualityRejected,
          priceUsdX18: 0n,
          quoteSpotDeviationBps: 2_400n,
        }],
      }),
    });

    await expect(getHandlerTokenPrices({
      chainId: 8453,
      tokens: [baseToken],
      quoteResult: baseQuoteResult(),
      client: { call },
    })).resolves.toEqual({});
  });

  it('does not call the Base Handler without a matching WETH-anchored route', async () => {
    const call = vi.fn();

    await expect(getHandlerTokenPrices({
      chainId: 8453,
      tokens: [baseToken],
      client: { call },
    })).resolves.toEqual({});
    expect(call).not.toHaveBeenCalled();
  });
});
