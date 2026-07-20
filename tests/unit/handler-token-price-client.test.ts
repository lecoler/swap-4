import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getHandlerAddress } from '../../src/ecosystems/evm/domains/handler/handler-config';
import { handlerPriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-price-abi';
import { clearHandlerPriceRpcProbeStateForTests } from '../../src/ecosystems/evm/domains/handler/handler-price-rpc-probe';
import { HandlerTokenPriceClient } from '../../src/ecosystems/evm/domains/handler/handler-token-price-client';
import { clearHandlerPriceState } from '../../src/ecosystems/evm/domains/handler/handler-prices';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { clearRouteFiQuoteRpcStateForTests } from '../../src/ecosystems/evm/domains/routefi/onchain/quote-rpc-client';
import { clearPublicReadClientCacheForTests } from '../../src/ecosystems/evm/domains/rpc/public-read-client';
import { clearRpcSelectionForTests, setSelectedRpcEndpointsForTests } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';
import { getCommonTokens } from '../../src/ecosystems/evm/domains/tokens/common-tokens';

const token = getCommonTokens(56).find((candidate) => candidate.symbol === 'USDT');
if (!token) throw new Error('BSC common tokens must include USDT');
const routeFiConfig = getRouteFiOnchainConfig(56);
if (!routeFiConfig.enabled) throw new Error('RouteFi must be enabled for Handler price tests');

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

describe('HandlerTokenPriceClient', () => {
  beforeEach(() => {
    clearHandlerPriceState();
    clearRpcSelectionForTests();
    clearPublicReadClientCacheForTests();
    clearRouteFiQuoteRpcStateForTests();
    clearHandlerPriceRpcProbeStateForTests();
    vi.stubGlobal('WebSocket', undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends Handler price as a direct eth_call instead of a single-item Multicall3', async () => {
    const encodedPrices = encodeFunctionResult({
      abi: handlerPriceAbi,
      functionName: 'getTokenPrices',
      result: [1_500_000_000_000_000_000n],
    });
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
    const decoded = decodeFunctionData({ abi: handlerPriceAbi, data: requestBody.params[0].data });
    expect(decoded.args[0]).toEqual({
      quoteEngine: '0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95',
      swapExecutor: '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
    });
  });

  it('retries Handler price on the next endpoint when zero price is caused by a QuoteEngine capability failure', async () => {
    const zeroPrice = encodeFunctionResult({
      abi: handlerPriceAbi,
      functionName: 'getTokenPrices',
      result: [0n],
    });
    const fallbackPrice = encodeFunctionResult({
      abi: handlerPriceAbi,
      functionName: 'getTokenPrices',
      result: [618_000_000_000_000_000n],
    });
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
      return rpcResponse(request, String(url) === firstUrl ? zeroPrice : fallbackPrice);
    }));

    const prices = await new HandlerTokenPriceClient().getTokenPrices(56, [token], {
      [token.address]: 'routefi',
    });

    expect(prices[token.address]).toBe(0.618);
    expect(calls).toEqual([
      { url: firstUrl, to: getHandlerAddress(56) },
      { url: firstUrl, to: routeFiConfig.contracts.quoteEngine },
      { url: secondUrl, to: getHandlerAddress(56) },
    ]);
  });

  it('keeps a legitimate zero price when the same endpoint can execute QuoteEngine', async () => {
    const zeroPrice = encodeFunctionResult({
      abi: handlerPriceAbi,
      functionName: 'getTokenPrices',
      result: [0n],
    });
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
      const request = JSON.parse(String(init?.body)) as { id: number; params: [{ to: string }] };
      urls.push(String(url));
      return rpcResponse(request, request.params[0].to.toLowerCase() === getHandlerAddress(56)?.toLowerCase()
        ? zeroPrice
        : '0x1234');
    }));

    const client = new HandlerTokenPriceClient();
    const prices = await client.getTokenPrices(56, [token], {
      [token.address]: 'routefi',
    });

    expect(prices).toEqual({});
    expect(urls).toEqual([firstUrl, firstUrl]);

    urls.length = 0;
    await expect(client.getTokenPrices(56, [token], {
      [token.address]: 'routefi',
    })).resolves.toEqual({});
    expect(urls).toEqual([firstUrl]);
  });
});
