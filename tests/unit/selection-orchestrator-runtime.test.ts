import '../fixtures/legacy-bsc-profile';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { SelectionOrchestratorResult } from '../../src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator';
import type { SelectionOrchestratorRuntimeInput } from '../../src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime';

const runtimeMocks = vi.hoisted(() => ({
  runSelection: vi.fn(),
  quoteReadItem: vi.fn(),
  bestRefresh: vi.fn(),
  aggregateRead: vi.fn(async () => ({ items: {}, values: {} })),
  selectionRate: vi.fn(), selectionWarmup: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/features/swap/modes/quote-registry', () => ({ getSwapQuoteRegistry: () => ({
  get: async () => ({ selection: { readRate: runtimeMocks.selectionRate, warmup: runtimeMocks.selectionWarmup } }),
}) }));

vi.mock('../../src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator')>();
  return { ...actual, runSelectionOrchestrator: runtimeMocks.runSelection };
});

vi.mock('../../src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source')>();
  return {
    ...actual,
    buildRouteFiQuoteReadItem: (input: Parameters<typeof actual.buildRouteFiQuoteReadItem>[0]) => {
      runtimeMocks.quoteReadItem(input);
      return actual.buildRouteFiQuoteReadItem(input);
    },
  };
});

vi.mock('../../src/ecosystems/evm/domains/quotes/cache/routefi-route-cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/quotes/cache/routefi-route-cache')>();
  return {
    ...actual,
    requestRouteFiBestRefresh: (input: Parameters<typeof actual.requestRouteFiBestRefresh>[0]) => {
      runtimeMocks.bestRefresh(input);
      return actual.requestRouteFiBestRefresh(input);
    },
  };
});

vi.mock('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan')>();
  return {
    ...actual,
    executeAggregateReadPlan: runtimeMocks.aggregateRead,
  };
});

import { runSelectionOrchestratorRuntime } from '../../src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime';
import { recoverSelectionFailure } from '../../src/ecosystems/evm/features/swap/page/selection-failure';
import { clearRouteFiRouteCacheForTests } from '../../src/ecosystems/evm/domains/quotes/cache/routefi-route-cache';

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const taxedToken: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111112',
  symbol: 'TAX',
  name: 'Tax Token',
  decimals: 18,
};

function createRuntimeInput(activeAmountRef: { current: string }): SelectionOrchestratorRuntimeInput {
  return {
    activeAmountRef,
    balanceDirtyKey: '',
    balanceDirtyKeyRef: { current: '' },
    chainId: 56,
    isCancelled: () => false,
    quoteSide: 'exactIn',
    selectionPoolTypeKey: 'selection-pool',
    selectionTaxRoutesKey: 'selection-tax',
    selectionTaxReverseRouteCacheRef: { current: new Map() },
    slippageBps: 100,
    tokenIn: bnb,
    tokenOut: usdt,
    setActiveInternalMatch: vi.fn(),
    setActiveSwapMode: vi.fn(),
    setError: vi.fn(),
    setInternalModeInitState: vi.fn(),
    setInternalModeKind: vi.fn(),
    setPayBalance: vi.fn(),
    setQuoteRate: vi.fn(),
    setReceiveBalance: vi.fn(),
    setSelectionPoolKindReadyKey: vi.fn(),
    setSelectionPoolKinds: vi.fn(),
    setSelectionTaxRoutesByToken: vi.fn(),
    setSelectionTaxRoutesReadyKey: vi.fn(),
    setV2Revision: vi.fn(),
  };
}

function deferredSelection() {
  let resolve!: (value: SelectionOrchestratorResult) => void;
  const promise = new Promise<SelectionOrchestratorResult>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

describe('selection orchestrator runtime', () => {
  it('blocks Robinhood classification failure instead of publishing an ordinary ready selection', async () => {
    const input = { ...createRuntimeInput({ current: '1' }), chainId: 4663 };
    expect(await recoverSelectionFailure(input)).toBe(false);
    expect(input.setSelectionPoolKindReadyKey).toHaveBeenCalledWith('');
    expect(input.setActiveSwapMode).not.toHaveBeenCalled();
    expect(input.setQuoteRate).toHaveBeenCalledWith(undefined);
  });
  it('preserves the BSC fallback and ignores a cancelled recovery', async () => {
    const input = createRuntimeInput({ current: '1' });
    expect(await recoverSelectionFailure(input)).toBe(true);
    expect(input.setSelectionPoolKindReadyKey).toHaveBeenCalledWith('selection-pool');
    const stale = { ...createRuntimeInput({ current: '' }), isCancelled: () => true };
    expect(await recoverSelectionFailure(stale)).toBe(false);
    expect(stale.setSelectionPoolKindReadyKey).not.toHaveBeenCalled();
  });
  afterEach(async () => {
    runtimeMocks.runSelection.mockReset();
    runtimeMocks.quoteReadItem.mockReset();
    runtimeMocks.bestRefresh.mockReset();
    runtimeMocks.aggregateRead.mockClear();
    runtimeMocks.selectionRate.mockReset();runtimeMocks.selectionWarmup.mockReset();
    await clearRouteFiRouteCacheForTests();
  });

  it.each(['swap-aggregator', 'swap-aggregator-internal'])('prequotes an empty selected %s through the mode capability', async (mode) => {
    const signal = new AbortController().signal;
    const input = { ...createRuntimeInput({ current: '' }), chainId: 4663, signal,
      tokenIn: { ...bnb, chainId: 4663, symbol: 'ETH' }, tokenOut: { ...taxedToken, chainId: 4663 } };
    runtimeMocks.runSelection.mockResolvedValue({ mode, poolKinds: {}, balances: {}, executionReady: true });
    await runSelectionOrchestratorRuntime(input);
    await vi.waitFor(() => expect(runtimeMocks.selectionWarmup).toHaveBeenCalledOnce());
    const [context, options] = runtimeMocks.selectionWarmup.mock.calls[0];
    expect(context).toMatchObject({ chainId: 4663, payAmount: '0.1', quoteSide: 'exactIn' });expect(options.signal).toBe(signal);
    expect(input.setSelectionPoolKindReadyKey).toHaveBeenCalledWith('selection-pool');
    expect(runtimeMocks.quoteReadItem).not.toHaveBeenCalled();
    const rate = { chainId: 4663, tokenIn: input.tokenIn.address, tokenOut: input.tokenOut.address, source: 'seed' };
    options.onRate(rate);expect(input.setQuoteRate).toHaveBeenCalledWith(rate);
    input.activeAmountRef.current = '2';vi.mocked(input.setQuoteRate).mockClear();options.onRate(rate);
    expect(input.setQuoteRate).not.toHaveBeenCalled();
  });

  it('does not launch a seed when the user has already entered an amount', async () => {
    const input = { ...createRuntimeInput({ current: '2' }), chainId: 4663, signal: new AbortController().signal };
    runtimeMocks.runSelection.mockResolvedValue({ mode: 'swap-aggregator', poolKinds: {}, balances: {}, executionReady: true });
    await runSelectionOrchestratorRuntime(input);await new Promise((resolve) => setTimeout(resolve, 0));
    expect(runtimeMocks.selectionWarmup).not.toHaveBeenCalled();expect(runtimeMocks.quoteReadItem).not.toHaveBeenCalled();
  });

  it('uses the latest user amount after selection resolves instead of the earlier seed snapshot', async () => {
    const selection = deferredSelection();
    runtimeMocks.runSelection.mockReturnValue(selection.promise);
    const activeAmountRef = { current: '' };
    const run = runSelectionOrchestratorRuntime({
      ...createRuntimeInput(activeAmountRef),
      interactiveSelection: true,
    });

    await Promise.resolve();
    activeAmountRef.current = '2';
    selection.resolve({ mode: 'routefi', poolKinds: {}, balances: {}, metadata: {} });
    await run;

    expect(runtimeMocks.quoteReadItem).toHaveBeenCalledWith(expect.objectContaining({
      context: expect.objectContaining({ payAmount: '2', quoteSide: 'exactIn' }),
    }));
    expect(runtimeMocks.bestRefresh).toHaveBeenCalledWith(expect.objectContaining({ priority: 'user' }));
  });

  it('falls back to a seed request when the amount is cleared before selection resolves', async () => {
    const selection = deferredSelection();
    runtimeMocks.runSelection.mockReturnValue(selection.promise);
    const activeAmountRef = { current: '2' };
    const run = runSelectionOrchestratorRuntime(createRuntimeInput(activeAmountRef));

    await Promise.resolve();
    activeAmountRef.current = '';
    selection.resolve({ mode: 'routefi', poolKinds: {}, balances: {}, metadata: {} });
    await run;

    expect(runtimeMocks.quoteReadItem).toHaveBeenCalledWith(expect.objectContaining({
      context: expect.objectContaining({ payAmount: '0.1', quoteSide: 'exactIn' }),
    }));
    expect(runtimeMocks.bestRefresh).toHaveBeenCalledWith(expect.objectContaining({ priority: 'seed' }));
  });

  it('uses the RouteFi failover client for Handler tax route reads', async () => {
    runtimeMocks.runSelection.mockResolvedValue({
      mode: 'routefi',
      poolKinds: {},
      balances: {},
      metadata: {},
    });

    const input = createRuntimeInput({ current: '' });
    input.tokenOut = taxedToken;
    await runSelectionOrchestratorRuntime(input);

    expect(runtimeMocks.aggregateRead).toHaveBeenCalledWith(expect.objectContaining({
      source: 'routefi:tax-buy-routes',
      client: expect.any(Object),
    }));
  });

  it('does not finish a dirty balance read or erase a value when selection returns a partial result', async () => {
    const input = createRuntimeInput({ current: '' });
    input.balanceDirtyKey = 'current-pair';
    runtimeMocks.runSelection.mockResolvedValue({
      mode: 'unified', balances: { [`56:${bnb.address}`]: { raw: 0n, formatted: '0' } },
      poolKinds: {},
    });
    await runSelectionOrchestratorRuntime(input);
    expect(input.setPayBalance).toHaveBeenCalledWith('0');
    expect(input.setReceiveBalance).not.toHaveBeenCalled();
    expect(input.balanceDirtyKeyRef.current).toBe('');
  });

  it('signals V2 selection completion so an existing amount can be requoted', async () => {
    runtimeMocks.runSelection.mockResolvedValue({
      mode: 'evm-v2-child',
      poolKinds: {},
      balances: {},
      metadata: {},
    });

    const input = createRuntimeInput({ current: '1' });
    await runSelectionOrchestratorRuntime(input);

    expect(input.setV2Revision).toHaveBeenCalledOnce();
    const update = vi.mocked(input.setV2Revision).mock.calls[0]?.[0];
    expect(typeof update).toBe('function');
    expect((update as (revision: number) => number)(3)).toBe(4);
  });
});
