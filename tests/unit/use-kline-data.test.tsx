import { render, screen, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KLINE_WINDOWS, resetKlineGeckoClientState, type KlineTokenRef } from '../../src/ecosystems/evm/domains/market/kline';
import { useKlineData } from '../../src/ecosystems/evm/domains/market/use-kline-data';

const bnb: KlineTokenRef = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
};

const usdt: KlineTokenRef = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
};

const usdc: KlineTokenRef = {
  chainId: 56,
  address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  symbol: 'USDC',
};

function HookHarness(props: { enabled?: boolean; tokenBase?: KlineTokenRef; tokenQuote?: KlineTokenRef }) {
  const result = useKlineData({
    enabled: props.enabled ?? true,
    chainId: 56,
    tokenBase: props.tokenBase ?? usdt,
    tokenQuote: props.tokenQuote ?? bnb,
    window: KLINE_WINDOWS[0],
  });

  return (
    <div>
      <span data-testid="loading">{String(result.loading)}</span>
      <span data-testid="status">{result.status}</span>
      <span data-testid="error">{result.error}</span>
      <span data-testid="pool">{result.pool?.address ?? ''}</span>
      <span data-testid="close">{result.data[result.data.length - 1]?.close ?? ''}</span>
    </div>
  );
}

function geckoPoolsResponse(poolAddress: string, baseAddress = usdt.address) {
  return new Response(
    JSON.stringify({
      data: [
        {
          attributes: { address: poolAddress },
          relationships: {
            base_token: { data: { id: `bsc_${baseAddress.toLowerCase()}` } },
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
    resetKlineGeckoClientState();
  });

  it('loads GeckoTerminal data without requesting the MuskSwap kline API', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).not.toContain('/api/openapi/kcharts/getChart');
      if (url.includes('/tokens/') && url.includes('/pools')) return geckoPoolsResponse('0x3333333333333333333333333333333333333333');
      return geckoOhlcvResponse(1.8);
    });
    vi.stubGlobal('fetch', fetcher);

    render(<HookHarness />);

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('ready'));
    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(screen.getByTestId('pool').textContent).toBe('0x3333333333333333333333333333333333333333');
    expect(screen.getByTestId('close').textContent).toBe('1.8');
  });

  it('marks a selected pair as not found when GeckoTerminal has no matching pool', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [] }))));

    render(<HookHarness />);

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('not-found'));
    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(screen.getByTestId('error').textContent).toBe('');
    expect(screen.getByTestId('pool').textContent).toBe('');
  });

  it('does not request data when disabled', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);

    render(<HookHarness enabled={false} />);

    expect(fetcher).not.toHaveBeenCalled();
    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(screen.getByTestId('status').textContent).toBe('idle');
  });

  it('keeps stale requests from overwriting the latest pair data', async () => {
    let resolveFirstPools: ((value: Response) => void) | undefined;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input).toLowerCase();
      if (url.includes(`/tokens/${usdt.address.toLowerCase()}/pools`)) {
        return new Promise<Response>((resolve) => {
          resolveFirstPools = resolve;
        });
      }
      if (url.includes(`/tokens/${usdc.address.toLowerCase()}/pools`)) {
        return geckoPoolsResponse('0x4444444444444444444444444444444444444444', usdc.address);
      }
      if (url.includes('/ohlcv/')) return geckoOhlcvResponse(2.2);
      return new Response(JSON.stringify({ data: [] }));
    });
    vi.stubGlobal('fetch', fetcher);

    const view = render(<HookHarness tokenBase={usdt} />);
    view.rerender(<HookHarness tokenBase={usdc} />);

    await waitFor(() => expect(screen.getByTestId('pool').textContent).toBe('0x4444444444444444444444444444444444444444'));
    expect(screen.getByTestId('close').textContent).toBe('2.2');

    await act(async () => {
      resolveFirstPools?.(geckoPoolsResponse('0x3333333333333333333333333333333333333333', usdt.address));
    });

    expect(screen.getByTestId('pool').textContent).toBe('0x4444444444444444444444444444444444444444');
    expect(screen.getByTestId('close').textContent).toBe('2.2');
  });
});
