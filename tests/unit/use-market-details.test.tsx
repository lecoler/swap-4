import { act, render, waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMarketDetails } from '../../src/ecosystems/evm/features/swap/page/use-market-details';
import { useMarketTaxes } from '../../src/ecosystems/evm/features/swap/page/use-market-taxes';
import type { RefreshTask } from '../../src/shared/scheduler/global-refresh-scheduler';
import type { MarketDetailsBinding, MarketDetailsSnapshot } from '../../src/ecosystems/evm/domains/trading/market-details';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const mocks = vi.hoisted(() => ({ load: vi.fn(), list: vi.fn(), register: vi.fn(), unregister: vi.fn() }));
vi.mock('../../src/ecosystems/evm/features/swap/modes/quote-registry', () => ({ getSwapQuoteRegistry: () => ({ list: mocks.list }) }));
vi.mock('../../src/shared/scheduler/global-refresh-scheduler', () => ({ globalRefreshScheduler: { register: mocks.register } }));
const a: Token = { chainId: 4663, address: '0x1111111111111111111111111111111111111111', symbol: 'A', decimals: 6 };
const b: Token = { ...a, address: '0x2222222222222222222222222222222222222222', symbol: 'B', decimals: 18 };
const snapshot = (revision = 'v1'): MarketDetailsSnapshot => ({ chainId: 4663, tokenAddresses: [a.address, b.address],
  sourceId: 'external:test', revision, updatedAt: Date.now(), status: 'ready',
  details: [{ tokenAddress: b.address, progressRate: 0.01 }] });
const binding = (revision = 'v1'): MarketDetailsBinding => ({ id: `test:${revision}`, sourceId: 'external:test', revision,
  chainId: 4663, tokenAddresses: [a.address, b.address], load: mocks.load });
function Host(props: { binding?: MarketDetailsBinding; bindingPending?: boolean; reverse?: boolean; chainId?: number; amount?: string; account?: string }) {
  const result = useMarketDetails({ chainId: props.chainId ?? 4663, tokenIn: props.reverse ? b : a, tokenOut: props.reverse ? a : b,
    binding: props.binding, bindingPending: props.bindingPending });
  return <output>{JSON.stringify(result ?? null)}</output>;
}

describe('common market details lifecycle', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.load.mockImplementation(async () => snapshot());
    mocks.list.mockResolvedValue([]);
    mocks.register.mockImplementation((task: RefreshTask) => {
      if (task.runImmediately) void task.run();
      return { unregister: mocks.unregister };
    });
  });

  it('loads a mode provider before the first amount without calling quote supports', async () => {
    const supports = vi.fn();
    const bind = vi.fn(() => binding());
    mocks.list.mockResolvedValue([{ id: 'external:test', supports, details: { bind } }]);
    const view = render(<Host />);
    await waitFor(() => expect(view.container.textContent).toContain('0.01'));
    expect(supports).not.toHaveBeenCalled();
    expect(mocks.load.mock.calls[0][0]).toEqual({ chainId: 4663, tokenIn: a, tokenOut: b });
    expect(bind).toHaveBeenCalledOnce();
  });

  it('deduplicates amount/account/reversal updates and refreshes with the latest direction', async () => {
    const view = render(<Host binding={binding()} />);
    await waitFor(() => expect(view.container.textContent).toContain('0.01'));
    view.rerender(<Host binding={binding()} amount="25" account="different" reverse />);
    expect(mocks.load).toHaveBeenCalledOnce();
    view.rerender(<Host bindingPending account="new-account-initializing" reverse />);
    expect(view.container.textContent).toContain('0.01');
    view.rerender(<Host binding={binding()} account="new-account-ready" reverse />);
    expect(mocks.load).toHaveBeenCalledOnce();
    const task = mocks.register.mock.calls[0][0] as RefreshTask;
    await act(async () => { await task.run(); });
    expect(mocks.load.mock.lastCall?.[0]).toEqual({ chainId: 4663, tokenIn: b, tokenOut: a });
  });

  it('reuses a complete initial snapshot without issuing a second details read', async () => {
    const initial = snapshot();
    const view = render(<Host binding={{ ...binding(), initial }} />);
    await waitFor(() => expect(mocks.register).toHaveBeenCalledOnce());
    expect(view.container.textContent).toContain('0.01');
    expect(mocks.load).not.toHaveBeenCalled();
    expect((mocks.register.mock.calls[0][0] as RefreshTask).runImmediately).toBe(false);
  });

  it('retains a quote-provided policy across amount refresh, but replaces confirmed removal and chain changes', () => {
    const policy = { id: 'market-v1', showPathTax: false, probeTransferTax: false, tokens: {
      [a.address]: { source: 'official' as const, sellTaxBps: 100 }, [b.address]: { source: 'official' as const, buyTaxBps: 200 },
    } };
    function Taxes(props: { known?: boolean; clear?: boolean; chainId?: number }) {
      const value = useMarketTaxes({ chainId: props.chainId ?? 4663, tokenIn: a, tokenOut: b,
        policyResolved: Boolean(props.known), policy: props.known && !props.clear ? policy : undefined });
      return <output>{JSON.stringify(value)}</output>;
    }
    const view = render(<Taxes known />);
    expect(view.container.textContent).toContain('market-v1');
    view.rerender(<Taxes />);
    expect(view.container.textContent).toContain('market-v1');
    view.rerender(<Taxes known clear />);
    expect(view.container.textContent).not.toContain('market-v1');
    view.rerender(<Taxes known />);
    view.rerender(<Taxes chainId={1} />);
    expect(view.container.textContent).not.toContain('market-v1');
  });

  it('retains scoped fees during a refresh gap but removes them when a new route uses a different pool', () => {
    const policy = { id: 'scoped', showPathTax: true, probeTransferTax: true, tokens: {
      [b.address]: { source: 'official' as const, buyTaxBps: 1100, routeScope: 'manager:pool', buyExactOutBasisBps: 990 },
    } };
    function Taxes(props: { resolved?: boolean; scope?: string; exactOutput?: boolean }) {
      const value = useMarketTaxes({ chainId: 4663, tokenIn: a, tokenOut: b, policy, policyResolved: true,
        routeScopes: props.resolved ? props.scope ? { [b.address]: props.scope } : {} : undefined, exactOutput: props.exactOutput });
      return <output>{value.valuationTaxBps ?? 'unknown'}</output>;
    }
    const view = render(<Taxes resolved scope="manager:pool" />);
    expect(view.container.textContent).toBe('1100');
    view.rerender(<Taxes />);
    expect(view.container.textContent).toBe('1100');
    view.rerender(<Taxes exactOutput />);
    expect(view.container.textContent).toBe('990');
    view.rerender(<Taxes resolved scope="manager:other" />);
    expect(view.container.textContent).toBe('unknown');
    view.rerender(<Taxes resolved scope="manager:pool" />);
    view.rerender(<Taxes resolved />);
    expect(view.container.textContent).toBe('unknown');
  });

  it('keeps a valid snapshot on failure, but clears fields after a successful empty result', async () => {
    const view = render(<Host binding={binding()} />);
    await waitFor(() => expect(view.container.textContent).toContain('0.01'));
    const task = mocks.register.mock.calls[0][0] as RefreshTask;
    mocks.load.mockRejectedValueOnce(new Error('RPC_UNAVAILABLE'));
    await act(async () => { await task.run(); });
    expect(view.container.textContent).toContain('0.01');
    mocks.load.mockResolvedValueOnce({ ...snapshot(), details: [], status: 'unavailable' });
    await act(async () => { await task.run(); });
    expect(view.container.textContent).not.toContain('0.01');
    expect(view.container.textContent).toContain('unavailable');
  });

  it('aborts revision changes, ignores late results, and reuses a fresh cache on return', async () => {
    const view = render(<Host binding={binding()} />);
    await waitFor(() => expect(view.container.textContent).toContain('0.01'));
    let finish!: (value: MarketDetailsSnapshot) => void;
    mocks.load.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    view.rerender(<Host binding={binding('v2')} />);
    expect(view.container.textContent).toBe('null');
    await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(2));
    const signal = mocks.load.mock.lastCall![1] as AbortSignal;
    view.rerender(<Host binding={binding()} />);
    await act(async () => { finish({ ...snapshot('v2'), details: [{ tokenAddress: b.address, progressRate: 0.99 }] }); });
    expect(signal.aborted).toBe(true);
    expect(mocks.load).toHaveBeenCalledTimes(2);
    expect(view.container.textContent).toContain('0.01');
    expect(view.container.textContent).not.toContain('0.99');
  });

  it('rejects wrong chain/source/token snapshots and suppresses details immediately on chain changes', async () => {
    mocks.load.mockResolvedValueOnce({ ...snapshot(), sourceId: 'wrong-source' });
    const view = render(<Host binding={binding()} />);
    await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce());
    expect(view.container.textContent).toBe('null');
    const task = mocks.register.mock.calls[0][0] as RefreshTask;
    await act(async () => { await task.run(); });
    expect(view.container.textContent).toContain('0.01');
    view.rerender(<Host binding={binding()} chainId={1} />);
    expect(view.container.textContent).toBe('null');
  });
});
