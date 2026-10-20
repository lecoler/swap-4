import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../src/shared/i18n';
import { TransactionRecordsPage } from '../../src/shared/transaction-records/TransactionRecordsPage';
import type {
  TransactionRecordPageResult,
  TransactionRecordStatistics,
  TransactionRecordsClient,
} from '../../src/shared/transaction-records/types';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

function clientWith(
  getStatistics: TransactionRecordsClient['getStatistics'],
  getPage: TransactionRecordsClient['getPage'],
): TransactionRecordsClient {
  return { getStatistics, getPage };
}

const statistics: TransactionRecordStatistics = {
  quantity: '16435.316100',
  rank: '149723.9',
};

const swapPage: TransactionRecordPageResult = {
  total: 1,
  rows: [{
    hash: '0xswap',
    time: '2026-07-13 12:00:00',
    outSymbol: 'DOG',
    outQuantity: '154000',
    inSymbol: 'WBNB',
    inQuantity: '0.01',
  }],
};

const groupedSwapPage: TransactionRecordPageResult = {
  total: 2,
  rows: [
    {
      hash: '0xaaa',
      time: '2026-07-13 12:00:00',
      outSymbol: 'AAA',
      outQuantity: '0.1',
      inSymbol: 'USDT',
      inQuantity: '0.001',
    },
    {
      hash: '0xbbb',
      time: '2026-07-13 12:00:00',
      outSymbol: 'BBB',
      outQuantity: '0.2',
      inSymbol: 'USDT',
      inQuantity: '0.002',
    },
  ],
};

beforeEach(() => {
  setLocale('en-US', { setItem: () => undefined });
});

afterEach(() => {
  cleanup();
  setLocale('zh-CN', { setItem: () => undefined });
  vi.restoreAllMocks();
});

describe('TransactionRecordsPage', () => {
  it('defaults to empty data without HTTP during migration, including wallet and chain changes', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('HTTP must remain paused'));
    const onConnectWallet = vi.fn();
    const view = render(<TransactionRecordsPage chainId={56} onConnectWallet={onConnectWallet} />);
    expect(screen.getByRole('button', { name: 'Connect Wallet' })).toBeTruthy();

    for (const props of [
      { chainId: 56, walletAddress: '0xabc' },
      { chainId: 56, walletAddress: '0xdef' },
      { chainId: -1, walletAddress: 'solana-wallet' },
    ]) {
      await act(async () => {
        view.rerender(<TransactionRecordsPage {...props} onConnectWallet={onConnectWallet} />);
      });
      expect(await screen.findByText('No transaction records')).toBeTruthy();
      const overview = document.querySelector('.transaction-records-overview') as HTMLElement;
      expect(within(overview).getAllByText('--')).toHaveLength(2);
      expect(screen.getByText('Page 1 of 1')).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByRole('status', { name: 'Loading statistics' })).toBeNull();
      expect(screen.queryByRole('status', { name: 'Loading transaction records' })).toBeNull();
      expect(screen.queryByText('Failed to load points and ranking.')).toBeNull();
      expect(screen.queryByText('Failed to load transaction records.')).toBeNull();
      expect(fetcher).not.toHaveBeenCalled();
    }
  });

  it('prompts a disconnected user without requesting private records', () => {
    const getStatistics = vi.fn<TransactionRecordsClient['getStatistics']>();
    const getPage = vi.fn<TransactionRecordsClient['getPage']>();
    const onConnectWallet = vi.fn();

    const { container } = render(
      <TransactionRecordsPage
        chainId={56}
        onConnectWallet={onConnectWallet}
        client={clientWith(getStatistics, getPage)}
      />,
    );

    const region = screen.getByRole('region', { name: 'Transaction records' });
    expect(region.getAttribute('data-chain-id')).toBe('56');
    expect(within(region).getByRole('heading', { level: 1, name: 'Transaction records' }).classList.contains('sr-only')).toBe(true);
    expect(screen.getByText('Connect your wallet to view points and transaction records.')).toBeTruthy();
    const connect = screen.getByRole('button', { name: 'Connect Wallet' });
    expect(container.querySelector('.app-button')).toBe(connect);

    fireEvent.click(connect);

    expect(onConnectWallet).toHaveBeenCalledOnce();
    expect(getStatistics).not.toHaveBeenCalled();
    expect(getPage).not.toHaveBeenCalled();
  });

  it('starts statistics and page one together, then renders formatted summaries and semantic rows', async () => {
    const pendingStatistics = deferred<TransactionRecordStatistics>();
    const pendingPage = deferred<TransactionRecordPageResult>();
    const getStatistics = vi.fn<TransactionRecordsClient['getStatistics']>(() => pendingStatistics.promise);
    const getPage = vi.fn<TransactionRecordsClient['getPage']>(() => pendingPage.promise);

    render(
      <TransactionRecordsPage
        chainId={56}
        walletAddress="0xabc"
        onConnectWallet={vi.fn()}
        client={clientWith(getStatistics, getPage)}
      />,
    );

    expect(getStatistics).toHaveBeenCalledOnce();
    expect(getPage).toHaveBeenCalledOnce();
    expect(getStatistics).toHaveBeenCalledWith({
      chainId: 56,
      address: '0xabc',
      signal: expect.any(AbortSignal),
    });
    expect(getPage).toHaveBeenCalledWith({
      chainId: 56,
      address: '0xabc',
      page: 1,
      signal: expect.any(AbortSignal),
    });
    expect(screen.getByRole('status', { name: 'Loading statistics' })).toBeTruthy();
    const recordsLoading = screen.getByRole('status', { name: 'Loading transaction records' });
    expect(recordsLoading.querySelectorAll('.transaction-records-skeleton-row')).toHaveLength(10);

    await act(async () => {
      pendingStatistics.resolve(statistics);
      pendingPage.resolve(groupedSwapPage);
      await Promise.all([pendingStatistics.promise, pendingPage.promise]);
    });

    expect(screen.getByText('16435.3161')).toBeTruthy();
    expect(screen.getByText('149723')).toBeTruthy();
    const overview = document.querySelector('.transaction-records-overview');
    expect(overview?.tagName).toBe('DL');
    expect(within(overview as HTMLElement).getByText('Accumulated points')).toBeTruthy();
    expect(within(overview as HTMLElement).getByText('Current ranking')).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Transaction records' });
    expect(within(table).getByRole('columnheader', { name: 'Date Time' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'Amount' })).toBeTruthy();
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    const amountList = within(table).getByRole('list', { name: 'Amount' });
    const amountItems = within(amountList).getAllByRole('listitem');
    expect(amountItems.map((item) => item.textContent)).toEqual([
      '−0.002 USDT',
      '+0.2 BBB',
      '−0.001 USDT',
      '+0.1 AAA',
    ]);
    expect(amountItems[0]?.querySelector('.transaction-records-amount-out')).toBeTruthy();
    expect(amountItems[1]?.querySelector('.transaction-records-amount-in')).toBeTruthy();
    const tip = screen.getByText("The system updates the previous day's points data at 1:30 AM Beijing Time.");
    expect(tip.classList.contains('transaction-records-tip')).toBe(true);
    expect(tip.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders a single swap as a sent amount followed by a received amount without sign spacing', async () => {
    const client = clientWith(
      vi.fn<TransactionRecordsClient['getStatistics']>().mockResolvedValue(statistics),
      vi.fn<TransactionRecordsClient['getPage']>().mockResolvedValue(swapPage),
    );

    render(
      <TransactionRecordsPage chainId={56} walletAddress="0xabc" onConnectWallet={vi.fn()} client={client} />,
    );

    const table = await screen.findByRole('table', { name: 'Transaction records' });
    const amountList = within(table).getByRole('list', { name: 'Amount' });
    expect(within(amountList).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '−0.01 WBNB',
      '+154K DOG',
    ]);
    expect(within(table).queryByText(/^[+−]\s/)).toBeNull();
  });

  it('keeps the records when statistics fail and retries only statistics without exposing the service error', async () => {
    const getStatistics = vi
      .fn<TransactionRecordsClient['getStatistics']>()
      .mockRejectedValueOnce(new Error('secret upstream statistics error'))
      .mockResolvedValueOnce(statistics);
    const getPage = vi.fn<TransactionRecordsClient['getPage']>().mockResolvedValue(swapPage);

    render(
      <TransactionRecordsPage
        chainId={56}
        walletAddress="0xabc"
        onConnectWallet={vi.fn()}
        client={clientWith(getStatistics, getPage)}
      />,
    );

    const statisticsError = await screen.findByText('Failed to load points and ranking.');
    expect(statisticsError.closest('[role="status"]')?.classList.contains('transaction-records-overview')).toBe(true);
    expect(screen.getByRole('table', { name: 'Transaction records' })).toBeTruthy();
    expect(document.body.textContent).not.toContain('secret upstream statistics error');
    const failedSignal = getStatistics.mock.calls[0]![0].signal!;

    fireEvent.click(screen.getByRole('button', { name: 'Retry statistics' }));

    await waitFor(() => expect(screen.getByText('16435.3161')).toBeTruthy());
    expect(failedSignal.aborted).toBe(true);
    expect(getStatistics).toHaveBeenCalledTimes(2);
    expect(getPage).toHaveBeenCalledOnce();
  });

  it('keeps statistics when the page fails and retries only the page without exposing the service error', async () => {
    const getStatistics = vi.fn<TransactionRecordsClient['getStatistics']>().mockResolvedValue(statistics);
    const getPage = vi
      .fn<TransactionRecordsClient['getPage']>()
      .mockRejectedValueOnce(new Error('secret upstream rows error'))
      .mockResolvedValueOnce(swapPage);

    render(
      <TransactionRecordsPage
        chainId={56}
        walletAddress="0xabc"
        onConnectWallet={vi.fn()}
        client={clientWith(getStatistics, getPage)}
      />,
    );

    const recordsError = await screen.findByText('Failed to load transaction records.');
    expect(recordsError.closest('[role="status"]')?.classList.contains('transaction-records-error')).toBe(true);
    expect(screen.getByText('16435.3161')).toBeTruthy();
    expect(document.body.textContent).not.toContain('secret upstream rows error');
    const failedSignal = getPage.mock.calls[0]![0].signal!;

    fireEvent.click(screen.getByRole('button', { name: 'Retry transaction records' }));

    expect(await screen.findByRole('table', { name: 'Transaction records' })).toBeTruthy();
    expect(failedSignal.aborted).toBe(true);
    expect(getPage).toHaveBeenCalledTimes(2);
    expect(getStatistics).toHaveBeenCalledOnce();
  });

  it('announces independent failures with distinguishable retry controls', async () => {
    const client = clientWith(
      vi.fn<TransactionRecordsClient['getStatistics']>().mockRejectedValue(new Error('statistics failed')),
      vi.fn<TransactionRecordsClient['getPage']>().mockRejectedValue(new Error('records failed')),
    );

    render(
      <TransactionRecordsPage chainId={56} walletAddress="0xabc" onConnectWallet={vi.fn()} client={client} />,
    );

    expect(await screen.findByText('Failed to load points and ranking.')).toBeTruthy();
    expect(await screen.findByText('Failed to load transaction records.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry statistics' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry transaction records' })).toBeTruthy();
  });

  it('renders the empty page at the safe one-page boundary', async () => {
    const client = clientWith(
      vi.fn<TransactionRecordsClient['getStatistics']>().mockResolvedValue(statistics),
      vi.fn<TransactionRecordsClient['getPage']>().mockResolvedValue({ total: 0, rows: [] }),
    );

    render(
      <TransactionRecordsPage chainId={56} walletAddress="0xabc" onConnectWallet={vi.fn()} client={client} />,
    );

    const emptyCopy = await screen.findByText('No transaction records');
    const emptyState = emptyCopy.closest('[role="status"]') as HTMLElement;
    expect(emptyState).toHaveProperty('textContent', 'No transaction records');
    const table = screen.getByRole('table', { name: 'Transaction records' });
    expect(within(table).getByRole('columnheader', { name: 'Date Time' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'Amount' })).toBeTruthy();
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    const emptyCell = within(table).getByRole('cell') as HTMLTableCellElement;
    expect(emptyCell.colSpan).toBe(2);
    expect(emptyCell.contains(emptyState)).toBe(true);
    expect(screen.getByRole('navigation', { name: 'Transaction record pagination' })).toBeTruthy();
    expect(screen.getByText('Page 1 of 1')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('loads only the requested next page, blocks duplicate clicks, and recovers when total shrinks', async () => {
    const shrinkingPage = deferred<TransactionRecordPageResult>();
    const recoveredPage = deferred<TransactionRecordPageResult>();
    const getStatistics = vi.fn<TransactionRecordsClient['getStatistics']>().mockResolvedValue(statistics);
    const getPage = vi
      .fn<TransactionRecordsClient['getPage']>()
      .mockResolvedValueOnce({ ...swapPage, total: 11 })
      .mockReturnValueOnce(shrinkingPage.promise)
      .mockReturnValueOnce(recoveredPage.promise);

    render(
      <TransactionRecordsPage
        chainId={56}
        walletAddress="0xabc"
        onConnectWallet={vi.fn()}
        client={clientWith(getStatistics, getPage)}
      />,
    );

    const next = await screen.findByRole('button', { name: 'Next page' });
    await waitFor(() => expect((next as HTMLButtonElement).disabled).toBe(false));
    const firstPageSignal = getPage.mock.calls[0]![0].signal!;

    fireEvent.click(next);
    fireEvent.click(next);

    expect(getPage).toHaveBeenCalledTimes(2);
    expect(getPage.mock.calls[1]![0]).toMatchObject({ page: 2 });
    expect(getStatistics).toHaveBeenCalledOnce();
    expect(firstPageSignal.aborted).toBe(true);
    expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText('Page 2 of 1')).toBeNull();

    await act(async () => {
      shrinkingPage.resolve({ total: 1, rows: [] });
      await shrinkingPage.promise;
      await Promise.resolve();
      expect(screen.getByRole('status', { name: 'Loading transaction records' })).toBeTruthy();
      expect(screen.queryByRole('table', { name: 'Transaction records' })).toBeNull();
    });

    await waitFor(() => expect(getPage).toHaveBeenCalledTimes(3));
    expect(getPage.mock.calls[2]![0]).toMatchObject({ page: 1 });
    expect(screen.queryByText('Page 2 of 1')).toBeNull();

    await act(async () => {
      recoveredPage.resolve({ total: 1, rows: swapPage.rows });
      await recoveredPage.promise;
    });

    await waitFor(() => expect(screen.getByText('Page 1 of 1')).toBeTruthy());
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('resets on identity changes and ignores old promises even when they ignore abort', async () => {
    const oldStatistics = deferred<TransactionRecordStatistics>();
    const oldPage = deferred<TransactionRecordPageResult>();
    const newStatistics = deferred<TransactionRecordStatistics>();
    const newPage = deferred<TransactionRecordPageResult>();
    const getStatistics = vi
      .fn<TransactionRecordsClient['getStatistics']>()
      .mockReturnValueOnce(oldStatistics.promise)
      .mockReturnValueOnce(newStatistics.promise);
    const getPage = vi
      .fn<TransactionRecordsClient['getPage']>()
      .mockReturnValueOnce(oldPage.promise)
      .mockReturnValueOnce(newPage.promise);
    const client = clientWith(getStatistics, getPage);

    const { rerender } = render(
      <TransactionRecordsPage chainId={56} walletAddress="0xold" onConnectWallet={vi.fn()} client={client} />,
    );
    const oldStatisticsSignal = getStatistics.mock.calls[0]![0].signal!;
    const oldPageSignal = getPage.mock.calls[0]![0].signal!;

    rerender(
      <TransactionRecordsPage chainId={1} walletAddress="0xnew" onConnectWallet={vi.fn()} client={client} />,
    );

    expect(oldStatisticsSignal.aborted).toBe(true);
    expect(oldPageSignal.aborted).toBe(true);
    expect(getStatistics.mock.calls[1]![0]).toMatchObject({ chainId: 1, address: '0xnew' });
    expect(getPage.mock.calls[1]![0]).toMatchObject({ chainId: 1, address: '0xnew', page: 1 });
    expect(screen.getByRole('status', { name: 'Loading statistics' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Loading transaction records' })).toBeTruthy();

    await act(async () => {
      newStatistics.resolve({ quantity: '2', rank: '3' });
      newPage.resolve({ total: 0, rows: [] });
      await Promise.all([newStatistics.promise, newPage.promise]);
    });
    await waitFor(() => expect(screen.getByText('2')).toBeTruthy());

    await act(async () => {
      oldStatistics.resolve({ quantity: '999', rank: '888' });
      oldPage.resolve(swapPage);
      await Promise.all([oldStatistics.promise, oldPage.promise]);
    });

    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.queryByText('999')).toBeNull();
    expect(screen.queryByText('+154K DOG')).toBeNull();
  });

  it('returns from page two to page one when only the wallet identity changes', async () => {
    const oldPageTwo = deferred<TransactionRecordPageResult>();
    const getStatistics = vi.fn<TransactionRecordsClient['getStatistics']>().mockResolvedValue(statistics);
    const getPage = vi
      .fn<TransactionRecordsClient['getPage']>()
      .mockResolvedValueOnce({ ...swapPage, total: 11 })
      .mockReturnValueOnce(oldPageTwo.promise)
      .mockResolvedValueOnce({ total: 0, rows: [] });
    const client = clientWith(getStatistics, getPage);
    const { rerender } = render(
      <TransactionRecordsPage chainId={56} walletAddress="0xold" onConnectWallet={vi.fn()} client={client} />,
    );

    const next = await screen.findByRole('button', { name: 'Next page' });
    await waitFor(() => expect((next as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(next);
    expect(getPage.mock.calls[1]![0]).toMatchObject({ address: '0xold', page: 2 });
    const oldPageTwoSignal = getPage.mock.calls[1]![0].signal!;

    rerender(
      <TransactionRecordsPage chainId={56} walletAddress="0xnew" onConnectWallet={vi.fn()} client={client} />,
    );

    expect(oldPageTwoSignal.aborted).toBe(true);
    expect(getPage.mock.calls[2]![0]).toMatchObject({ address: '0xnew', page: 1 });
    expect(screen.queryByText(/Page 2 of/)).toBeNull();
    await waitFor(() => expect(screen.getByText('Page 1 of 1')).toBeTruthy());

    await act(async () => {
      oldPageTwo.resolve({ ...swapPage, total: 11 });
      await oldPageTwo.promise;
    });
    expect(screen.queryByText('+154K DOG')).toBeNull();
  });

  it('treats AbortError rejections as cleanup instead of a user-visible failure', async () => {
    const abortingStatistics = vi.fn<TransactionRecordsClient['getStatistics']>((request) => new Promise((_, reject) => {
      request.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    const abortingPage = vi.fn<TransactionRecordsClient['getPage']>((request) => new Promise((_, reject) => {
      request.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    const { rerender } = render(
      <TransactionRecordsPage
        chainId={56}
        walletAddress="0xabc"
        onConnectWallet={vi.fn()}
        client={clientWith(abortingStatistics, abortingPage)}
      />,
    );

    await act(async () => {
      rerender(
        <TransactionRecordsPage
          chainId={56}
          onConnectWallet={vi.fn()}
          client={clientWith(abortingStatistics, abortingPage)}
        />,
      );
      await Promise.resolve();
    });

    expect(screen.getByText('Connect your wallet to view points and transaction records.')).toBeTruthy();
    expect(document.body.textContent).not.toContain('Unable to load');
  });

  it('aborts both pending requests on unmount without rendering abort errors', () => {
    const getStatistics = vi.fn<TransactionRecordsClient['getStatistics']>(() => new Promise(() => undefined));
    const getPage = vi.fn<TransactionRecordsClient['getPage']>(() => new Promise(() => undefined));
    const { unmount } = render(
      <TransactionRecordsPage
        chainId={56}
        walletAddress="0xabc"
        onConnectWallet={vi.fn()}
        client={clientWith(getStatistics, getPage)}
      />,
    );
    const statisticsSignal = getStatistics.mock.calls[0]![0].signal!;
    const pageSignal = getPage.mock.calls[0]![0].signal!;

    unmount();

    expect(statisticsSignal.aborted).toBe(true);
    expect(pageSignal.aborted).toBe(true);
    expect(document.body.textContent).not.toContain('Unable to load');
  });
});
