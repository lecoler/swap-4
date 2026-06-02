import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'preact/test-utils';
import { clearQuoteCache } from '../swap/quote-cache';
import { SwapPage } from '../ui/SwapPage';
import { submitFinalQuote } from '../wallet/transactions';

vi.mock('../wallet/transactions', () => ({
  submitFinalQuote: vi.fn(async () => ({
    swapHash: '0x3333333333333333333333333333333333333333333333333333333333333333',
  })),
}));

const bnb = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const usdt = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const wallet = {
  walletId: 'metamask' as const,
  account: '0x1111111111111111111111111111111111111111' as const,
  chainId: 56,
  provider: {
    request: async <T = unknown>() => '0x1' as T,
  },
};

function createFetchMock() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/v1/client-session')) {
      return new Response(JSON.stringify({ sessionToken: 'session_1' }), { status: 200 });
    }
    if (url.includes('/v1/tokens')) {
      return new Response(JSON.stringify({ tokens: [bnb, usdt] }), { status: 200 });
    }
    if (url.includes('/v1/swap-preview')) {
      const body = JSON.parse(String(init?.body));
      const exactInputAmountOut = body.amountIn ? (BigInt(body.amountIn) * 300n).toString() : undefined;
      return new Response(
        JSON.stringify({
          previewQuoteId: 'pq_1',
          quoteSide: body.quoteSide,
          expectedAmountOut: body.quoteSide === 'EXACT_INPUT' ? exactInputAmountOut : undefined,
          amountOutMin: body.quoteSide === 'EXACT_INPUT' ? exactInputAmountOut : undefined,
          maxAmountIn: body.quoteSide === 'EXACT_OUTPUT' ? '1000000000000000000' : undefined,
          requestedAmountOut: body.quoteSide === 'EXACT_OUTPUT' ? body.amountOut : undefined,
        }),
        { status: 200 },
      );
    }
    if (url.includes('/v1/signed-multihop-quote')) {
      return new Response(
        JSON.stringify({
          finalQuoteId: 'fq_1',
          needApprove: false,
          swapTx: {
            to: '0x2222222222222222222222222222222222222222',
            data: '0x1234',
            value: '1000000000000000000',
          },
        }),
        { status: 200 },
      );
    }
    if (url.includes('/token_security/')) {
      return new Response(
        JSON.stringify({
          result: {
            [usdt.address]: {
              is_honeypot: '1',
              buy_tax: '1%',
              sell_tax: '2%',
            },
          },
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ result: {}, data: { attributes: { token_prices: {} } } }), {
      status: 200,
    });
  });
}

function previewCalls(fetcher: ReturnType<typeof createFetchMock>) {
  return fetcher.mock.calls.filter(([input]) => String(input).includes('/v1/swap-preview'));
}

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('SwapPage quote timing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearQuoteCache();
    vi.mocked(submitFinalQuote).mockClear();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits about 200ms before requesting a preview quote', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await flushEffects();

    expect(screen.getByRole('button', { name: '提交交易' }).textContent).toBe('Swap');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(199);
    });
    expect(previewCalls(fetcher)).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await flushEffects();

    expect(previewCalls(fetcher)).toHaveLength(1);
  });

  it('does not quote invalid amounts', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(previewCalls(fetcher)).toHaveLength(0);
  });

  it('uses exact-output mode when the receive amount is edited', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('期望接收'), { target: { value: '300' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    const request = JSON.parse(String(previewCalls(fetcher)[0][1]?.body));
    expect(request.quoteSide).toBe('EXACT_OUTPUT');
    expect(request.amountOut).toBe('300000000000000000000');
    expect(request.amountIn).toBeUndefined();
  });

  it('estimates the opposite amount while a fresh quote is pending', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();
    expect((screen.getByLabelText('期望接收') as HTMLInputElement).value).toBe('300');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    expect((screen.getByLabelText('期望接收') as HTMLInputElement).value).toBe('600');
    expect(screen.getByRole('button', { name: '提交交易' }).textContent).toBe('Swap');
  });

  it('prefetches a seed quote and uses it for instant local estimates', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    await flushEffects();

    const seedRequest = JSON.parse(String(previewCalls(fetcher)[0][1]?.body));
    expect(seedRequest.amountIn).toBe('100000000000000000');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    expect((screen.getByLabelText('期望接收') as HTMLInputElement).value).toBe('600');
  });

  it('records a submitted trade without confirming critical risk', async () => {
    const fetcher = createFetchMock();
    const onTradeRecorded = vi.fn();
    const confirm = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('confirm', confirm);
    render(
      <SwapPage
        chainId={56}
        wallet={wallet}
        onWalletChange={() => undefined}
        connectWallet={vi.fn()}
        onTradeRecorded={onTradeRecorded}
      />,
    );
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '提交交易' }));
    await flushEffects();

    expect(confirm).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(onTradeRecorded).toHaveBeenCalledWith(
        expect.objectContaining({
          chainId: 56,
          wallet: wallet.account,
          tokenInSymbol: 'BNB',
          tokenOutSymbol: 'USDT',
          txHash: '0x3333333333333333333333333333333333333333333333333333333333333333',
          status: 'submitted',
        }),
      ),
    );
  });
});
