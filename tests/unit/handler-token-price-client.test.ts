import '../fixtures/legacy-evm-engine';
import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getHandlerAddress } from '../../src/ecosystems/evm/domains/handler/handler-config';
import { handlerLegacyScientificPriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-legacy-scientific-price-abi';
import { clearHandlerRouteFiPriceFallbackStateForTests } from '../../src/ecosystems/evm/domains/handler/handler-routefi-price-fallback';
import { HandlerTokenPriceClient } from '../../src/ecosystems/evm/domains/handler/handler-token-price-client';
import { clearHandlerPriceState } from '../../src/ecosystems/evm/domains/handler/handler-prices';
import { QUOTE_ENGINE_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { clearRouteFiQuoteRpcStateForTests } from '../../src/ecosystems/evm/domains/routefi/onchain/quote-rpc-client';
import { clearPublicReadClientCacheForTests } from '../../src/ecosystems/evm/domains/rpc/public-read-client';
import { clearRpcSelectionForTests, setSelectedRpcEndpointsForTests } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';
import { getCommonTokens } from '../../src/ecosystems/evm/domains/tokens/common-tokens';

const token = getCommonTokens(56).find((candidate) => candidate.symbol === 'USDT');
if (!token) throw new Error('BSC common tokens must include USDT');
const tokenAddress = token.address;
const routeFiConfig = getRouteFiOnchainConfig(56);
if (!routeFiConfig.enabled) throw new Error('RouteFi must be enabled for Handler price tests');
const nativeToken = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000' as const,
  symbol: 'BNB',
  decimals: 18,
};

function encodedRouteFiQuote(
  amountIn = 10_000_000_000_000_000n,
  amountOut = 9_149_514_563_106_796_000n,
  feeAmount = 80_000_000_000_000n,
): `0x${string}` {
  return encodeFunctionResult({
    abi: QUOTE_ENGINE_ABI,
    functionName: 'quoteBestExactInput',
    result: {
      ok: true,
      route: {
        legs: [{
          protocolType: 1,
          venueKey: `0x${'11'.repeat(32)}`,
          adapter: '0x1111111111111111111111111111111111111111',
          tokenIn: '0x2222222222222222222222222222222222222222',
          tokenOut: tokenAddress,
          pool: '0x3333333333333333333333333333333333333333',
          fee: 2_500,
          adapterData: '0x',
          poolHops: 1,
        }],
        poolHopCount: 1,
        routeHash: `0x${'22'.repeat(32)}`,
      },
      amountIn,
      amountOut,
      amountOutMin: amountOut * 99n / 100n,
      requiredAmountIn: 0n,
      maxAmountIn: 0n,
      feeAmount,
      feeToken: nativeToken.address,
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: `0x${'00'.repeat(32)}`,
    },
  });
}

function rpcResponse(request: { id: number }, result: unknown): Response {
  return new Response(JSON.stringify({ id: request.id, jsonrpc: '2.0', result }), { status: 200 });
}

function rpcError(request: { id: number }, data: string): Response {
  return new Response(JSON.stringify({
    id: request.id,
    jsonrpc: '2.0',
    error: { code: 3, message: `execution reverted: ${data}`, data },
  }), { status: 200 });
}

function encodedHandlerPrices(
  prices: readonly { mantissa: bigint; exponent10: number; available?: boolean }[],
): `0x${string}` {
  return encodeFunctionResult({
    abi: handlerLegacyScientificPriceAbi,
    functionName: 'getTokenPricesV2',
    result: prices.map((price) => ({
      status: price.available === false ? 0 : 1,
      source: price.available === false ? 0 : 1,
      priceUsdMantissa: price.mantissa,
      priceUsdExponent10: price.exponent10,
      quoteSpotDeviationBps: 0n,
    })),
  });
}

describe('HandlerTokenPriceClient', () => {
  beforeEach(() => {
    clearHandlerPriceState();
    clearRpcSelectionForTests();
    clearPublicReadClientCacheForTests();
    clearRouteFiQuoteRpcStateForTests();
    clearHandlerRouteFiPriceFallbackStateForTests();
    vi.stubGlobal('WebSocket', undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends Handler price as a direct eth_call instead of a single-item Multicall3', async () => {
    const encodedPrices = encodedHandlerPrices([{ mantissa: 15n, exponent10: -1 }]);
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body));
      const requests = Array.isArray(payload) ? payload : [payload];
      const responses = requests.map((request: { id: number; method: string }) => ({
        id: request.id,
        jsonrpc: '2.0',
        result: request.method === 'eth_chainId' ? '0x38' : request.method === 'eth_blockNumber' ? '0x10' : encodedPrices,
      }));
      return new Response(JSON.stringify(Array.isArray(payload) ? responses : responses[0]), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    setSelectedRpcEndpointsForTests(56, [{
      id: 'handler-price-test',
      chainId: 56,
      kind: 'http',
      source: 'configured',
      label: 'Handler price test',
      url: 'https://handler-price.test',
      batchSupported: false,
    }]);

    const prices = await new HandlerTokenPriceClient().getTokenPrices(56, [token], {
      [token.address]: 'routefi',
    });

    expect(prices[token.address]).toBe(1.5);
    expect(fetchMock).toHaveBeenCalledOnce();
    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(Array.isArray(requestBody)).toBe(false);
    expect(requestBody.method).toBe('eth_call');
    expect(requestBody.params[0].to).toBe(getHandlerAddress(56));
    const decoded = decodeFunctionData({
      abi: handlerLegacyScientificPriceAbi,
      data: requestBody.params[0].data,
    });
    expect(decoded.functionName).toBe('getTokenPricesV2');
    expect(decoded.args[0]).toEqual({
      quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
      swapExecutor: '0x5676367988904FDc749ADC994686Bbb1DB2e2184',
    });
  });

  it('recovers a zero Handler price from direct QuoteEngine failover', async () => {
    const zeroPrice = encodedHandlerPrices([
      { mantissa: 570n, exponent10: 0 },
      { mantissa: 0n, exponent10: 0, available: false },
    ]);
    const firstUrl = 'https://handler-limited.test/';
    const secondUrl = 'https://handler-compatible.test/';
    setSelectedRpcEndpointsForTests(56, [
      {
        id: 'handler-limited',
        chainId: 56,
        kind: 'http',
        source: 'configured',
        label: 'Handler limited',
        url: firstUrl,
        batchSupported: false,
      },
      {
        id: 'handler-compatible',
        chainId: 56,
        kind: 'http',
        source: 'configured',
        label: 'Handler compatible',
        url: secondUrl,
        batchSupported: false,
      },
    ]);
    const calls: Array<{ url: string; to: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as {
        id: number;
        params: [{ to: string }];
      };
      const target = request.params[0].to;
      calls.push({ url: String(url), to: target });
      if (String(url) === firstUrl && target.toLowerCase() === routeFiConfig.contracts.quoteEngine.toLowerCase()) {
        return rpcError(request, '0x');
      }
      return rpcResponse(request, target.toLowerCase() === routeFiConfig.contracts.quoteEngine.toLowerCase()
        ? encodedRouteFiQuote()
        : zeroPrice);
    }));

    const prices = await new HandlerTokenPriceClient().getTokenPrices(56, [nativeToken, token], {
      [nativeToken.address]: 'routefi',
      [token.address]: 'routefi',
    });

    expect(prices[nativeToken.address]).toBe(570);
    expect(prices[token.address]).toBeCloseTo(0.618, 3);
    expect(calls).toEqual([
      { url: firstUrl, to: getHandlerAddress(56) },
      { url: firstUrl, to: routeFiConfig.contracts.quoteEngine },
      { url: secondUrl, to: routeFiConfig.contracts.quoteEngine },
    ]);
  });

  it('uses a direct QuoteEngine price and avoids repeating fallback/reference reads inside the cache window', async () => {
    const zeroPrice = encodedHandlerPrices([
      { mantissa: 0n, exponent10: 0, available: false },
    ]);
    const firstUrl = 'https://handler-no-route.test/';
    const secondUrl = 'https://handler-unused.test/';
    setSelectedRpcEndpointsForTests(56, [
      {
        id: 'handler-no-route',
        chainId: 56,
        kind: 'http',
        source: 'configured',
        label: 'Handler no route',
        url: firstUrl,
        batchSupported: false,
      },
      {
        id: 'handler-unused',
        chainId: 56,
        kind: 'http',
        source: 'configured',
        label: 'Handler unused',
        url: secondUrl,
        batchSupported: false,
      },
    ]);
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { id: number; params: [{ to: string; data: `0x${string}` }] };
      urls.push(String(url));
      if (request.params[0].to.toLowerCase() === routeFiConfig.contracts.quoteEngine.toLowerCase()) {
        return rpcResponse(request, encodedRouteFiQuote());
      }
      const decoded = decodeFunctionData({
        abi: handlerLegacyScientificPriceAbi,
        data: request.params[0].data,
      });
      const handlerToken = decoded.args[1][0]?.token.toLowerCase();
      return rpcResponse(request, handlerToken === nativeToken.address
        ? encodedHandlerPrices([{ mantissa: 570n, exponent10: 0 }])
        : zeroPrice);
    }));

    const client = new HandlerTokenPriceClient();
    const prices = await client.getTokenPrices(56, [token], {
      [token.address]: 'routefi',
    });

    expect(prices[token.address]).toBeCloseTo(0.618, 3);
    expect(urls).toEqual([firstUrl, firstUrl, firstUrl]);

    urls.length = 0;
    await expect(client.getTokenPrices(56, [token], {
      [token.address]: 'routefi',
    })).resolves.toMatchObject({ [token.address]: expect.any(Number) });
    expect(urls).toEqual([firstUrl]);
  });
});
