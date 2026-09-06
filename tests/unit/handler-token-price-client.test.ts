import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getHandlerAddress } from '../../src/ecosystems/evm/domains/handler/handler-config';
import { clearHandlerPriceState } from '../../src/ecosystems/evm/domains/handler/handler-prices';
import { clearHandlerRouteFiPriceFallbackStateForTests } from '../../src/ecosystems/evm/domains/handler/handler-routefi-price-fallback';
import { handlerScientificPriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-scientific-price-abi';
import { HandlerTokenPriceClient } from '../../src/ecosystems/evm/domains/handler/handler-token-price-client';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { clearRouteFiQuoteRpcStateForTests } from '../../src/ecosystems/evm/domains/routefi/onchain/quote-rpc-client';
import { clearPublicReadClientCacheForTests } from '../../src/ecosystems/evm/domains/rpc/public-read-client';
import { clearRpcSelectionForTests, setSelectedRpcEndpointsForTests } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';
import { getCommonTokens } from '../../src/ecosystems/evm/domains/tokens/common-tokens';

const token = getCommonTokens(8453).find((candidate) => candidate.symbol === 'USDC');
if (!token) throw new Error('Base common tokens must include USDC');
const routeFiConfig = getRouteFiOnchainConfig(8453);
if (!routeFiConfig.enabled) throw new Error('RouteFi must be enabled for Handler price tests');
const nativeToken = {
  chainId: 8453,
  address: '0x0000000000000000000000000000000000000000' as const,
  symbol: 'ETH',
  decimals: 18,
};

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
    abi: handlerScientificPriceAbi,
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
        result: request.method === 'eth_chainId' ? '0x2105' : request.method === 'eth_blockNumber' ? '0x10' : encodedPrices,
      }));
      return new Response(JSON.stringify(Array.isArray(payload) ? responses : responses[0]), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    setSelectedRpcEndpointsForTests(8453, [{
      id: 'handler-price-test',
      chainId: 8453,
      kind: 'http',
      source: 'configured',
      label: 'Handler price test',
      url: 'https://handler-price.test',
      batchSupported: false,
    }]);

    const prices = await new HandlerTokenPriceClient().getTokenPrices(8453, [token], {
      [token.address.toLowerCase()]: 'routefi',
    });

    expect(prices[token.address.toLowerCase()]).toBe(1.5);
    expect(fetchMock).toHaveBeenCalledOnce();
    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(Array.isArray(requestBody)).toBe(false);
    expect(requestBody.method).toBe('eth_call');
    expect(requestBody.params[0].to).toBe(getHandlerAddress(8453));
    const decoded = decodeFunctionData({
      abi: handlerScientificPriceAbi,
      data: requestBody.params[0].data,
    });
    expect(decoded.functionName).toBe('getTokenPricesV2');
    expect(decoded.args[0]).toBe(routeFiConfig.contracts.quoteEngine);
    expect(decoded.args[1]).toEqual([token.address]);
  });

  it('leaves an unavailable Handler price absent without synthesizing a quote', async () => {
    setSelectedRpcEndpointsForTests(8453, [{ id: 'direct', chainId: 8453, kind: 'http', source: 'configured', label: 'Direct', url: 'https://handler.test/', batchSupported: false }]);
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      return rpcResponse(request, encodedHandlerPrices([
        { mantissa: 570n, exponent10: 0 },
        { mantissa: 0n, exponent10: 0, available: false },
      ]));
    });
    vi.stubGlobal('fetch', fetchMock);
    const prices = await new HandlerTokenPriceClient().getTokenPrices(8453, [nativeToken, token]);
    expect(prices[nativeToken.address]).toBe(570);
    expect(prices[token.address.toLowerCase()]).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledOnce();
    const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(request.params[0].to).toBe(getHandlerAddress(8453));
  });

  it('fails over a rejected Handler read to another RPC endpoint', async () => {
    const urls = ['https://handler-limited.test/', 'https://handler-compatible.test/'];
    setSelectedRpcEndpointsForTests(8453, urls.map((url, i) => ({ id: String(i), chainId: 8453, kind: 'http', source: 'configured', label: String(i), url, batchSupported: false })));
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      calls.push(String(url));
      expect(request.params[0].to).toBe(getHandlerAddress(8453));
      return String(url) === urls[0] ? rpcError(request, '0x') : rpcResponse(request, encodedHandlerPrices([{ mantissa: 15n, exponent10: -1 }]));
    }));
    const prices = await new HandlerTokenPriceClient().getTokenPrices(8453, [token]);
    expect(prices[token.address.toLowerCase()]).toBe(1.5);
    expect(calls).toEqual(urls);
  });
});
