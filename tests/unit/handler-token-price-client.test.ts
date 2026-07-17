import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getHandlerAddress } from '../../src/ecosystems/evm/domains/handler/handler-config';
import { handlerPriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-price-abi';
import { HandlerTokenPriceClient } from '../../src/ecosystems/evm/domains/handler/handler-token-price-client';
import { clearHandlerPriceState } from '../../src/ecosystems/evm/domains/handler/handler-prices';
import { clearPublicReadClientCacheForTests } from '../../src/ecosystems/evm/domains/rpc/public-read-client';
import { clearRpcSelectionForTests, setSelectedRpcEndpointsForTests } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';
import { getCommonTokens } from '../../src/ecosystems/evm/domains/tokens/common-tokens';

const token = getCommonTokens(56).find((candidate) => candidate.symbol === 'USDT');
if (!token) throw new Error('BSC common tokens must include USDT');

describe('HandlerTokenPriceClient', () => {
  beforeEach(() => {
    clearHandlerPriceState();
    clearRpcSelectionForTests();
    clearPublicReadClientCacheForTests();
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
      quoteEngine: '0x6B95E50F280E60bd7B8547DAc0777C75DcF388E0',
      swapExecutor: '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
    });
  });
});
