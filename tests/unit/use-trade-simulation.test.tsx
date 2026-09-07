import { renderHook, waitFor } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { useTradeSimulation } from '../../src/ecosystems/evm/features/swap/page/use-trade-simulation';
import type { TradeSimulationOutcome } from '../../src/ecosystems/evm/domains/trading/simulation-state';
import type { DynamicSlippageSnapshotView } from '../../src/ecosystems/evm/domains/quotes/dynamic-slippage';

describe('shared read-only simulation lifecycle', () => {
  it('ignores late results after changing scope without duplicating a same-identity request', async () => {
    let finish!: (outcome: TradeSimulationOutcome<DynamicSlippageSnapshotView>) => void;
    const simulate = vi.fn(() => new Promise<TradeSimulationOutcome<DynamicSlippageSnapshotView>>((resolve) => { finish = resolve; }));
    const onState = vi.fn();
    const input = { identity: 'chain:account:amount:route:one', request: { identity: 'one' }, retryMs: 1000, simulate, onState };
    const view = renderHook((props) => useTradeSimulation(props), { initialProps: input });
    await waitFor(() => expect(simulate).toHaveBeenCalledOnce());
    const finishOld = finish;
    view.rerender({ ...input });
    expect(simulate).toHaveBeenCalledOnce();
    view.rerender({ ...input, identity: 'chain:account:amount:route:two', request: { identity: 'two' } });
    await waitFor(() => expect(simulate).toHaveBeenCalledTimes(2));
    finishOld({ status: 'unavailable', identity: 'one', retryAt: 1000 });
    await Promise.resolve();
    expect(onState).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'unavailable' }));
    finish({ status: 'unavailable', identity: 'two', retryAt: 1000 });
    await waitFor(() => expect(onState).toHaveBeenCalledWith(expect.objectContaining({ status: 'unavailable', identity: 'two' })));
  });
});
