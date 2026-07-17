import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handlerPriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-price-abi';
import { clearHandlerPriceState, buildHandlerPriceRequests, getHandlerTokenPrices } from '../../src/ecosystems/evm/domains/handler/handler-prices';
import { HandlerPriceKind } from '../../src/ecosystems/evm/domains/handler/handler-types';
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
      quoteEngine: '0x6B95E50F280E60bd7B8547DAc0777C75DcF388E0',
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
});
