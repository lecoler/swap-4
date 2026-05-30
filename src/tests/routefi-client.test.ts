import { describe, expect, it, vi } from 'vitest';
import { RouteFiClient } from '../routefi/client';
import { RouteFiError } from '../routefi/errors';

describe('RouteFiClient', () => {
  it('posts preview requests to the backend', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ previewQuoteId: 'pq_1', quoteSide: 'EXACT_INPUT' }), {
        status: 200,
      }),
    );
    const client = new RouteFiClient('https://api.example.com', fetcher);

    const result = await client.previewSwap({
      chainId: 1,
      tokenIn: '0x0000000000000000000000000000000000000000',
      tokenOut: '0x1111111111111111111111111111111111111111',
      amountIn: '1',
      quoteSide: 'EXACT_INPUT',
      slippageBps: 50,
      feeMode: 'FROM_INPUT',
    });

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.example.com/v1/swap-preview',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(result.previewQuoteId).toBe('pq_1');
  });

  it('maps backend errors to RouteFiError', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'NO_ROUTE', message: 'No route' }), {
        status: 400,
      }),
    );
    const client = new RouteFiClient('https://api.example.com', fetcher);

    await expect(client.getTokens(1)).rejects.toBeInstanceOf(RouteFiError);
  });

  it('sends the RouteFi session header after session is set', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ previewQuoteId: 'pq_1', quoteSide: 'EXACT_INPUT' }), {
        status: 200,
      }),
    );
    const client = new RouteFiClient('https://api.example.com', fetcher);
    client.setSessionToken('session_1');

    await client.previewSwap({
      chainId: 1,
      tokenIn: '0x0000000000000000000000000000000000000000',
      tokenOut: '0x1111111111111111111111111111111111111111',
      amountIn: '1',
      quoteSide: 'EXACT_INPUT',
      slippageBps: 50,
      feeMode: 'FROM_INPUT',
    });

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.example.com/v1/swap-preview',
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-RouteFi-Session': 'session_1' }),
      }),
    );
  });
});
