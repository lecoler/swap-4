import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SolanaSwapPage } from '../../src/ecosystems/solana/pages/SolanaSwapPage';
import { getSolanaCommonTokens } from '../../src/ecosystems/solana/domains/token-list';
import {
  resolveStoredSolanaTokenSelection,
  storeSolanaTokenSelection,
} from '../../src/ecosystems/solana/domains/token-selection';
import { writeSolanaCustomTokens } from '../../src/ecosystems/solana/domains/custom-token-writer';
import { clearSolanaPriceCache } from '../../src/ecosystems/solana/domains/price';
import { SOLANA_QUOTE_URL, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';
import type { SolanaToken } from '../../src/ecosystems/solana/domains/types';
import type { ActiveStaticTokenRankingItem } from '../../src/shared/static-data';

const solanaStaticDataMock = vi.hoisted(() => ({
  loadCached: vi.fn(async () => [] as SolanaToken[]),
  refresh: vi.fn(async () => [] as SolanaToken[]),
}));

vi.mock('../../src/ecosystems/solana/domains/static-data', () => ({
  loadCachedSolanaStaticTokens: solanaStaticDataMock.loadCached,
  refreshSolanaStaticTokens: solanaStaticDataMock.refresh,
}));

const tokenRankingRuntimeMock = vi.hoisted(() => ({
  loadCached: vi.fn(async () => [] as ActiveStaticTokenRankingItem[]),
  load: vi.fn(async () => [] as ActiveStaticTokenRankingItem[]),
}));

vi.mock('../../src/shared/static-data/token-ranking-runtime', () => ({
  loadCachedActiveTokenRankings: tokenRankingRuntimeMock.loadCached,
  loadActiveTokenRankings: tokenRankingRuntimeMock.load,
}));

const solanaQuoteRuntimeMock = vi.hoisted(() => ({
  loaded: vi.fn(),
}));

vi.mock('../../src/ecosystems/solana/domains/quote', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/solana/domains/quote')>();
  solanaQuoteRuntimeMock.loaded();
  return actual;
});

vi.mock('../../src/ecosystems/solana/domains/wrap', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/solana/domains/wrap')>();
  const { Transaction } = await import('@solana/web3.js');
  return {
    ...actual,
    createWrapSolTransaction: vi.fn(async () => new Transaction()),
    createUnwrapSolTransaction: vi.fn(async () => new Transaction()),
  };
});

const walletAddress = '11111111111111111111111111111111';
const customToken: SolanaToken = {
  id: 'Custom1111111111111111111111111111111111111',
  mint: 'Custom1111111111111111111111111111111111111',
  symbol: 'CST',
  name: 'Custom Token',
  decimals: 6,
};
const customReceiveToken: SolanaToken = {
  id: 'ReceiveCustom1111111111111111111111111111111',
  mint: 'ReceiveCustom1111111111111111111111111111111',
  symbol: 'RCT',
  name: 'Receive Custom Token',
  decimals: 6,
};

function createConnection() {
  return {
    getBalance: vi.fn(async () => 1_000_000_000),
    getParsedTokenAccountsByOwner: vi.fn(async () => ({ value: [] })),
  };
}

type SolanaSwapPageProps = Parameters<typeof SolanaSwapPage>[0];

function renderSolanaSwapPage(
  connection = createConnection(),
  props: Partial<SolanaSwapPageProps> = {},
) {
  return render(
    <SolanaSwapPage
      walletAddress={walletAddress}
      connection={(props.connection ?? connection) as never}
      themeMode="light"
      onThemeChange={vi.fn()}
      onConnectWallet={vi.fn()}
      onTransaction={vi.fn()}
      {...props}
    />,
  );
}

function solanaSwapPage(
  connection = createConnection(),
  props: Partial<SolanaSwapPageProps> = {},
) {
  return (
    <SolanaSwapPage
      walletAddress={walletAddress}
      connection={(props.connection ?? connection) as never}
      themeMode="light"
      onThemeChange={vi.fn()}
      onConnectWallet={vi.fn()}
      onTransaction={vi.fn()}
      {...props}
    />
  );
}

async function advanceFirstScreenIdle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_200);
    await vi.dynamicImportSettled();
    await Promise.resolve();
  });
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
    clearSolanaPriceCache();
    globalRefreshScheduler.clearTasks();
    solanaStaticDataMock.loadCached.mockReset().mockResolvedValue([]);
    solanaStaticDataMock.refresh.mockReset().mockResolvedValue([]);
    tokenRankingRuntimeMock.loadCached.mockReset().mockResolvedValue([]);
    tokenRankingRuntimeMock.load.mockReset().mockResolvedValue([]);
    solanaQuoteRuntimeMock.loaded.mockClear();
  });

  afterEach(() => {
    globalRefreshScheduler.clearTasks();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('warms the quote runtime on amount intent without starting a quote request', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify(quoteResponse())));
    vi.stubGlobal('fetch', fetcher);
    renderSolanaSwapPage();
    const amountInput = document.querySelector<HTMLInputElement>('input[name="solana-swap-pay-amount"]');

    expect(amountInput).toBeTruthy();
    expect(solanaQuoteRuntimeMock.loaded).not.toHaveBeenCalled();
    fireEvent.pointerDown(amountInput!);
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    expect(solanaQuoteRuntimeMock.loaded).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls.some(([input]) => String(input).startsWith(SOLANA_QUOTE_URL))).toBe(false);
  });

  it('renders the shared banner loading slot above the Solana swap card', async () => {
    vi.useFakeTimers();
    const { container } = renderSolanaSwapPage();

    const layout = container.querySelector('.swap-layout');
    const mainColumn = container.querySelector('.swap-main-column');
    const banner = container.querySelector('.swap-banner-placeholder');
    const slot = container.querySelector('.swap-card-slot');
    expect(banner).toBeTruthy();
    expect(layout?.children[0]).toBe(mainColumn);
    expect(mainColumn?.children[0]).toBe(banner);
    expect(mainColumn?.children[1]).toBe(slot);
    await advanceFirstScreenIdle();
    await waitFor(() => expect(container.querySelector('.swap-banner-placeholder')).toBeNull());
    expect(mainColumn?.children[0]?.classList.contains('swap-banner-empty')).toBe(true);
    expect(mainColumn?.children[1]).toBe(slot);
  });

  it('loads Solana rankings and resets quick purchase to native SOL', async () => {
    vi.useFakeTimers();
    tokenRankingRuntimeMock.load.mockResolvedValue([{
      address: USDT_MINT,
      logoUrl: '/usdt.png',
      symbol: 'USDT',
      status: 'launched',
      description: 'USDT ranking entry',
      visible: true,
    }]);
    renderSolanaSwapPage();

    expect(tokenRankingRuntimeMock.load).not.toHaveBeenCalled();
    await advanceFirstScreenIdle();
    await waitFor(() => expect(tokenRankingRuntimeMock.load).toHaveBeenCalledWith(expect.objectContaining({ chainId: -1 })));
    tokenRankingRuntimeMock.load.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /刷新Musk节目单|Refresh Musk lineup/ }));
    await waitFor(() => expect(tokenRankingRuntimeMock.load).toHaveBeenCalledWith(expect.objectContaining({
      chainId: -1,
      refreshPayload: true,
    })));
    fireEvent.click(await screen.findByRole('button', { name: /Buy USDT now|立即购买 USDT/ }));

    expect(screen.getByRole('button', { name: 'SOL' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'USDT' })).toBeTruthy();
    expect((screen.getByLabelText(/支付|Pay/) as HTMLInputElement).value).toBe('');
  });

  it('refreshes the verified static token list only after opening the Solana selector', async () => {
    solanaStaticDataMock.refresh.mockResolvedValue([{
      id: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      symbol: 'JUP',
      name: 'Jupiter',
      decimals: 6,
    }]);
    renderSolanaSwapPage();

    expect(solanaStaticDataMock.loadCached).not.toHaveBeenCalled();
    expect(solanaStaticDataMock.refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'SOL' }));

    await waitFor(() => expect(solanaStaticDataMock.loadCached).toHaveBeenCalledTimes(1), { timeout: 2_000 });
    await waitFor(() => expect(solanaStaticDataMock.refresh).toHaveBeenCalledTimes(1), { timeout: 2_000 });
    await waitFor(() => expect(screen.getByText('JUP')).toBeTruthy(), { timeout: 2_000 });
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
    await writeSolanaCustomTokens(localStorage, walletAddress, [customToken]);
    const connection = createConnection();
    renderSolanaSwapPage(connection);

    await waitFor(() => expect(connection.getBalance).toHaveBeenCalledTimes(1));

    await act(async () => {
      await Promise.resolve();
    });

    expect(connection.getBalance).toHaveBeenCalledTimes(1);
    expect(connection.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);
  });

  it('restores the last Solana swap token pair before falling back to defaults', async () => {
    const [, wsol] = getSolanaCommonTokens();
    await writeSolanaCustomTokens(localStorage, walletAddress, [customToken]);
    storeSolanaTokenSelection(customToken, wsol, localStorage, walletAddress);
    const connection = createConnection();
    const rendered = renderSolanaSwapPage(connection);

    await waitFor(() => expect(screen.getByRole('button', { name: 'CST' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'WSOL' })).toBeTruthy();
    rendered.unmount();

    localStorage.clear();
    storeSolanaTokenSelection(customToken, customReceiveToken, localStorage, walletAddress);
    const fallbackConnection = createConnection();
    renderSolanaSwapPage(fallbackConnection);

    await waitFor(() => expect(screen.getByRole('button', { name: 'SOL' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'USDT' })).toBeTruthy();
  });

  it('does not overwrite the wallet-scoped token pair while a trusted Solana wallet restores', async () => {
    const [, wsol, , usdc] = getSolanaCommonTokens();
    storeSolanaTokenSelection(usdc, wsol, localStorage, walletAddress);
    const connection = createConnection();
    const commonProps = {
      connection: connection as never,
      themeMode: 'light' as const,
      onThemeChange: vi.fn(),
      onConnectWallet: vi.fn(),
      onTransaction: vi.fn(),
    };
    const rendered = render(<SolanaSwapPage walletAddress={undefined} {...commonProps} />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'SOL' })).toBeTruthy());

    rendered.rerender(<SolanaSwapPage walletAddress={walletAddress} {...commonProps} />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'USDC' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'WSOL' })).toBeTruthy();
    const restored = resolveStoredSolanaTokenSelection(getSolanaCommonTokens(), localStorage, walletAddress);
    expect(restored.payToken?.symbol).toBe('USDC');
    expect(restored.receiveToken?.symbol).toBe('WSOL');
  });

  it('persists Solana token pair changes from the swap panel', () => {
    renderSolanaSwapPage();

    fireEvent.click(screen.getByRole('button', { name: /Switch tokens|切换代币/ }));

    const restored = resolveStoredSolanaTokenSelection(getSolanaCommonTokens(), localStorage, walletAddress);
    expect(restored.payToken?.symbol).toBe('USDT');
    expect(restored.receiveToken?.symbol).toBe('SOL');
  });

  it('auto-fills and locks the full WSOL balance when unwrapping to SOL', async () => {
    const [sol, wsol] = getSolanaCommonTokens();
    storeSolanaTokenSelection(wsol, sol, localStorage, walletAddress);
    const connection = {
      ...createConnection(),
      getParsedTokenAccountsByOwner: vi.fn(async () => ({
        value: [{
          account: {
            data: {
              parsed: {
                info: {
                  mint: WSOL_MINT,
                  tokenAmount: { amount: '123456789', decimals: 9 },
                },
              },
            },
          },
        }],
      })),
    };
    renderSolanaSwapPage(connection as never);

    const payInput = document.querySelector<HTMLInputElement>('input[name="solana-swap-pay-amount"]');
    const receiveInput = document.querySelector<HTMLInputElement>('input[name="solana-swap-receive-amount"]');
    expect(payInput).toBeTruthy();
    expect(receiveInput).toBeTruthy();

    await waitFor(() => expect(payInput!.value).toBe('0.123456789'));
    expect(receiveInput!.value).toBe('0.123456789');
    expect(payInput!.readOnly).toBe(true);
    expect(screen.getByText(/full WSOL balance|全额兑换当前 WSOL 余额/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'MAX' })).toBeNull();
  });

  it('refreshes Solana quotes every 1.5s after the debounced first quote', async () => {
    vi.useFakeTimers();
    let quoteCallCount = 0;
    let resolveRefresh: (() => void) | undefined;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/price/v3')) {
        return new Response(JSON.stringify({
          [WSOL_MINT]: { usdPrice: 150 },
          [USDT_MINT]: { usdPrice: 1 },
        }));
      }
      quoteCallCount += 1;
      if (quoteCallCount === 1) return new Response(JSON.stringify(quoteResponse()));
      return new Promise<Response>((resolve) => {
        resolveRefresh = () => resolve(new Response(JSON.stringify(quoteResponse('151000000'))));
      });
    });
    const quoteCalls = () => fetcher.mock.calls.filter(([input]) => String(input).startsWith(SOLANA_QUOTE_URL));
    vi.stubGlobal('fetch', fetcher);
    renderSolanaSwapPage();

    const amountInput = document.querySelector<HTMLInputElement>('input[name="solana-swap-pay-amount"]');
    expect(amountInput).toBeTruthy();
    fireEvent.input(amountInput!, { target: { value: '1' } });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(349);
    });
    expect(quoteCalls()).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(quoteCalls()).toHaveLength(1);
    expect(document.querySelector<HTMLInputElement>('input[name="solana-swap-receive-amount"]')?.value).toBe('150');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1149);
    });
    expect(quoteCalls()).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(quoteCalls()).toHaveLength(2);
    expect(document.querySelector('.amount-refresh-loading .loading-inline')).toBeTruthy();

    expect(resolveRefresh).toBeTypeOf('function');
  });

  it('disables the submit button while finding the initial best route', async () => {
    vi.useFakeTimers();
    let resolveQuote: ((response: Response) => void) | undefined;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/price/v3')) return new Response(JSON.stringify({}));
      return new Promise<Response>((resolve) => {
        resolveQuote = resolve;
      });
    }));
    renderSolanaSwapPage();

    const amountInput = document.querySelector<HTMLInputElement>('input[name="solana-swap-pay-amount"]');
    fireEvent.input(amountInput!, { target: { value: '1' } });

    const submitButton = document.querySelector<HTMLButtonElement>('.swap-cta');
    expect(submitButton?.textContent).toContain('正在寻找最优交易路径');
    expect(submitButton?.disabled).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
      resolveQuote?.(new Response(JSON.stringify(quoteResponse())));
      await Promise.resolve();
    });
  });

  it('keeps an over-precision Solana draft editable and blocks submission', async () => {
    renderSolanaSwapPage();
    const amountInput = document.querySelector<HTMLInputElement>('input[name="solana-swap-pay-amount"]');
    expect(amountInput).toBeTruthy();

    fireEvent.input(amountInput!, { target: { value: '0.1234567890' } });

    await waitFor(() => expect(amountInput!.value).toBe('0.1234567890'));
    expect(screen.getByText('最多支持 9 位小数')).toBeTruthy();
    const submitButton = document.querySelector<HTMLButtonElement>('.swap-cta');
    expect(submitButton?.textContent).toContain('输入金额');
    expect(submitButton?.disabled).toBe(true);

    fireEvent.input(amountInput!, { target: { value: '0.123456789' } });

    await waitFor(() => expect(amountInput!.value).toBe('0.123456789'));
    expect(screen.queryByText('最多支持 9 位小数')).toBeNull();
  });

  it('loads Jupiter Price v3 values for positive Solana swap amounts', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/price/v3')) {
        return new Response(JSON.stringify({
          [WSOL_MINT]: { usdPrice: 150 },
          [USDT_MINT]: { usdPrice: 1 },
        }));
      }
      return new Response(JSON.stringify(quoteResponse()));
    });
    vi.stubGlobal('fetch', fetcher);
    renderSolanaSwapPage();

    const amountInput = document.querySelector<HTMLInputElement>('input[name="solana-swap-pay-amount"]');
    expect(amountInput).toBeTruthy();
    fireEvent.input(amountInput!, { target: { value: '1' } });

    await waitFor(() => {
      expect(Array.from(document.querySelectorAll('.amount-usd')).some((node) => node.textContent === '$150')).toBe(true);
    });
    expect(fetcher.mock.calls.some(([input]) => String(input).includes('/price/v3'))).toBe(true);
  });

  it('forces a balance refresh after Solana transactions bypassing the first-screen dedupe cache', async () => {
    const connection = {
      getBalance: vi.fn()
        .mockResolvedValueOnce(1_000_000_000)
        .mockResolvedValue(900_000_000),
      getParsedTokenAccountsByOwner: vi.fn(async () => ({ value: [] })),
      getAccountInfo: vi.fn(async () => null),
      getLatestBlockhash: vi.fn(async () => ({
        blockhash: '11111111111111111111111111111111',
        lastValidBlockHeight: 1,
      })),
      getSignatureStatuses: vi.fn(async () => ({
        value: [{ err: null, confirmationStatus: 'confirmed' }],
      })),
    };
    let resolveSignature: (value: { signature: string }) => void;
    const signaturePromise = new Promise<{ signature: string }>((resolve) => {
      resolveSignature = resolve;
    });
    const provider = {
      signAndSendTransaction: vi.fn(() => signaturePromise),
    };
    const onTransaction = vi.fn();

    renderSolanaSwapPage(connection, { provider, onTransaction });

    await waitFor(() => expect(screen.getByLabelText(/^(余额|Balance) 1$/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const wrappedSolButtons = await screen.findAllByRole('button', { name: /WSOL/ });
    fireEvent.click(wrappedSolButtons[0]);

    const amountInput = document.querySelector<HTMLInputElement>('input[name="solana-swap-pay-amount"]');
    expect(amountInput).toBeTruthy();
    fireEvent.input(amountInput!, { target: { value: '0.1' } });
    await waitFor(() => expect((document.querySelector('.swap-cta') as HTMLButtonElement | null)?.disabled).toBe(false));
    const submitButton = document.querySelector('.swap-cta') as HTMLButtonElement;
    fireEvent.click(submitButton);
    fireEvent.click(submitButton);

    await waitFor(() => expect(provider.signAndSendTransaction).toHaveBeenCalledTimes(1));
    await waitFor(() => expect((document.querySelector('.swap-cta') as HTMLButtonElement | null)?.disabled).toBe(true));
    expect(document.querySelector('.swap-cta')?.getAttribute('aria-busy')).toBe('true');
    expect(onTransaction).not.toHaveBeenCalled();

    resolveSignature!({ signature: 'wrap-signature' });
    await waitFor(() => expect(connection.getBalance).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByLabelText(/^(余额|Balance) 0\.9$/)).toBeTruthy());
    expect(onTransaction.mock.calls.map(([input]) => input.status)).toEqual(['submitted', 'success']);
  });
});
