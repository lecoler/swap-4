import { act, renderHook, waitFor } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { useTradeProtection } from '../../src/ecosystems/evm/features/swap/modes/use-trade-protection';
import { createProtectionSession } from '../../src/ecosystems/evm/features/swap/modes/create-protection-session';
import type { TradeProtectionAdapter, TradeProtectionInput } from '../../src/ecosystems/evm/features/swap/modes/protection';
import type { TradeSimulationOutcome } from '../../src/ecosystems/evm/domains/trading/simulation-state';
import type { DynamicSlippageSnapshotView } from '../../src/ecosystems/evm/domains/quotes/dynamic-slippage';

describe('mode protection session lifecycle', () => {
  it('ignores late results across contexts and does not duplicate a same-identity request', async () => {
    type Snapshot = DynamicSlippageSnapshotView & { expiresAt: number; };
    let finish!: (outcome: TradeSimulationOutcome<Snapshot>) => void;
    const simulate = vi.fn(() => new Promise<TradeSimulationOutcome<Snapshot>>((resolve) => { finish = resolve; }));
    const adapter: TradeProtectionAdapter = {
      executionKey: () => 'fixture',
      quoteUsesEffectiveSlippage: false,
      createSession: () => createProtectionSession({
        request: (input) => ({ identity: input.currentQuoteKey }),
        resolve: (request, state) => state.status === 'unavailable' && state.identity === request?.identity
          ? state : { status: 'pending', identity: request!.identity },
        resolutionKey: (resolution) => `${resolution.status}:${'identity' in resolution ? resolution.identity : ''}`,
        retryMs: 1000,
        simulate,
      }),
    };
    const input: TradeProtectionInput = {
      enabled: true,
      chainId: 56,
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '',
      currentQuoteKey: 'one',
      executablePreviewKey: 'one',
      balanceReady: true,
      balanceSufficient: true,
    };
    const view = renderHook((props) => useTradeProtection(adapter, props), { initialProps: input });
    await waitFor(() => expect(simulate).toHaveBeenCalledOnce());
    const finishOld = finish;
    view.rerender({ ...input });
    expect(simulate).toHaveBeenCalledOnce();
    view.rerender({ ...input, currentQuoteKey: 'two' });
    await waitFor(() => expect(simulate).toHaveBeenCalledTimes(2));
    await act(async () => finishOld({ status: 'unavailable', identity: 'one', retryAt: Date.now() + 1000 }));
    expect(view.result.current.resolution.status).toBe('pending');
    await act(async () => finish({ status: 'unavailable', identity: 'two', retryAt: Date.now() + 1000 }));
    await waitFor(() => expect(view.result.current.resolution).toMatchObject({ status: 'unavailable', identity: 'two' }));
  });
});
