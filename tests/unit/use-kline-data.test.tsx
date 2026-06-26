import { render, screen, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KLINE_WINDOWS } from '../../src/domains/market/kline';
import { useKlineData } from '../../src/domains/market/use-kline-data';
import type { Token } from '../../src/domains/routefi/types';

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

function HookHarness(props: {
  enabled?: boolean;
  poolAddress?: `0x${string}`;
  tokenBase?: Token;
  tokenQuote?: Token;
}) {
  const result = useKlineData({
    enabled: props.enabled ?? true,
    chainId: 56,
    poolAddress: props.poolAddress,
    tokenBase: props.tokenBase ?? usdt,
    tokenQuote: props.tokenQuote ?? bnb,
    window: KLINE_WINDOWS[0],
  });

  return (
    <div>
      <span data-testid="loading">{String(result.loading)}</span>
      <span data-testid="error">{result.error}</span>
      <span data-testid="pool">{result.pool?.address ?? ''}</span>
      <span data-testid="close">{result.data[result.data.length - 1]?.close ?? ''}</span>
    </div>
  );
}

function geckoPoolsResponse(poolAddress: string) {
  return new Response(
    JSON.stringify({
      data: [
        {
          attributes: { address: poolAddress },
          relationships: {
            base_token: { data: { id: `bsc_${usdt.address.toLowerCase()}` } },
            quote_token: { data: { id: 'bsc_0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' } },
          },
        },
      ],
    }),
  );
}

function geckoOhlcvResponse(close: number) {
  return new Response(
    JSON.stringify({
      data: {
        attributes: {
          ohlcv_list: [[1, 1, close, 0.9, close, 8]],
        },
      },
    }),
  );
}

describe('useKlineData', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads kline data from explicit pool address first', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL) =>
      new Response(
        JSON.stringify({
          code: 200,
          data: [{ timestamp: 1, O: '1', C: '1.2', L: '0.9', H: '1.3', volume: '8' }],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetcher);

    // 流动性页面已有池地址时，应优先读取自有 K 线接口，不依赖 Swap 报价路线。
    render(<HookHarness poolAddress="0x2222222222222222222222222222222222222222" />);

    await waitFor(() => expect(screen.getByTestId('close').textContent).toBe('1.2'));
    expect(String(fetcher.mock.calls[0]?.[0])).toContain('/api/openapi/kcharts/getChart');
    expect(String(fetcher.mock.calls[0]?.[0])).toContain('pool=0x2222222222222222222222222222222222222222');
  });

  it('falls back to GeckoTerminal when the primary kline request fails', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/openapi/kcharts/getChart')) {
        return new Response(JSON.stringify({ code: 500, data: [] }), { status: 500 });
      }
      if (url.includes('/tokens/') && url.includes('/pools')) {
        return geckoPoolsResponse('0x3333333333333333333333333333333333333333');
      }
      return geckoOhlcvResponse(1.8);
    });
    vi.stubGlobal('fetch', fetcher);

    render(<HookHarness poolAddress="0x2222222222222222222222222222222222222222" />);

    await waitFor(() => expect(screen.getByTestId('pool').textContent).toBe('0x3333333333333333333333333333333333333333'));
    expect(screen.getByTestId('close').textContent).toBe('1.8');
  });

  it('does not request data when disabled', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);

    render(<HookHarness enabled={false} poolAddress="0x2222222222222222222222222222222222222222" />);

    expect(fetcher).not.toHaveBeenCalled();
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });

  it('keeps stale requests from overwriting the latest pair data', async () => {
    let resolveFirst: ((value: Response) => void) | undefined;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('pool=0x1111111111111111111111111111111111111111')) {
        return new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return new Response(
        JSON.stringify({
          code: 200,
          data: [{ timestamp: 2, O: '2', C: '2.2', L: '1.9', H: '2.3', volume: '8' }],
        }),
      );
    });
    vi.stubGlobal('fetch', fetcher);

    const view = render(<HookHarness poolAddress="0x1111111111111111111111111111111111111111" />);
    view.rerender(<HookHarness poolAddress="0x2222222222222222222222222222222222222222" />);

    await waitFor(() => expect(screen.getByTestId('close').textContent).toBe('2.2'));

    await act(async () => {
      resolveFirst?.(
        new Response(
          JSON.stringify({
            code: 200,
            data: [{ timestamp: 1, O: '1', C: '1.1', L: '0.9', H: '1.2', volume: '8' }],
          }),
        ),
      );
    });

    expect(screen.getByTestId('close').textContent).toBe('2.2');
  });
});
