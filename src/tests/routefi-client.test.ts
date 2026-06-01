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

  it('passes abort signals to preview requests', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ previewQuoteId: 'pq_1', quoteSide: 'EXACT_INPUT' }), {
        status: 200,
      }),
    );
    const controller = new AbortController();
    const client = new RouteFiClient('https://api.example.com', fetcher);

    await client.previewSwap(
      {
        chainId: 1,
        tokenIn: '0x0000000000000000000000000000000000000000',
        tokenOut: '0x1111111111111111111111111111111111111111',
        amountIn: '1',
        quoteSide: 'EXACT_INPUT',
        slippageBps: 50,
        feeMode: 'FROM_INPUT',
      },
      { signal: controller.signal },
    );

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.example.com/v1/swap-preview',
      expect.objectContaining({ signal: controller.signal }),
    );
  });

  it('does not wrap aborted requests as backend errors', async () => {
    const abortError = new DOMException('The operation was aborted.', 'AbortError');
    const fetcher = vi.fn().mockRejectedValue(abortError);
    const client = new RouteFiClient('https://api.example.com', fetcher);

    await expect(
      client.previewSwap(
        {
          chainId: 1,
          tokenIn: '0x0000000000000000000000000000000000000000',
          tokenOut: '0x1111111111111111111111111111111111111111',
          amountIn: '1',
          quoteSide: 'EXACT_INPUT',
          slippageBps: 50,
          feeMode: 'FROM_INPUT',
        },
        { signal: new AbortController().signal },
      ),
    ).rejects.toBe(abortError);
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

  it('extracts nested backend error messages', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'QUOTE_CALL_FAILED',
            message: 'feeBps quote failed: NO_RPC_PROVIDER_AVAILABLE',
          },
        }),
        { status: 400 },
      ),
    );
    const client = new RouteFiClient('https://api.example.com', fetcher);

    await expect(
      client.previewSwap({
        chainId: 56,
        tokenIn: '0x0000000000000000000000000000000000000000',
        tokenOut: '0x55d398326f99059ff775485246999027b3197955',
        amountIn: '1000000000000000000',
        quoteSide: 'EXACT_INPUT',
        slippageBps: 50,
        feeMode: 'FROM_INPUT',
      }),
    ).rejects.toMatchObject({
      message: 'feeBps quote failed: NO_RPC_PROVIDER_AVAILABLE',
      code: 'QUOTE_CALL_FAILED',
    });
  });

  it('normalizes wrapped token responses from the backend', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          tokens: [
            {
              address: '0x0000000000000000000000000000000000000000',
              symbol: 'BNB',
              decimals: 18,
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const client = new RouteFiClient('https://api.example.com', fetcher);

    await expect(client.getTokens(56)).resolves.toEqual([
      {
        chainId: 56,
        address: '0x0000000000000000000000000000000000000000',
        symbol: 'BNB',
        name: 'BNB',
        decimals: 18,
      },
    ]);
  });

  it('creates a client session with chain id', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ sessionToken: 'session_1' }), { status: 200 }),
    );
    const client = new RouteFiClient('https://api.example.com', fetcher);

    await client.createClientSession({ chainId: 56 });

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.example.com/v1/client-session',
      expect.objectContaining({
        body: JSON.stringify({ chainId: 56 }),
      }),
    );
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
