import { act, render, waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useInternalDetails, type InternalDetailsState } from '../../src/ecosystems/evm/features/swap/page/use-internal-details';
import type { RefreshTask } from '../../src/shared/scheduler/global-refresh-scheduler';
import type { InternalModeInitState } from '../../src/ecosystems/evm/features/swap/page/swap-page-types';
import type { InternalQuoteDetails } from '../../src/ecosystems/evm/domains/quotes/quote-source';

const mocks = vi.hoisted(() => ({ load: vi.fn(), register: vi.fn(), unregister: vi.fn() }));
vi.mock('../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-details', () => ({
  loadBscInternalAggregatorDetails: mocks.load,
}));
vi.mock('../../src/shared/scheduler/global-refresh-scheduler', () => ({ globalRefreshScheduler: { register: mocks.register } }));
const token = { chainId: 56, address: '0x1111111111111111111111111111111111111111' as const, symbol: 'OPEN', decimals: 18 };
const details: InternalQuoteDetails = { kind: 'openfour', buyTaxBps: 300, sellTaxBps: 300 };
function state(key: string) {
  return { key, aggregatorIntentKey: key, aggregatorIntent: { kind: 'openfour' }, match: { kind: 'openfour' } } as InternalModeInitState;
}
function Host(props: { state?: InternalModeInitState; onDetails: (value: InternalDetailsState) => void }) {
  useInternalDetails({ chainId: 56, tokenIn: token, tokenOut: token, ...props });
  return null;
}
describe('independent internal detail lifecycle', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.load.mockResolvedValue(details);
    mocks.register.mockImplementation((task: RefreshTask) => {
      if (task.runImmediately) void task.run();
      return { unregister: mocks.unregister };
    });
  });

  it('prefetches immediately after internal initialization without amount or quote inputs', async () => {
    const onDetails = vi.fn();
    const view = render(<Host onDetails={onDetails} />);
    expect(mocks.load).not.toHaveBeenCalled();
    view.rerender(<Host state={state('a')} onDetails={onDetails} />);
    await waitFor(() => expect(onDetails).toHaveBeenCalledWith({ key: 'a', details }));
    expect(mocks.load.mock.calls[0][0].context).not.toHaveProperty('payAmount');
    view.rerender(<Host state={state('a')} onDetails={onDetails} />);
    expect(mocks.load).toHaveBeenCalledOnce();
  });

  it('keeps old details during a slow refresh and a failure, then applies recovery', async () => {
    const onDetails = vi.fn();
    render(<Host state={state('a')} onDetails={onDetails} />);
    await waitFor(() => expect(onDetails).toHaveBeenCalledOnce());
    const task = mocks.register.mock.calls[0][0] as RefreshTask;
    mocks.load.mockRejectedValueOnce(new Error('RPC_UNAVAILABLE'));
    await act(async () => { await task.run(); });
    expect(onDetails).toHaveBeenCalledOnce();
    mocks.load.mockResolvedValueOnce({ ...details, buyTaxBps: 400 });
    await act(async () => { await task.run(); });
    expect(onDetails).toHaveBeenLastCalledWith({ key: 'a', details: { ...details, buyTaxBps: 400 } });
  });

  it('isolates late responses after a pair change and reuses fresh detail cache on return', async () => {
    const onDetails = vi.fn();
    const view = render(<Host state={state('a')} onDetails={onDetails} />);
    await waitFor(() => expect(onDetails).toHaveBeenCalledOnce());
    let finish!: (value: InternalQuoteDetails) => void;
    mocks.load.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    view.rerender(<Host state={state('b')} onDetails={onDetails} />);
    view.rerender(<Host state={state('a')} onDetails={onDetails} />);
    await act(async () => { finish({ ...details, buyTaxBps: 999 }); });
    expect(mocks.load).toHaveBeenCalledTimes(2);
    expect(onDetails).toHaveBeenLastCalledWith({ key: 'a', details });
    expect(onDetails.mock.calls.every(([value]) => value.key === 'a')).toBe(true);
  });
});
