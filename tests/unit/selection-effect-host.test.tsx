import { act, cleanup, render } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { SelectionOrchestratorEffectHost } from '../../src/ecosystems/evm/features/swap/page/SelectionOrchestratorEffectHost';
import type { SelectionOrchestratorEffectInput } from '../../src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect';

const state = vi.hoisted(() => ({ schedule: vi.fn(), run: vi.fn(), restore: vi.fn(), cancel: vi.fn() }));
vi.mock('../../src/ecosystems/evm/features/swap/page/selection-idle', () => ({ scheduleSelectionOrchestrator: state.schedule }));
vi.mock('../../src/ecosystems/evm/features/swap/page/selection-runtime-loader', () => ({ preloadSelectionOrchestratorRuntime: () => Promise.resolve({
  runSelectionOrchestratorRuntime: state.run, restoreSelectionDisplayRate: state.restore,
}) }));
afterEach(() => { cleanup();vi.clearAllMocks();vi.restoreAllMocks(); });

it('aborts the old selection preparation when the user switches the token pair', async () => {
  state.schedule.mockImplementation((task: () => Promise<void>) => { void task();return state.cancel; });
  const props = input();const view = render(<SelectionOrchestratorEffectHost {...props} />);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const oldSignal = state.run.mock.calls[0][0].signal as AbortSignal;expect(oldSignal.aborted).toBe(false);
  view.rerender(<SelectionOrchestratorEffectHost {...props} interactiveRevision={2} tokenOut={{ ...props.tokenOut!, address: '0x0000000000000000000000000000000000000040' }} />);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const latestSignal = state.run.mock.calls[state.run.mock.calls.length - 1][0].signal as AbortSignal;
  expect(oldSignal.aborted).toBe(true);expect(latestSignal.aborted).toBe(false);
  view.unmount();expect(latestSignal.aborted).toBe(true);
});
const input = ():SelectionOrchestratorEffectInput => ({
  chainId: 4663, tokenSelectionReady: true, primaryContentReady: false, interactiveRevision: 1, quoteSide: 'exactIn',
  tokenIn: { address: '0x0000000000000000000000000000000000000000', chainId: 4663, decimals: 18, symbol: 'ETH' },
  tokenOut: { address: '0x0000000000000000000000000000000000000030', chainId: 4663, decimals: 18, symbol: 'A' },
  activeAmountRef: { current: '' }, balanceDirtyKeyRef: { current: '' }, balanceDirtyKey: '', slippageBps: 100,
  selectionPoolTypeKey: 'pair', selectionTaxRoutesKey: 'tax', selectionTaxReverseRouteCacheRef: { current: new Map() },
  setSelectionPoolKinds: vi.fn(), setSelectionPoolKindReadyKey: vi.fn(), setSelectionTaxRoutesByToken: vi.fn(), setSelectionTaxRoutesReadyKey: vi.fn(),
  setActiveInternalMatch: vi.fn(), setActiveSwapMode: vi.fn(), setError: vi.fn(), setInternalModeInitState: vi.fn(), setInternalModeKind: vi.fn(),
  setPayBalance: vi.fn(), setQuoteRate: vi.fn(), setReceiveBalance: vi.fn(), setV2Revision: vi.fn(),
});

it('a user selection made while the host loads runs interactively without amount or wallet', async () => {
  state.schedule.mockReturnValue(state.cancel);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const props = input();const rendered = render(<SelectionOrchestratorEffectHost {...props} />);
  expect(state.schedule).toHaveBeenCalledWith(expect.any(Function), true);
  expect(props.setSelectionPoolKindReadyKey).toHaveBeenCalledWith('');
  await act(async () => { await state.schedule.mock.calls[0][0](); });
  expect(state.run).toHaveBeenCalledWith(expect.objectContaining({ interactiveSelection: true, tokenIn: props.tokenIn }));
  const executing = state.run.mock.calls[0][0];
  expect(executing.owner).toBeUndefined();
  rendered.unmount();expect(state.cancel).toHaveBeenCalled();expect(executing.isCancelled()).toBe(true);
});
