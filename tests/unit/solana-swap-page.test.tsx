import { fireEvent, render, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SolanaSwapPage } from '../../src/ecosystems/solana/pages/SolanaSwapPage';
import { writeSolanaCustomTokens } from '../../src/ecosystems/solana/domains/tokens';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';

const walletAddress = '11111111111111111111111111111111';

function createConnection() {
  return {
    getBalance: vi.fn(async () => 1_000_000_000),
    getParsedTokenAccountsByOwner: vi.fn(async () => ({ value: [] })),
  };
}

function renderSolanaSwapPage(connection = createConnection()) {
  return render(
    <SolanaSwapPage
      walletAddress={walletAddress}
      connection={connection as never}
      themeMode="light"
      onThemeChange={vi.fn()}
      onConnectWallet={vi.fn()}
      onTransaction={vi.fn()}
    />,
  );
}

function solanaSwapPage(connection = createConnection()) {
  return (
    <SolanaSwapPage
      walletAddress={walletAddress}
      connection={connection as never}
      themeMode="light"
      onThemeChange={vi.fn()}
      onConnectWallet={vi.fn()}
      onTransaction={vi.fn()}
    />
  );
}

function quoteResponse(outputAmount = '150000000') {
  return {
    inputMint: 'So11111111111111111111111111111111111111112',
    outputMint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoBFn8n1exd2zRLpD4Q',
    inAmount: '1000000000',
    outAmount: outputAmount,
    otherAmountThreshold: '149000000',
    priceImpactPct: '0.1',
    swapUsdValue: '150',
    routePlan: [{ percent: 100 }],
  };
}

describe('SolanaSwapPage', () => {
  beforeEach(() => {
    localStorage.clear();
    globalRefreshScheduler.clearTasks();
  });

  afterEach(() => {
    globalRefreshScheduler.clearTasks();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not repeat first-screen balance RPC reads when custom token restore is unchanged', async () => {
    const connection = createConnection();
    renderSolanaSwapPage(connection);

    await waitFor(() => expect(connection.getBalance).toHaveBeenCalledTimes(1));
    expect(connection.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);

    await act(async () => {
      await Promise.resolve();
    });

    expect(connection.getBalance).toHaveBeenCalledTimes(1);
    expect(connection.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);
  });

  it('dedupes concurrent first-screen balance RPC reads for the same wallet and token set', async () => {
    const connection = createConnection();
    render(
      <>
        {solanaSwapPage(connection)}
        {solanaSwapPage(connection)}
      </>,
    );

    await waitFor(() => expect(connection.getBalance).toHaveBeenCalledTimes(1));
    expect(connection.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);
  });

  it('waits for stored custom token restore before the first balance RPC read', async () => {
    writeSolanaCustomTokens(localStorage, walletAddress, [{
      id: 'Custom1111111111111111111111111111111111111',
      mint: 'Custom1111111111111111111111111111111111111',
      symbol: 'CST',
      name: 'Custom Token',
      decimals: 6,
    }]);
    const connection = createConnection();
    renderSolanaSwapPage(connection);

    await waitFor(() => expect(connection.getBalance).toHaveBeenCalledTimes(1));

    await act(async () => {
      await Promise.resolve();
    });

    expect(connection.getBalance).toHaveBeenCalledTimes(1);
    expect(connection.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);
  });

  it('refreshes Solana quotes every 1.5s after the debounced first quote', async () => {
    vi.useFakeTimers();
    let callCount = 0;
    let resolveRefresh: (() => void) | undefined;
    const fetcher = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) return new Response(JSON.stringify(quoteResponse()));
      return new Promise<Response>((resolve) => {
        resolveRefresh = () => resolve(new Response(JSON.stringify(quoteResponse('151000000'))));
      });
    });
    vi.stubGlobal('fetch', fetcher);
    renderSolanaSwapPage();

    const amountInput = document.querySelector<HTMLInputElement>('input[name="solana-swap-pay-amount"]');
    expect(amountInput).toBeTruthy();
    fireEvent.input(amountInput!, { target: { value: '1' } });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(349);
    });
    expect(fetcher).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1149);
    });
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(document.querySelector('.amount-refresh-loading .loading-inline')).toBeTruthy();

    expect(resolveRefresh).toBeTypeOf('function');
  });
});
