import { act, fireEvent, render, screen } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTokenRankingContent } from '../../src/shared/token-ranking/use-token-ranking-content';
import type { ActiveStaticTokenRankingItem } from '../../src/shared/static-data';

const mocks = vi.hoisted(() => ({ cacheReady: true, networkReady: false, cached: vi.fn(), fresh: vi.fn() }));
vi.mock('../../src/shared/hooks/use-first-screen-idle-ready', () => ({
  useFirstScreenIdleReady: (enabled: boolean, delay: number) => enabled && (delay === 0 ? mocks.cacheReady : mocks.networkReady),
}));
vi.mock('../../src/shared/static-data/token-ranking-runtime', () => ({
  loadCachedActiveTokenRankings: mocks.cached,
  loadActiveTokenRankings: mocks.fresh,
}));

const item = (symbol: string): ActiveStaticTokenRankingItem => ({
  address: symbol, symbol, logoUrl: '', description: '', status: 'launched', visible: true,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function Harness({ chain = 56, tokenKey = 'a', visible = true, critical = false }) {
  const [items, loading, error, retry] = useTokenRankingContent(chain, tokenKey, visible, true, critical);
  return <div><output>{items.map((entry) => entry.symbol).join(',')}</output><span data-testid="loading">{String(loading)}</span><span data-testid="error">{error}</span><button onClick={retry}>Retry</button></div>;
}
async function flush() {
  await act(async () => { await vi.dynamicImportSettled(); });
}

describe('ranking cache and refresh lifecycle', () => {
  beforeEach(() => {
    mocks.cacheReady = true;
    mocks.networkReady = false;
    mocks.cached.mockReset().mockResolvedValue([]);
    mocks.fresh.mockReset().mockResolvedValue([]);
  });

  it('displays cache before the network idle window and preserves it during failed refresh', async () => {
    mocks.cached.mockResolvedValue([item('cached')]);
    const network = deferred<ActiveStaticTokenRankingItem[]>();
    mocks.fresh.mockReturnValue(network.promise);
    const { rerender } = render(<Harness />);
    await flush();
    expect(screen.getByRole('status').textContent).toBe('cached');
    expect(mocks.fresh).not.toHaveBeenCalled();
    mocks.networkReady = true;
    rerender(<Harness />);
    await flush();
    expect(screen.getByRole('status').textContent).toBe('cached');
    expect(screen.getByTestId('loading').textContent).toBe('true');
    await act(async () => network.reject(new Error('offline')));
    await flush();
    expect(screen.getByRole('status').textContent).toBe('cached');
    expect(screen.getByTestId('error').textContent).not.toBe('');
    mocks.fresh.mockResolvedValue([item('fresh')]);
    fireEvent.click(screen.getByText('Retry'));
    await flush();
    expect(mocks.fresh).toHaveBeenLastCalledWith(expect.objectContaining({ refreshPayload: true }));
    expect(screen.getByRole('status').textContent).toBe('fresh');
  });

  it('does not restore old cache over a newer empty network response', async () => {
    const cache = deferred<ActiveStaticTokenRankingItem[]>();
    mocks.cached.mockReturnValue(cache.promise);
    mocks.networkReady = true;
    render(<Harness />);
    await flush();
    await act(async () => cache.resolve([item('obsolete')]));
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });

  it('immediately hides the previous chain and ignores its late response', async () => {
    const oldNetwork = deferred<ActiveStaticTokenRankingItem[]>();
    mocks.cached.mockImplementation(({ chainId }) => Promise.resolve([item(String(chainId))]));
    mocks.fresh.mockReturnValue(oldNetwork.promise);
    const { rerender } = render(<Harness />);
    await flush();
    mocks.networkReady = true;
    rerender(<Harness />);
    await flush();
    const oldSignal = mocks.fresh.mock.calls[0][0].signal as AbortSignal;
    mocks.networkReady = false;
    rerender(<Harness chain={8453} />);
    expect(screen.getByRole('status').textContent).toBe('');
    await flush();
    expect(oldSignal.aborted).toBe(true);
    await act(async () => oldNetwork.resolve([item('old chain')]));
    expect(screen.getByRole('status').textContent).toBe('8453');
  });

  it('keeps Solana address case and invalidates data when the visible token set changes', async () => {
    mocks.cached.mockResolvedValue([item('Sol')]);
    const { rerender } = render(<Harness chain={-1} tokenKey="AbC|abc" />);
    await flush();
    expect(mocks.cached).toHaveBeenCalledWith(expect.objectContaining({ visibleTokenAddresses: new Set(['AbC', 'abc']) }));
    mocks.cached.mockResolvedValue([]);
    rerender(<Harness chain={-1} tokenKey="abc" />);
    expect(screen.getByRole('status').textContent).toBe('');
    await flush();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('defers work during a quote critical window and when hidden', async () => {
    mocks.networkReady = true;
    const { rerender } = render(<Harness critical />);
    await flush();
    expect(mocks.cached).not.toHaveBeenCalled();
    expect(mocks.fresh).not.toHaveBeenCalled();
    rerender(<Harness visible={false} />);
    await flush();
    expect(mocks.cached).not.toHaveBeenCalled();
    expect(mocks.fresh).not.toHaveBeenCalled();
  });
});
